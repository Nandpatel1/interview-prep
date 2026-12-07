# Phase 0 — Foundations & spikes

**Goal:** a running skeleton (web + server + DB + design system), and **proof** that the two risky integrations work the way `architecture.md` assumes:
- Claude through the subscription, with a lean prompt and caching.
- Deepgram streaming STT and TTS.

**Depends on:** nothing.

**When this phase is done you can:**
- run `npm run dev`,
- open `http://localhost:5173`,
- see the dark app shell with empty pages,
- run two spike scripts that print measured Claude cache numbers and Deepgram latency.

**Out of scope:** any interview logic, audio in the browser, real screens.

---

## F0.1 — Monorepo scaffold

**What:** an npm-workspaces repo with `apps/web`, `apps/server` and `packages/shared`, laid out as in `architecture.md` §2.

**Acceptance criteria:**
- [x] `git init` is done, with a `.gitignore` covering `node_modules`, `data/`, `.env`, build output.
- [x] `apps/web`: Vite + React 19 + TypeScript (strict) + Tailwind CSS v4 + React Router.
- [x] `apps/server`: Node 24 + TypeScript (strict, ESM) + Fastify + `@fastify/websocket`, run with `tsx watch` in dev.
- [x] `packages/shared`: exports TS types, and both apps import from it.
- [x] Root `npm run dev` starts both, using `concurrently`. The web dev server proxies `/api` and `/ws` to the server (port 4317).
- [x] `GET /api/health` returns `{ ok: true }`, and the web app shows it.

**Notes:** keep dependencies minimal. Use the version-matched docs in `node_modules` rather than memory when wiring Vite, Tailwind or Fastify.

---

## F0.2 — Config & secrets

**What:** typed configuration loaded from `.env`.

**Acceptance criteria:**
- [x] `.env.example` documents `DEEPGRAM_API_KEY=` and optional `PORT`, `DATA_DIR`. *(`.env`, `.env.example` and `.gitignore` were already created during planning, and the user pastes their key into `.env`. Extend these files; never overwrite or print the key.)*
- [x] The server validates config with zod at startup. A missing key prints one friendly line explaining how to fix it, then exits.
- [x] The Deepgram key **never** reaches the browser. The server proxies all Deepgram traffic.

---

## F0.3 — SQLite database & migrations

**What:** `data/app.db` using `better-sqlite3`, WAL mode, plus a tiny migration runner (numbered `.sql` files).

**Acceptance criteria:**
- [x] On startup the server creates `data/` if it's missing and applies pending migrations in order.
- [x] Migration `001_init.sql` creates every table in `architecture.md` §3, including the `fts_memory` FTS5 virtual table.
- [x] A small typed repository layer exists (`db/repos/*.ts`). No ORM.
- [x] A test proves the migrations run on a fresh temp DB.

---

## F0.4 — Claude Agent SDK spike (subscription, lean prompt, cache)

**What:** a script `apps/server/scripts/spike-claude.ts` that runs a scripted 8–10 turn mock-interview conversation through the Agent SDK, configured exactly as the real interviewer will be.

**Acceptance criteria:**
- [x] It uses the **logged-in Claude Code subscription**, with no API key. If it isn't logged in, it prints "run `claude` and log in first".
- [x] The options are:
  - `model: 'claude-opus-5-5'`, `effort: 'medium'`,
  - custom `systemPrompt` string,
  - `tools: []`, `settingSources: []`,
  - one in-process MCP tool from `createSdkMcpServer` (a dummy `show_on_board`), allowed without prompts.
- [x] It runs **one long-lived session** (streaming input mode: an async generator of user messages), with `includePartialMessages: true`. It prints text deltas as they arrive.
- [x] For each turn it prints `input`, `cache_read`, `cache_write`, `output` tokens and time to first text delta.
- [x] The measured numbers are written into `architecture.md` §11. Expected: cache_read is ≥ 90% of input from turn 2 onward, and system prompt plus tools is ≤ 4k tokens.
- [x] The script also confirms that `resume: <sessionId>` continues the same conversation after the process restarts.
- [x] Anything that differs from `architecture.md` (option names, behaviour) is fixed in that doc and logged in its Decision log.

**Notes:** read the installed SDK's `sdk.d.ts` and README in `node_modules/@anthropic-ai/claude-agent-sdk` before writing code. Option names were checked against 0.3.x but may move.

---

## F0.5 — Deepgram spike (Aura-2 TTS + Nova-3 STT)

**What:** a script `apps/server/scripts/spike-deepgram.ts`.

**Acceptance criteria:**
- [x] **TTS:** it opens the Aura-2 streaming WebSocket, sends 3 sentences one at a time, saves the audio to `data/spike/tts.wav`, and prints the time to first audio byte for each sentence.
- [x] **STT:** it streams a WAV file (e.g. the TTS output) to Nova-3 streaming with `keyterm` values (e.g. "Redis", "Kafka", "idempotency"), sends `Finalize`, and prints partial and final transcripts plus the time from Finalize to the final result.
- [x] It lists 6–8 good English Aura-2 voices (male and female) and renders the same line in each to `data/spike/voices/`, so the user can **pick the default voice**. Record the choice in `architecture.md` and the settings default.
- [x] It records the cost per minute (STT) and per 1k characters (TTS) in `architecture.md` §11.

