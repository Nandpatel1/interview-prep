# Architecture

Read `README.md` first. This file explains **how** the system fits together, what the data looks like, and the two hardest design problems: **token usage** and **memory**.

---

## 1. Big picture

```
┌───────────────────────── Browser (apps/web) ─────────────────────────┐
│  Setup · Interview room · Report · Dashboard · History · Settings      │
│                                                                       │
│  Mic ──AudioWorklet (16 kHz PCM)──┐            ┌── Audio playback queue │
│  Push-to-talk (⌥ Space)           │            │   (Web Audio, gapless) │
│  Monaco editor / file tree        │            │                        │
│  Excalidraw whiteboard            │            │                        │
└───────────────────────────────────┼────────────┼────────────────────────┘
                                    │ one WebSocket per interview (JSON + binary audio)
┌───────────────────────────────────▼────────────┴────────────────────────┐
│                         Local server (apps/server)                       │
│                                                                          │
│  SttProxy ──► Deepgram Nova-3 (streaming)          ◄── DEEPGRAM_API_KEY  │
│  TtsStream ─► Deepgram Aura-2 (streaming)                                │
│                                                                          │
│  InterviewSession  (one per live interview)                              │
│    ├─ Agent SDK query()  — long-lived, streaming input, Opus 5.5 medium  │
│    │     system prompt = persona + playbook + brief (stable → cached)    │
│    │     tools: [] built-ins OFF; only our in-process MCP tools:         │
│    │       show_on_board · read_workspace · seed_workspace ·             │
│    │       recall_memory · end_interview                                 │
│    ├─ Clock (elapsed/remaining, wrap-up nudges)                          │
│    ├─ SentenceChunker (stream text → speakable sentences → TTS)          │
│    └─ Compactor (Haiku) when context grows                               │
│                                                                          │
│  Evaluator (Opus 5.5 high, one shot)   MemoryService (Haiku)             │
│                                                                          │
│  SQLite  data/app.db  (+ FTS5)          Files  data/workspaces/<id>/     │
└──────────────────────────────────────────────────────────────────────────┘
```

### One conversational turn

1. The candidate presses ⌥ Space. The browser streams mic audio over the WebSocket, the server forwards it to Deepgram Nova-3, and live captions come back.
2. The candidate presses ⌥ Space again. The server tells Deepgram to finalise and gets the final transcript.
3. The server sends the turn to the Claude session as `[12:30 / 30:00] <transcript>`. Claude streams text back.
4. The `SentenceChunker` cuts the stream at sentence boundaries. Each sentence goes to Aura-2 and the audio is streamed to the browser, which starts playing **the first sentence while Claude is still writing the rest**.
5. Code, diagrams and tables never go to TTS. Claude puts them on the board with `show_on_board` and says something like "I've put a snippet on the board."
6. The turn (text, timestamps, token usage) is saved to SQLite.

**Latency target:** under 2.5 s from "stop talking" to "interviewer starts speaking". Under 1.5 s is ideal.

---

## 2. Repository layout

```
interview-prep/
├─ plan/                      ← this plan (README, architecture, phase files)
├─ apps/
│  ├─ web/                    ← Vite + React + TypeScript + Tailwind
│  │  └─ src/{routes,components,features,audio,lib,styles}
│  └─ server/                 ← Node 24 + TypeScript + Fastify + @fastify/websocket
│     └─ src/{interview,claude,voice,memory,evaluation,db,prompts,routes}
│        └─ prompts/
│           ├─ persona.md               ← interviewer behaviour (static)
│           ├─ debrief.md               ← mentor behaviour for post-interview discussion
│           ├─ evaluation.md            ← evaluator instructions + JSON schema
│           └─ types/<type>.md          ← one playbook per interview type
├─ packages/
│  └─ shared/                 ← TS types shared by web + server (WS protocol, DTOs)
├─ data/                      ← gitignored: app.db, workspaces/, resumes/
├─ .env                       ← gitignored: DEEPGRAM_API_KEY=...
├─ .env.example
└─ package.json               ← npm workspaces; `npm run dev` starts web + server
```

---

## 3. Data model (SQLite)

