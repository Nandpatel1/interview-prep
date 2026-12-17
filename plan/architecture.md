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

1. The candidate presses ⌥ Space. The browser streams mic audio over the WebSocket, the server forwards it to Deepgram Nova-3 through a silence gate (long pauses aren't sent, `KeepAlive` holds the socket; F7.9), and live captions come back.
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
│     └─ src/{interview,claude,voice,memory,evaluation,stats,workspace,db,prompts,routes}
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
| `settings` | Single-row app settings | `voice`, `voice_speed`, `ptt_key`, `ptt_mode` (`toggle`/`hold`), `mic_device_id`, `default_duration_min`, `default_level`, `interviewer_model`, `interviewer_effort`, `deepgram_credit_usd` (F5.6), `onboarded` (F7.6) |
| `resumes` | Uploaded resume + condensed version | `id`, `raw_text`, `condensed_md` (≤ ~400 tokens), `created_at`, `is_active` |
| `interviews` | One row per interview | `id`, `type`, `config_json` (tech, level, focus, duration), `status`, `started_at`, `ended_at`, `end_reason`, `sdk_session_id`, `compaction_md`, `brief_md` (memory brief used, F6.4), `forgotten` (F6.6) |
| `turns` | Every message | `id`, `interview_id`, `phase` (`interview` / `debrief`), `role` (`candidate` / `interviewer` / `system`), `text`, `started_at`, `ended_at`, `usage_json` |
| `board_items` | What the interviewer showed | `id`, `interview_id`, `kind` (`code` / `text` / `mermaid` / `table`), `title`, `language`, `content`, `created_at` |
| `workspace_snapshots` | What the interviewer last saw of each file (for diffs) | `interview_id`, `path`, `content_hash`, `content`, `seen_at` |
| `evaluations` | Result of scoring | `interview_id`, `overall` (0–100), `dimensions_json`, `report_json`, `hire_signal`, `created_at` |
| `digests` | Short memory of each interview | `interview_id`, `type`, `digest_md` (≤ ~400 tokens), `questions_json` (questions asked), `debrief_md` (takeaways already folded in) |
| `memory_items` | Atomic remembered facts | `id`, `kind`, `type_tags`, `text`, `importance` 1–5, `evidence_count`, `first_seen`, `last_seen`, `status` (`active` / `resolved` / `archived`), `pinned`, `dimension` (rubric dimension, resolves weaknesses), `last_interview_id`; FTS5 mirror `fts_items` (merge candidates) |
| `profile` | Single-row candidate profile | `profile_md` (≤ ~500 tokens), `updated_at` |
| `usage` | Token and voice usage per interview | `interview_id`, `model`, `input`, `cache_read`, `cache_write`, `output`, `stt_seconds`, `tts_chars` |
| `fts_memory` | FTS5 index over digests + transcript chunks + discussion takeaways + lesson notes | `interview_id`, `source` (`digest` / `transcript` / `debrief` / `lesson`), `text` |
| `cards` | Flashcards from lessons (Phase 8) | `id`, `lesson_id` → `interviews`, `front`, `back`, `box` 1–5, `due_at`, `reviewed_at` |

Lessons (Phase 8) are `interviews` rows with `kind = 'lesson'` (plus `lesson_plan_json`, `lesson_notes_md`); their turns use phase `lesson`, and the board also holds `walkthrough` / `quiz` / `demo` items.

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
| `recall_memory` | `query` | FTS5 search over digests, takeaways + transcript chunks of past interviews; only offered when the interview has a memory brief | ≤ 3 snippets, ≤ 300 tokens |
| `end_interview` | `reason` | Moves the interview to wrap-up, after the closing line is spoken | `"ending"` |
| `end_discussion` | — | Debrief only: closes the post-interview discussion after the mentor's goodbye is spoken | `"Discussion ended. Write nothing more."` |

Lessons (Phase 8) get `show_on_board`, `walkthrough` (frames; omitted content reuses the previous frame), `quiz`, `lesson_plan`, `build_demo` (built by a background Sonnet one-shot; returns at once), `read_workspace`, `seed_workspace` and `end_lesson`; no `recall_memory`.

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
- **Lessons (Phase 8):** `setup → lesson → closed`, and `closed → lesson` continues it (same SDK session, resumed). Soft clock: one nudge at the planned time, no hard stop.
- State is saved in `interviews.status`. Refreshing the page or restarting the server resumes the right screen, and a live session is restored with SDK `resume`.

---

## 8. WebSocket protocol (`packages/shared/src/protocol.ts`)

Client → server: `ptt.start`, binary audio frames, `ptt.stop`, `ptt.cancel`, `text.answer`, `workspace.share`, `interview.end`, `interview.pause`, `interview.resume`, `tts.stop`.

Client → server (Phase 4): `debrief.start`, `debrief.end`.

Lessons (Phase 8): client → `lesson.react`, `quiz.answer`, `board.point`; server → `board.updated`, `board.cue` (`replyId`, `at` = character offset in the reply, `itemId`, `step`), `board.pending`, `lesson.plan`, `lesson.notes`; `session.ready` carries `lesson {plan, pending}`. REST: `/api/lessons…`, `/api/cards…`.

Server → client: `stt.partial`, `stt.final`, `interviewer.delta` (text), `tts.audio` (binary + seq), `tts.done`, `board.item`, `workspace.seeded` (`paths`), `workspace.shared` (`when: now | next_turn`), `clock.tick`, `state.changed`, `evaluation` (`pending | running | failed | done`), `error`. `session.ready` carries the saved board items and the evaluation status; in the debrief it carries the discussion's transcript and board.

Report over REST: `GET /api/interviews/:id/report` (report, transcript, discussion, takeaways, board, stats), `POST …/evaluate` (retry; 409 unless `evaluating`), `POST …/close` ("Not now": `report → closed`).

Dashboard and data over REST (Phase 5): `GET /api/dashboard` (headline stats, type cards, weak areas, credit), `GET /api/progress/:type`, `GET /api/history`, `GET /api/usage`, `DELETE /api/interviews/:id` (409 while the room is open or scoring runs), `GET /api/export` (one JSON file), `GET /api/data` (folder and sizes).

Memory over REST (Phase 6): `GET /api/memory` (profile, items, missing, writing), `PUT /api/memory/profile`, `PATCH|DELETE /api/memory/items/:id`, `POST /api/memory/catch-up` (add scored interviews missing from memory), `POST /api/memory/forget` (body `{confirm: "forget everything"}`). The report response carries `brief` (F6.4 dev view).

Settings and setup over REST (Phase 7): `GET|PATCH /api/settings` (every field validated; voice from the `VOICES` list, speed 0.7–1.5), `GET /api/status[?refresh=1]` (Deepgram key `valid|invalid|missing|unreachable` + balance when readable, Claude `ok|not_logged_in|unavailable` + plan name; cached 1 min), `GET /api/voice/sample?voice=&speed=` (preview, cached per voice+speed), `POST /api/data/delete-all` (body `{confirm: "delete everything"}`; 409 while a room is open or scoring/memory runs).

Mic test socket (F7.3): `/ws/mic-test`. The browser streams PCM like an interview and sends `{"type":"stop"}`; the server answers `ready`, `partial`, `final` or `error` (plain words). Capped at 15 s; the STT seconds count as background usage.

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
| 2026-12-08 | Dashboard numbers are computed per request from `interviews` + `evaluations` + `usage` (no summary tables). Playground rooms never count; "insufficient" reports count as interviews but not as scores. Trend = latest score vs the mean of the 3 before it, ±3 points = flat | A personal app has tens to hundreds of interviews; reading them is milliseconds, and nothing can go stale. |
| 2026-12-08 | "This week" is **the last 7 days** (dashboard and usage) | The server doesn't know the browser's timezone or week start; a rolling window needs neither. |
| 2026-12-08 | Weak areas (until Phase 6): rubric dimensions scored ≤ 2 ("below the bar") in the last 10 scored interviews, ranked by count then recency, dropped once the latest assessment is ≥ 4. Behind `WeakAreaSource` (`AppDeps.weakAreas`) | Deterministic and free (no model call); dimension names are normalised to the rubric, so they group reliably. Phase 6 replaces the source with memory items without touching the panel. |
| 2026-12-08 | Deleting an interview keeps its `usage` rows (interview id cleared) | The Deepgram credit was really spent; the remaining-credit estimate must not go back up. |
| 2026-12-08 | Deepgram cost estimate: STT $0.0090/min (Nova-3 $0.0077 + keyterms $0.0013, every recording sends keyterms), TTS $0.030 per 1k characters; starting credit $200, editable on `/usage` | Rates from the F0.5 spike. |
| 2026-12-08 | Chart series colours `#6a8cf5` (last 5 / scores) and `#e76624` (all time), validated with the dataviz script on the dark panel `#12151c` (all checks pass; the accent `#7c9cff` is outside the lightness band and the muted grey reads as grey). Dimension chart uses a bar and a tick so identity never rests on colour; every chart has a table view | Dataviz rules: validated palette, two marks + legend, no value only in a tooltip. |
| 2026-12-08 | Memory writer (Haiku) gets the scorecard, the transcript (≤ 6k tokens, notes + latest turns beyond) and the active items for the type; it phrases weaknesses/strengths as general skills and copies a remembered line word for word when it recurs | First live run wrote one weakness per question ("couldn't purge deleted posts from cached timelines"), so the same cache-invalidation gap became 5 items ×1. With skill phrasing + known items it is one item seen 3×. |
| 2026-12-08 | Merging: exact repeats need no model; other candidates come from FTS5 over item text (same kind, overlapping types) and Haiku judges all of them in one call ("same underlying skill, even from a different question"). A merge from the interview that last confirmed the item counts no new evidence; a weakness resolved by the same evaluation is not reactivated by the writer | Cheap (one ~900-token call), and the rubric score is more reliable than the writer's reading. |
| 2026-12-08 | Memory jobs run one at a time in the background (`MemoryService`); all model calls first, then every DB write in one transaction, then the profile rewrite (its failure keeps the old profile). Insufficient and playground interviews are skipped. Interviews scored before Phase 6 (or after a failed write) are added only from the **Add them** button on `/memory` | No half-written memory; no surprise model calls at boot (same rule as evaluations). |
| 2026-12-08 | Profile: Haiku is asked for ≤ 120 words (hard cap 500 tokens) and told to keep still-true facts from the current profile, so the candidate's own edits survive | The brief's 600-token budget includes the profile; a 500-token profile would leave no room for items and questions. |
| 2026-12-08 | Brief: built once, when the room first opens for an interview still in `setup`, and stored in `interviews.brief_md` ('' = none); interviews already underway when memory arrived get ''. Trimming order: lowest-ranked items down to 3, oldest questions down to 6, profile lines, then the rest. The memory instructions (probe weak spots naturally, don't repeat, never mention memory) are the brief's lead line, not the persona | Byte-stable prompt across restarts (cache + resume). A first interview pays nothing for memory. |
| 2026-12-08 | `recall_memory` is offered only when the interview has a brief | No past → no schema tokens. |
| 2026-12-08 | "Forget everything" deletes items, digests, the profile and every `fts_memory` row, and marks all interviews `forgotten` (never brought back by catch-up or recall); interviews, reports and takeaways stay. Deleting one interview keeps the memory items it contributed to | Memory is built from many interviews; one deletion shouldn't erase a recurring pattern. |
| 2026-12-08 | Dashboard weak areas now come from active `weakness` items (ranked like the brief), falling back to the Phase 5 evaluation rule while memory has none | F5.4's planned swap; the panel is unchanged apart from copy. |
| 2026-12-07 | Opus 5.5 always emits a short thinking block before replying (adaptive thinking); `thinking: {type:'disabled'}` / `setMaxThinkingTokens(0)` did not stop it after turn 1 | F0.4. Thinking is ~100–200 tokens and the main TTFT cost (median first text 1.5–2.5 s across runs). Model/effort stay as the user chose; F1.8 tunes latency (e.g. speak while streaming, Sonnet/low effort as settings options). |
| 2026-12-08 | Aura-2 **speaking speed** in Settings (0.7–1.5, default 1.0), sent as `speed=` on `/speak` only when ≠ 1 | Deepgram added `speed` to Aura-2 (docs: 0.7–1.5 for Aura-2, not billed). The voice list is the 8 voices from the F0.5 bake-off. |
| 2026-12-08 | **Hold-to-talk** as an option (`ptt_mode`); toggle stays the default | F7.2. Hold uses keydown/keyup on the combo's main key, so releasing the modifier first still sends; leaving the window while holding sends what was said. |
| 2026-12-08 | Room shortcuts **⌥P** pause/resume, **⌥E** end (asks first), **⌥T** transcript, **?** overlay; all in the capture phase | Same modifier family as ⌥ Space, so they work while typing in the editor. The PTT recorder rejects combos the browser/macOS own (⌘Space, ⌃Space, ⌘W…), room shortcuts, and bare keys. |
| 2026-12-08 | Setup's **length and level come from Settings** (`default_duration_min`, `default_level`); type/tech/role/focus still come from the last interview | Now that the defaults are editable, they should win; previously the last interview's length won. |
| 2026-12-08 | Usage limit mid-interview: **auto-pause** (clock stopped) and **re-send the cut-off message on resume** (same text, notes and preamble; its system text isn't logged twice) | F7.4: "paused, not lost". Only while `live`; during the opening or the debrief the error is shown and the candidate retries. |
| 2026-12-08 | Deepgram failure → `voiceDown {tts, stt}` in the client: a banner, the typed-answer box opens, and with TTS down the caption shows the full reply text. Cleared by the next audio frame (TTS) or caption (STT) | The server already retries: TTS reconnects on the next reply, STT on the next recording. No extra polling. |
| 2026-12-08 | `DEEPGRAM_API_KEY` is **optional at startup** (a malformed one still fails) | The first-run welcome (F7.6) can explain what's missing instead of the server refusing to start. Without a key, voice fails and the room falls back to text. |
| 2026-12-08 | Claude login check = `query().accountInfo()` on a never-yielding prompt, then `close()` | A control request: ~1 s, no model call, no tokens. Only the plan name is kept (never the email). |
| 2026-12-08 | Deepgram key check = `GET /v1/projects` (401 → invalid); balance from `/v1/projects/:id/balances` only if allowed, else the usage estimate | The user's key gets 403 on balances; that's a scope, not a bad key. |
| 2026-12-08 | "Delete all data" keeps **settings and usage rows** | Usage feeds the Deepgram credit estimate, which must stay true after a wipe. |
| 2026-12-08 | **Motion (Framer Motion, `motion` 15)** for page transitions, workspace slide-in, board items, score ring; `MotionConfig reducedMotion="user"` + the existing CSS reduced-motion rule | F7.1 asked for Framer Motion. Durations 200–250 ms. |
| 2026-12-08 | E2E with `@playwright/test` on the installed Chrome (`channel: 'chrome'`), its own ports (4391/5191) and a temp data folder; `FAKE_CLAUDE` / `FAKE_VOICE` server flags swap in scripted providers (`src/fake/providers.ts`) | No browser download, never touches real data, no usage. `E2E_REAL_CLAUDE=1` runs one room check on the real SDK. Fake mode answers the status check as all-OK. |
| 2026-12-08 | Soak test = `npm run soak -w @ip/server`: fake providers, compaction every ~25 turns (`COMPACT_AT_TOKENS=4000`, fake context grows per turn), typed + voice turns, barge-ins, pauses, shares, socket drops | Exercises the paths that leak or wedge over a long session without spending usage. Default 15 min (the user found 45 too long); 17 min ≈ 2,800 turns, far past any real interview. `SOAK_MINUTES=45` for the plan's full length. |
| 2026-12-09 | **Interviewer picked per interview on the setup screen** (Opus 5.5 / Sonnet 5.5 × low / medium / high), stored in `config.interviewer`; pre-selected from the Settings default (Opus · medium out of the box). Resolved in one place (`interview/interviewer.ts`); the discussion keeps the model at medium effort. The child CLI env drops `CLAUDE_CODE_EFFORT_LEVEL` and the model-override vars, and usage rows record the model the API says answered | User's request. Measured: an inherited `CLAUDE_CODE_EFFORT_LEVEL=high` made 4 of the 6 choices silently run at high; after the fix `npm run check:interviewer -w @ip/server` (real CLI, Stop-hook effort + assistant model) shows all 6 run as picked. A later Settings change never switches an existing interview's interviewer. |
| 2026-12-09 | **Silence gate for STT** (`voice/speechGate.ts`, server-side, inside `DeepgramStt`): long pauses within a recording aren't streamed; `KeepAlive` every 3 s without a frame; 500 ms pre-roll, 800 ms hangover; energy rules tuned to send when in doubt. `sttSeconds` now records seconds sent (billed) | Measured with the admin key: Deepgram bills audio sent, not socket time, and `KeepAlive` is free. A/B against real Deepgram (`check:stt-gate`): ~half the STT seconds, the same or lower WER, the same finalize latency. Energy gate over an ML VAD (Silero): no new native dependency, and its only failure mode is sending noise (cost), never dropping quiet speech. |
| 2026-12-17 | **Lessons are `interviews` rows with `kind='lesson'`** (migration 009 rebuilds `turns` and `board_items` for the new CHECK values) | Reuses the session, voice loop, board, workspace, usage, compaction and resume code as is. Every interview view filters on `kind='interview'`. |
| 2026-12-17 | **Board follows the voice with `[step N]` cues** in the teacher's speech: stripped server-side (with `[hint]`, `interview/tags.ts`), sent as `board.cue` with a character offset, applied when the caption reveal reaches it | Visual sync at zero extra tokens (a few characters per cue, no extra tool calls). |
| 2026-12-17 | **Interactive demos are built outside the teacher's context**: `build_demo` starts a Sonnet 5.5 one-shot (effort medium, 150 s cap) and returns at once; the teacher gets one line when it's ready. Rendered in `sandbox="allow-scripts"` (no same-origin) with a `default-src 'none'` CSP | Demo HTML is 5–30k tokens; it never touches the cached prefix or the per-turn context. Model-written code can't reach the app, the network or storage. |
| 2026-12-17 | Quiz answers and "demo ready" are **deferred** until the teacher stops talking; reaction chips **barge in** | A click shouldn't cut the teacher off mid-sentence; "I'm lost" should. |
| 2026-12-17 | Lesson memory note (profile + related weak spots + past lessons, ≤300 tokens) is **stored in `brief_md`** at first open, like the interview brief | Keeps the lesson prompt byte-identical across turns, reconnects and continues (prompt cache). |
| 2026-12-17 | Lesson notes go into `fts_memory` (`source='lesson'`) and lessons don't get `recall_memory` | Interviews can recall what was taught; the lesson already has the memory note, so the tool schema would only cost tokens. |
| 2026-12-17 | Flashcards use **Leitner boxes** (1/3/7/16/35 days; "Again" → box 1 in 10 min) | Simple, predictable spaced repetition with two buttons; no tuning needed. |

## 11. Measured numbers (fill in during Phase 0 / Phase 1)

| Metric | Target | Measured |
|---|---|---|
| System prompt + tool tokens | ≤ 4k (+ ≤ 0.6k memory brief) | **4.65k** HLD with a 465-token memory brief + `recall_memory` (first request 4,645 cache-write; turns 2+ read it from cache: 96.5% cache share). **3.85k** with the Phase 3 tools (LLD: 4 tools; first request 3,852 cache-write + 2 input). Phase 2: **2.9k** with the real persona + playbook + `end_interview` + CLI attachments (Phase 2, first request: 2,916 cache-write + 2 input). Earlier spike: **~1.6k** incl. turn-1 message and ~800 tokens of fixed CLI attachments (F0.4, 1.4k-char persona + 1 tool) |
| Cache-read share of input, turns 2+ | ≥ 90% | **90.3%** over 9 turns (Opus 5.5 medium); context grows ~200 tokens/turn; **94%** on the first turn after `resume` in a new process |
| Claude time to first text (turns 2+) | — | **median 1.5–2.5 s** (Opus 5.5 medium; varies run to run; 0.9–3.5 s range, tool-call turns 5–6 s). Opus low: 2.8 s · Sonnet 5.5 medium: 2.0 s (5-turn samples, noisy) |
| Stop-talking → first interviewer audio | ≤ 2.5 s | **~2.4–2.9 s median, spikes to ~4 s** (Phase 1 smoke tests, Opus 5.5 medium). Server stages: STT final 330–370 ms · **Claude first text 1.0–3.2 s (median ~1.5 s; this is the dominant cost)** · first chunk 1–350 ms after the first-clause cut (was 250–650 ms) · Aura-2 first audio 350–390 ms · + ~60–100 ms browser jitter buffer/output. |
| Aura-2 time to first audio byte | ≤ 400 ms | **median 362 ms** (355 / 362 / 501 ms per sentence, streaming WS, linear16 24 kHz). Opening the socket costs **~1.3 s** → open it when the interview starts and keep it warm (F1.5). |
| Nova-3 `Finalize` → final transcript | ≤ 500 ms | **360 ms** (16 kHz linear16, interim results on). Keyterms Redis / Kafka / idempotent all transcribed correctly. With the silence gate (F7.9): **321–328 ms** vs 313–340 ms ungated, also after 14 s without audio. |
| STT seconds billed vs recorded (F7.9) | — | Deepgram bills audio **sent**. A/B on a 40.6 s answer with 6 s and 14 s pauses: **21–22 s billed gated vs 40.6 s** ungated. Billed rate seen in the usage API: 41.0 s = $0.00432, i.e. **~$0.0063/min** with keyterms (the app's estimate uses $0.0090/min). |
| Tokens per 30-min interview (input / cached / output) | — | Per turn (Phase 2 runs): ~4 fresh input, 2.6k–3.9k cache read, 100–450 cache write, 35–175 output. Compaction notes (Haiku): ~1.3k in / ~600 out. Full 30-min totals: measure in your voice run. |
| Evaluation (Opus 5.5, effort high) | — | **34–50 s**; ~3.2k input (1.4k cached) + 3–5k output incl. thinking, for 1–2 min scripted interviews. Longer interviews: measure in your voice run. |
| Memory write (Haiku) | — | Per interview: writer ~2.4k in / 0.5–1.3k out, merge judge ~0.9k in / ~40 out, profile ~1.2k in / 0.2–1k out; **~10–17 s** in the background. Brief 446–552 tokens with 3 past interviews. |
| Debrief | — | System prompt ~**6.3k** tokens (cache write once, then read); turns ~4–12k cache read, 100–900 output (board turns highest). Takeaways (Haiku): ~1.3k in / ~210 out. |
| Deepgram cost per 30-min interview | ~$0.60 (TTS ~$0.45 + STT ~$0.12) | Rates confirmed in F0.5 spike: TTS $0.030 / 1k chars, STT $0.0077/min + $0.0013/min keyterms (spike run: 1,482 chars = $0.044, 14 s STT = $0.002). Real per-interview totals come from the `usage` table in Phase 1+. |