---

## F0.6 — Design system foundation

**What:** the visual base every later screen uses (see `architecture.md` §9).

**Acceptance criteria:**
- [x] Tailwind theme tokens for colours, radii, spacing, shadows and fonts (Inter, JetBrains Mono, self-hosted via `@fontsource`).
- [x] Base components:
  - `Button` (primary / secondary / ghost / danger), `Card`, `Pill`/`Badge`, `Dialog`, `Tooltip`, `Kbd` (renders a shortcut such as ⌥ Space),
  - `Toast`, `Spinner`, `EmptyState`, `SegmentedControl`, `Select`.
- [x] Use accessible primitives (Radix UI) where they help: Dialog, Tooltip, Select.
- [x] A hidden `/dev/ui` route shows every component, so the look can be checked at a glance.
- [x] Contrast for text vs background is at least WCAG AA.

---

## F0.7 — App shell & routes

**What:** the navigation frame and empty pages.

**Acceptance criteria:**
- [x] A left sidebar (collapsible) with Dashboard, New interview, History, Memory, Settings.
- [x] Routes:

  | Route | Page | Built in |
  |---|---|---|
  | `/` | Dashboard | Phase 5 |
  | `/new` | Setup | Phase 2 |
  | `/interview/:id` | Interview room | Phases 1–3 |
  | `/report/:id` | Report | Phase 4 |
  | `/history` | History | Phase 5 |
  | `/memory` | Memory | Phase 6 |
  | `/settings` | Settings | Phase 7 |

  Each page shows a tasteful empty state until its phase builds it.
- [x] The interview room route hides the sidebar (focus mode).

---

## F0.8 — Dev tooling

**Acceptance criteria:**
- [x] ESLint (typescript-eslint) + Prettier, plus `npm run check` (types + lint + tests across workspaces).
- [x] Vitest in both apps, with one sample test each.
- [x] A project `CLAUDE.md` tells new sessions to read `plan/README.md` first, and to run heavy jobs under `headroom`. *(Created during planning; keep it updated.)*

---

## Definition of done (Phase 0)

- All rows below are ✅.
- `npm run dev` works from a fresh clone (after `npm install`, `.env`, and logging in to `claude`).
- `architecture.md` §11 has real measured numbers for Claude caching and Deepgram latency.
- The default Aura-2 voice has been chosen by the user.

---

## Progress

| ID | Functionality | Status | Notes |
|---|---|---|---|
| F0.1 | Monorepo scaffold | ✅ | npm workspaces `@ip/web`, `@ip/server`, `@ip/shared`; TypeScript pinned to 6.0.x (typescript-eslint doesn't support TS 7 yet). Install scripts denied in `allowScripts`: better-sqlite3, esbuild and fsevents ship prebuilt binaries. Sidebar shows server health. |
| F0.2 | Config & secrets | ✅ | `src/config.ts` (zod) + Node's `process.loadEnvFile`. A missing key prints one line and exits 1. `/api/health` exposes only `deepgramConfigured`, never the key (tested). |
| F0.3 | SQLite database & migrations | ✅ | `src/db/{index,migrate}.ts`, `migrations/001_init.sql` (all §3 tables + FTS5 with porter stemming), repos: settings, interviews, usage. Tests use a fresh temp DB. |
| F0.4 | Claude Agent SDK spike | ✅ | `scripts/spike-claude.ts`. **Found and fixed a 153k-token leak** (claude.ai connectors) plus an auto-memory leak; isolation lives in `src/claude/options.ts`. Prefix ~1.6k tokens, 90.3% cache-read, resume works (94% cached). TTFT median 1.5–2.5 s (Opus always thinks briefly). Numbers in architecture §10–11. |
| F0.5 | Deepgram spike + voice choice | ✅ | `scripts/spike-deepgram.ts`. TTS first audio median 362 ms; STT Finalize → final 360 ms; keyterms work. User picked **Arcas** (`aura-2-arcas-en`) → `settings.voice` default + `DEFAULT_VOICE`. |
| F0.6 | Design system foundation | ✅ | Tokens in `apps/web/src/styles/index.css` (`@theme`); components in `src/components/ui/`; `/dev/ui` shows them all. WCAG AA contrast enforced by `lib/contrast.test.ts`. |
| F0.7 | App shell & routes | ✅ | `components/shell/*`, `router.tsx`, `routes/*`. Collapsible sidebar (remembered in localStorage); `/interview/:id` renders without the sidebar. |
| F0.8 | Dev tooling | ✅ | ESLint 10 flat config (typescript-eslint + react-hooks), Prettier, root `vitest.config.ts` with `server` and `web` projects, `npm run check`. |

**Implemented: 8 / 8** · **Phase 0 done.** Next up: Phase 1 → F1.1