All ids are text (ULID). Times are ISO strings. JSON columns hold structured data.

| Table | Purpose | Key columns |
|---|---|---|
| `settings` | Single-row app settings | `voice`, `ptt_key`, `mic_device_id`, `default_duration_min`, `interviewer_model`, `interviewer_effort` |
| `resumes` | Uploaded resume + condensed version | `id`, `raw_text`, `condensed_md` (≤ ~400 tokens), `created_at`, `is_active` |
| `interviews` | One row per interview | `id`, `type`, `config_json` (tech, level, focus, duration), `status`, `started_at`, `ended_at`, `end_reason`, `sdk_session_id`, `compaction_md` |
| `turns` | Every message | `id`, `interview_id`, `phase` (`interview` / `debrief`), `role` (`candidate` / `interviewer` / `system`), `text`, `started_at`, `ended_at`, `usage_json` |
| `board_items` | What the interviewer showed | `id`, `interview_id`, `kind` (`code` / `text` / `mermaid` / `table`), `title`, `language`, `content`, `created_at` |
| `workspace_snapshots` | What the interviewer last saw of each file (for diffs) | `interview_id`, `path`, `content_hash`, `content`, `seen_at` |
| `evaluations` | Result of scoring | `interview_id`, `overall` (0–100), `dimensions_json`, `report_json`, `hire_signal`, `created_at` |
| `digests` | Short memory of each interview | `interview_id`, `type`, `digest_md` (≤ ~400 tokens), `questions_json` (questions asked) |
| `memory_items` | Atomic remembered facts | `id`, `kind`, `type_tags`, `text`, `importance` 1–5, `evidence_count`, `first_seen`, `last_seen`, `status` (`active` / `resolved` / `archived`), `pinned` |
| `profile` | Single-row candidate profile | `profile_md` (≤ ~500 tokens), `updated_at` |
| `usage` | Token and voice usage per interview | `interview_id`, `model`, `input`, `cache_read`, `cache_write`, `output`, `stt_seconds`, `tts_chars` |
| `fts_memory` | FTS5 index over digests + transcript chunks | `interview_id`, `source`, `text` |

Workspace files are **real files** in `data/workspaces/<interviewId>/`, so LLD answers are a normal folder tree.

---

## 4. Token strategy (the most important non-functional requirement)

**Goal:** a 30–45 minute interview should cost a small fraction of the 5-hour subscription window.

1. **Strip Claude Code's default baggage.** The Agent SDK normally loads Claude Code's large system prompt, all built-in tools, and every CLAUDE.md. We pass:
   - `systemPrompt: <our string>` (replaces the default entirely),
   - `tools: []` (no built-in tools),
   - `settingSources: []` (no CLAUDE.md or settings files),
   - `strictMcpConfig: true` + env `ENABLE_CLAUDEAI_MCP_SERVERS=false` (**critical**: without these the account's claude.ai connectors attach ~153k tokens of tool schemas from turn 2 on — measured in F0.4),
   - env `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` (keeps the developer's auto-memory out),
   - `cwd` outside the repo (`~/.interview-prep/claude`), so interview sessions don't mix with dev sessions,
   - only our 5 small in-process MCP tools.

   All of this lives in one place: `apps/server/src/claude/options.ts` → `isolatedClaudeOptions()`. Every Claude call must use it.

   Target: system prompt plus tools **≤ 4k tokens**.
2. **One long-lived session per interview** (Agent SDK streaming-input mode). Every turn reuses the same prefix, so it is served from the **prompt cache**: cached input is far cheaper and faster than fresh input. Turns arrive seconds to minutes apart, well inside the cache lifetime.
3. **Stable prefix, dynamic tail.** These go in the system prompt and never change mid-interview:
   - persona,
   - playbook for the interview type,
   - candidate brief,
   - condensed resume.

   Changing data (the clock) goes only in the user message as a tiny tag like `[12:30 / 30:00]`.
4. **Short spoken replies.** The persona tells the interviewer to speak like a human, usually 1–4 sentences. Long content goes to the board.
5. **Code only on demand, as diffs.** The candidate's files are **never** attached automatically. The interviewer calls `read_workspace`, which returns:
   - a file tree,
   - full content only for files it has never seen,
   - a unified diff for changed files,
   - nothing for unchanged files.

   The candidate can also press **Share** (⌘↵).
6. **Whiteboard as text, not images.** HLD diagrams are converted to a compact text graph (nodes, labels, arrows) before Claude sees them.
7. **Compaction.** When the live context passes about 30k tokens (measured from `usage`):
   - Haiku writes "interview so far" notes covering questions, answers, quality and open threads.
   - We start a new session with prefix + notes + the last ~4 turns.

   This breaks the cache once, but keeps every later turn small.
8. **Right model for each job.**

   | Job | Model and effort |
   |---|---|
   | Live interviewing | Opus 5.5, medium |
   | Scoring, once per interview | Opus 5.5, high |
   | Summaries, compaction, memory, resume condensing | Haiku 5.5 |

9. **Measure everything.** Every turn stores `input / cache_read / cache_write / output` tokens. Phase 5 shows them, so the strategy is verified, not assumed.

Expected shape per live turn after the first: ~4–8k cached input, ~100–300 fresh input, ~60–200 output tokens.

---

## 5. Memory design ("remember like a human")

Three layers, from always-present to rarely-loaded:

| Layer | Size | When loaded | Content |
|---|---|---|---|
| **Profile** | ≤ ~500 tokens | Every interview (in the brief) | Who the candidate is, level, goals, persistent strengths and weaknesses, trend |
| **Brief** (built per interview) | ≤ ~600 tokens total incl. profile | Start of each interview | Profile + top memory items for *this* interview type + questions already asked in this type (to avoid repeats) |
| **Digests + memory items** | ~400 tokens each | Only through `recall_memory` | What happened in each past interview |
| **Raw transcripts** | Large | Never loaded whole; FTS5 snippets only | Full record |

**Writing memory** (after each interview, Haiku):
1. **Digest:** a short summary of the interview, the debrief and the evaluation.
2. **Atomic memory items:** facts such as "weak at cache invalidation", "explains trade-offs well", or "asked: design a URL shortener". Each item has a kind, type tags and an importance from 1 to 5.

**Consolidation (the "forgetting" part):**
- Merge duplicate items; each repeat raises `evidence_count` and `importance`.
- A weakness that later scores well is marked `resolved`.
- Items with low importance that haven't been seen for a long time are archived.
- The profile is rewritten within its token budget. **Pinned** items are never forgotten.

**Retrieving memory:**
- **Proactively:** the brief goes in the cached prefix, so it is cheap on every turn.
- **On demand:** the interviewer calls `recall_memory("redis consistency")`. It gets back the top 3 FTS5 snippets, ≤ 300 tokens in total. The persona says to use it sparingly, for example when a topic from a past interview comes up.

---

## 6. Interviewer tools (in-process MCP via `createSdkMcpServer`)

| Tool | Input | Effect | Returns |
|---|---|---|---|
| `show_on_board` | `kind`, `title`, `content`, `language?` | Adds an item to the board, saved in `board_items` | `"Shown on the board."` |
| `read_workspace` | `paths?` | Reads candidate files + the whiteboard (as a text graph) and diffs them against the last snapshot | Tree + new files + diffs + "unchanged" list (capped at ~6k tokens; the rest listed by path) |
| `seed_workspace` | `files[{path, content}]` | Puts starter files in the candidate workspace; never overwrites; counted as seen | `"Created: …"` / `"Skipped (already exist): …"` |
| `recall_memory` | `query` | FTS5 search over digests + transcript chunks | ≤ 3 snippets, ≤ 300 tokens |
| `end_interview` | `reason` | Moves the interview to wrap-up, after the closing line is spoken | `"ending"` |
| `end_discussion` | — | Debrief only: closes the post-interview discussion after the mentor's goodbye is spoken | `"Discussion ended. Write nothing more."` |

The SDK must be configured so these tools run **without permission prompts**, for example with `allowedTools` listing exactly these.

Tools are scoped per interview type and phase (`toolsFor(type, phase)`): behavioral gets only `show_on_board` and `end_interview`, so the workspace schemas cost it nothing. The debrief gets `show_on_board`, `read_workspace` (not for behavioral) and `end_discussion`.

---

## 7. Interview state machine

```
setup ─► connecting ─► live ─► wrapping ─► evaluating ─► report ─► debrief? ─► closed
                         │  ▲                              │                  ▲   │
                         ▼  │                              └── "Not now" ─────┘   │
                        paused                                       debrief ◄────┘ (reopen any time)
```

- **wrapping:** the interviewer says a closing line, then all mic input stops.
- **evaluating:** the evaluator runs. The UI shows a calm "evaluating" state.
- **evaluating:** starts by itself when the interview reaches it, and again when an `evaluating` interview is opened (room or report page) after a restart. A failed run waits for the **Retry** button.
- **debrief:** optional; uses the same voice loop with the mentor persona and the report in context. `closed → debrief` reopens it (same SDK session, resumed).
- State is saved in `interviews.status`. Refreshing the page or restarting the server resumes the right screen, and a live session is restored with SDK `resume`.

---

## 8. WebSocket protocol (`packages/shared/src/protocol.ts`)

Client → server: `ptt.start`, binary audio frames, `ptt.stop`, `ptt.cancel`, `text.answer`, `workspace.share`, `interview.end`, `interview.pause`, `interview.resume`, `tts.stop`.

Client → server (Phase 4): `debrief.start`, `debrief.end`.

Server → client: `stt.partial`, `stt.final`, `interviewer.delta` (text), `tts.audio` (binary + seq), `tts.done`, `board.item`, `workspace.seeded` (`paths`), `workspace.shared` (`when: now | next_turn`), `clock.tick`, `state.changed`, `evaluation` (`pending | running | failed | done`), `error`. `session.ready` carries the saved board items and the evaluation status; in the debrief it carries the discussion's transcript and board.

Report over REST: `GET /api/interviews/:id/report` (report, transcript, discussion, takeaways, board, stats), `POST …/evaluate` (retry; 409 unless `evaluating`), `POST …/close` ("Not now": `report → closed`).

Workspace files themselves go over REST (`/api/interviews/:id/workspace/…`: tree, file read/write, dir, move, delete, whiteboard), not the socket. Writes return 409 `read_only` once the interview is over.

Every message has `type` and `interviewId`. Binary audio frames carry a small header (direction, seq).

---

## 9. Design language (summary; full tokens in Phase 0)

- **Background:** `#0B0D12` · **Panels:** `#12151C` · **Raised:** `#181C25` · **Borders:** `#232838`
- **Text:** `#E7EAF0` · **Muted text:** `#8A93A6` · **Accent:** soft indigo `#7C9CFF` · **Success:** `#3ECF8E` · **Warning:** `#F5B84A` · **Danger:** `#FF6B6B`
- **Font:** Inter (UI), JetBrains Mono (code). Spacing on an 8 px grid; generous padding; radius 12–16 px.
- **One primary action per screen.** Secondary actions stay quiet. Motion is short (150–250 ms) and purposeful.
- **The interview room is calm:** the interviewer orb pulses with the voice level, captions sit underneath, and the workspace slides in only when it's needed.

---

## 10. Decision log

| Date | Decision | Reason |
|---|---|---|
| 2026-12-07 | Deepgram Aura-2 for TTS | Bake-off: local models were either too slow on the M2 Air (Dia2, Fish S2 Pro, Qwen 1.7B) or less natural; cloud gives speed + quality, and the $200 credit covers hundreds of interviews. |
| 2026-12-07 | Deepgram Nova-3 for STT, behind an `SttProvider` interface | Checked cost: push-to-talk only bills while recording (~15 min per 30-min interview) → ~$0.10–0.15 per interview at $0.0048–0.0077/min + keyterms. TTS is ~$0.45 per interview, so STT is ~20% of spend: ~330 interviews per $200 credit instead of ~440. The difference is small. Deepgram gives live captions, keyterms and zero local RAM (the M2 hit memory pressure in the voice tests). If credit runs low, swap in local Parakeet (MLX) through the same interface. |
| 2026-12-07 | Agent SDK with `tools: []`, `settingSources: []`, custom `systemPrompt` | Verified in SDK 0.3.x types; removes Claude Code's default prompt, tools and CLAUDE.md from every request. |
| 2026-12-07 | Also `strictMcpConfig: true`, env `ENABLE_CLAUDEAI_MCP_SERVERS=false` and `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`, `cwd` = `~/.interview-prep/claude`, `ANTHROPIC_API_KEY` stripped from the child env (`isolatedClaudeOptions()`) | F0.4 spike: claude.ai connectors added **152,878 tokens** per request from turn 2 (context 1.9k → 163k). Auto-memory leaked the dev `MEMORY.md`. A cwd inside the git repo resolves to the repo root, mixing interview sessions with dev sessions. All fixed; context now grows ~200 tokens/turn. |
| 2026-12-07 | Default voice **Aura-2 Arcas** (`aura-2-arcas-en`, male, American, natural/smooth/clear) | User's pick from 8 samples in F0.5. Stored as the `settings.voice` default and `DEFAULT_VOICE` in `@ip/shared`. |
| 2026-12-07 | First TTS chunk of a reply may end at a clause (`,;:` / dash) once ≥ 30 chars; later chunks end at sentences | F1.8 tuning: cut "first delta → first sentence" from 250–650 ms to mostly <100 ms without hurting prosody of the rest of the reply. |
| 2026-12-07 | Mic stays open while the candidate is in the interview room; frames are forwarded only while recording, with ~300 ms pre-roll | Instant start, no clipped first syllable, and the level meter works. Audio leaves the browser only while recording. |
| 2026-12-07 | One Deepgram STT socket per recording (opened at ptt.start, audio buffered until open); one warm TTS socket per interview | STT sockets connect while the candidate speaks, so the connect cost is hidden; TTS connect (~1.3 s) is paid once, at room entry. |
| 2026-12-07 | Keep Opus 5.5 at medium effort despite ~2.4–2.9 s reply latency | User's decision after the Phase 1 mic test. Model and effort become user-selectable in Settings (F7.2), so speed vs quality can be changed later. |
| 2026-12-07 | Interviews start in `setup`; the room's **Begin** (auto-pressed when coming from the setup screen) sends `interview.start`, the interviewer opens, and the first interviewer audio makes it `live` | The interviewer speaks first (F2.4) and the clock starts with its first words (F2.6). Playground ids (`test*`) follow the same flow. |
| 2026-12-07 | After the closing line the interview goes `wrapping → evaluating` and stays there until Phase 4's evaluator exists | Keeps the state machine as designed; Phase 4 picks up interviews left in `evaluating`. |
| 2026-12-07 | Text written after `end_interview` is dropped and the turn interrupted; server-initiated goodbyes say "no tool call needed" | Real run: after calling the tool Opus wrote a 1.6k-char feedback monologue, delaying the end by ~30 s. |
| 2026-12-07 | Interviewer turns are saved when both text and speech are done; barged-in replies keep only the words heard (≈ audio play time × 15 chars/s) | F2.9 "what was actually spoken". Text usually finishes before speech, so most barge-ins happen after the text is complete. |
| 2026-12-07 | `title` passed to every SDK query | Skips the CLI's automatic session-title Haiku call (~1.2k tokens per session). |
| 2026-12-07 | Known, not removable: the CLI attaches an environment block (cwd/OS) and the logged-in account's email as user context | Found in the session JSONL; gated by internal flags only. Goes only to Anthropic under the same account. The persona says to use a name only if the candidate gives it. Counted in the measured 2.9k-token prefix. |
| 2026-12-07 | Compaction threshold via `COMPACT_AT_TOKENS` env (default 30k) | "Configurable" without a settings UI yet; Settings (F7.2) can surface it later. |
| 2026-12-08 | Workspace layout prefs live in the browser (localStorage): pane size global, collapsed + tab per interview. Types the F3.1 table leaves out: tech and mixed → single editor, resume → collapsed like behavioral. ⌘\ toggles the workspace | UI-only state, nothing for the server to know. Resume rounds are talk-first. |
| 2026-12-08 | Monaco is bundled locally (`loader.config({monaco})`, ESM worker) with suggestions/IntelliSense off; Shiki uses the JavaScript regex engine (no WASM) with grammars loaded on demand; Excalidraw fonts are served from `/excalidraw-assets/` (image tool off); Mermaid `securityLevel: 'strict'`. Heavy libs are lazy chunks and pre-bundled in dev (`optimizeDeps.include`) | Nothing loads from a CDN (works offline, no third-party requests). An interview is not an IDE: autocomplete would do the candidate's work. Pre-bundling stops Vite from reloading the page mid-interview when a lazy lib is first opened. |
| 2026-12-08 | Share (⌘↵) saves everything, then sends a system note `(candidate shared their workspace)` straight away when the interviewer is idle; while recording or mid-reply it is queued and sent with the next answer | The candidate shouldn't have to speak to share; nothing interrupts a reply in progress. |
| 2026-12-08 | Workspace diffs: `structuredPatch`, context 2, hunks only; a diff at least as long as the file is sent as the whole file. Snapshots follow renames (`move`), so a renamed file is a diff, not a resend. Each read is stored as a system turn `(read_workspace: N full, N diffs, N unchanged · ~T tokens)` | Measured: first read of 3 Java files ~219 tokens, second read (one file changed) ~176, whiteboard ~65. The log line is the F3.5 token audit and is visible in the transcript. |
| 2026-12-08 | Whiteboard → text graph: text bound to a shape, inside the smallest shape, or a note; arrows use bindings or the nearest shape within 40 px; loose lines are dropped but their labels kept as notes; freehand strokes counted, not described | Claude never sees raw JSON or an image (tokens), and nothing the candidate wrote is lost. |
| 2026-12-08 | `seed_workspace` never overwrites; seeded files are marked `seeded` in `workspace_snapshots` (migration 004) and count as seen | Seeds are what the interviewer wrote, so sending them back would waste tokens; the marker drives the "from the interviewer" sparkle. |
| 2026-12-08 | The language picker renames the file's extension; behavioral has no workspace tools; resume rounds default to a collapsed whiteboard | The extension is the single source of truth for language (diffs, highlighting, the interviewer's view). |
| 2026-12-08 | Tool descriptions say *what*, the persona's Tools lines say *when*; no repetition between them | Adding the 3 workspace tools took the first request to ~4.08k tokens; trimming duplication brought it to **3.85k** (≤ 4k target). |
| 2026-12-07 | Interview ids `test` / `test-*` auto-create a playground interview | Lets Phase 1 (and smoke tests) run without the Phase 2 setup screen. |
| 2026-12-08 | Evaluation starts when the interview finishes, or when an `evaluating` interview is opened; never at server boot. A failed run is retried only by the **Retry** button | No surprise Opus calls after a restart; a broken evaluation can't loop and burn quota. |
| 2026-12-08 | Evaluator: one-shot Opus 5.5, effort high, 5-min timeout, JSON validated with zod and retried once with the error. Transcript: verbatim up to 24k tokens, otherwise compaction notes + latest turns. Workspace summary ≤ 6k tokens (not for behavioral); interviewer board ≤ 12k chars. Dimension names/order normalised to the rubric | Calibrated scores need the whole interview; the caps keep a long interview inside one comfortable request. |
| 2026-12-08 | Playground interviews and interviews with < 40 candidate words get an "insufficient" report without a model call; no discussion offer for them | Nothing to judge; saves an Opus call. |
| 2026-12-08 | Debrief = the same `InterviewSession` in `phase: 'debrief'`, with its own SDK session (`interviews.debrief_session_id`), the mentor persona, effort **medium**, no clock. Its system prompt = persona + interview facts + scorecard + transcript (≤ 5k tokens, compaction notes first if longer) and is byte-stable | Reuses the voice loop, board, barge-in and compaction; a stable prefix is cached for every turn. |
| 2026-12-08 | Turns and board items carry `phase` (`interview` / `debrief`, migration 005); usage purpose = phase | The evaluator and the report keep the two conversations apart. |
| 2026-12-08 | Takeaways: Haiku, ≤ ~130 words, merged with earlier takeaways on every reopen; saved in `interviews.debrief_md` and `fts_memory` (`source='debrief'`) | Shown under "From your discussion" and ready for Phase 6 recall. |
| 2026-12-08 | After an end tool (`end_interview`, `end_discussion`) the closing reply is completed locally 100 ms after the interrupt, without waiting for the CLI's turn result | Real run: interrupting after the tool result sometimes never produced a turn result, so the goodbye was never spoken and the discussion never closed. |
| 2026-12-08 | The room keeps the interview view until the closing line has finished playing, then fades to the after-interview panel (F4.1) | The goodbye isn't cut off by the state change. |
| 2026-12-07 | Opus 5.5 always emits a short thinking block before replying (adaptive thinking); `thinking: {type:'disabled'}` / `setMaxThinkingTokens(0)` did not stop it after turn 1 | F0.4. Thinking is ~100–200 tokens and the main TTFT cost (median first text 1.5–2.5 s across runs). Model/effort stay as the user chose; F1.8 tunes latency (e.g. speak while streaming, Sonnet/low effort as settings options). |

## 11. Measured numbers (fill in during Phase 0 / Phase 1)

| Metric | Target | Measured |
|---|---|---|
| System prompt + tool tokens | ≤ 4k | **3.85k** with the Phase 3 tools (LLD: 4 tools; first request 3,852 cache-write + 2 input). Phase 2: **2.9k** with the real persona + playbook + `end_interview` + CLI attachments (Phase 2, first request: 2,916 cache-write + 2 input). Earlier spike: **~1.6k** incl. turn-1 message and ~800 tokens of fixed CLI attachments (F0.4, 1.4k-char persona + 1 tool) |
| Cache-read share of input, turns 2+ | ≥ 90% | **90.3%** over 9 turns (Opus 5.5 medium); context grows ~200 tokens/turn; **94%** on the first turn after `resume` in a new process |
| Claude time to first text (turns 2+) | — | **median 1.5–2.5 s** (Opus 5.5 medium; varies run to run; 0.9–3.5 s range, tool-call turns 5–6 s). Opus low: 2.8 s · Sonnet 5.5 medium: 2.0 s (5-turn samples, noisy) |
| Stop-talking → first interviewer audio | ≤ 2.5 s | **~2.4–2.9 s median, spikes to ~4 s** (Phase 1 smoke tests, Opus 5.5 medium). Server stages: STT final 330–370 ms · **Claude first text 1.0–3.2 s (median ~1.5 s; this is the dominant cost)** · first chunk 1–350 ms after the first-clause cut (was 250–650 ms) · Aura-2 first audio 350–390 ms · + ~60–100 ms browser jitter buffer/output. |
| Aura-2 time to first audio byte | ≤ 400 ms | **median 362 ms** (355 / 362 / 501 ms per sentence, streaming WS, linear16 24 kHz). Opening the socket costs **~1.3 s** → open it when the interview starts and keep it warm (F1.5). |
| Nova-3 `Finalize` → final transcript | ≤ 500 ms | **360 ms** (16 kHz linear16, interim results on). Keyterms Redis / Kafka / idempotent all transcribed correctly. |
| Tokens per 30-min interview (input / cached / output) | — | Per turn (Phase 2 runs): ~4 fresh input, 2.6k–3.9k cache read, 100–450 cache write, 35–175 output. Compaction notes (Haiku): ~1.3k in / ~600 out. Full 30-min totals: measure in your voice run. |
| Evaluation (Opus 5.5, effort high) | — | **34–50 s**; ~3.2k input (1.4k cached) + 3–5k output incl. thinking, for 1–2 min scripted interviews. Longer interviews: measure in your voice run. |
| Debrief | — | System prompt ~**6.3k** tokens (cache write once, then read); turns ~4–12k cache read, 100–900 output (board turns highest). Takeaways (Haiku): ~1.3k in / ~210 out. |
| Deepgram cost per 30-min interview | ~$0.60 (TTS ~$0.45 + STT ~$0.12) | Rates confirmed in F0.5 spike: TTS $0.030 / 1k chars, STT $0.0077/min + $0.0013/min keyterms (spike run: 1,482 chars = $0.044, 14 s STT = $0.002). Real per-interview totals come from the `usage` table in Phase 1+. |
