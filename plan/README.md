# Interview Prep — Plan (start here)

> **New session? Read this file first, then `architecture.md`, then the first phase whose progress table is not all ✅.**

## 1. What we are building

A **local web app** for realistic mock interviews by voice.

- The interviewer is **Claude**, running on the Claude subscription already logged in to Claude Code on this machine (through the Claude Agent SDK). It needs no API key and has no per-token bill.
- You **talk** to it and it **talks back** in a natural human voice:
  - Speech-to-text: **Deepgram Nova-3**.
  - Text-to-speech: **Deepgram Aura-2**.
  - One Deepgram API key covers both.
- **Push-to-talk:** press a shortcut to start speaking, press it again to send your answer.
- **Interview types**, chosen before the interview starts: resume-based, technology-specific, DSA/coding, LLD / machine coding, HLD / system design, database, behavioral, and mixed.
- **Duration:** chosen up front, 30 minutes by default. The interview ends when the interviewer decides time is up, when you say you want to stop, or when you click **End interview**.
- **Workspace:**
  - An **interviewer board**, where Claude shows code, diagrams and tables.
  - **Your workspace**: a code editor with a file/folder tree (for LLD and machine coding) and a whiteboard (for HLD).
- **After the interview:**
  - An evaluation with a **score** and a detailed report.
  - An optional **post-interview discussion**, where Claude acts as a mentor.
- **Dashboard:** score history and progress for each interview type.
- **Memory:** it remembers what matters from past interviews (weak areas, questions already asked, progress) and forgets the rest. It retrieves only what's needed, when it's needed.
- **Token efficiency is a first-class requirement.** Long interviews must not burn through the 5-hour subscription window. See `architecture.md` → *Token strategy*.
- **All data stays local:** one SQLite file plus a folder of workspace files. No accounts and no cloud database. Anyone who clones the repo gets their own empty local data.

## 2. Decisions already made (don't relitigate without the user)

| Topic | Decision | Why |
|---|---|---|
| Interviewer model | **Chosen per interview on the setup screen**: Opus 5.5 or Sonnet 5.5, effort low / medium / high. Default **Opus 5.5 (`claude-opus-5-5`), effort `medium`** (changeable in Settings) | User's choice. Medium keeps spoken replies quick. |
| Evaluation model | Opus 5.5, effort `high`, once per interview | Scoring quality matters, and it runs only once. |
| Background work | **Haiku 5.5 (`claude-haiku-5-5`)** for summaries, compaction, memory | Cheap, and keeps Opus's context small. |
| Claude access | **Claude Agent SDK** (`@anthropic-ai/claude-agent-sdk`) using the logged-in Claude Code subscription | Uses the user's subscription, not an API key. |
| Voice out (TTS) | **Deepgram Aura-2**, streamed | User's choice after a local + cloud bake-off. Fast and natural. Local models were slower or less natural on the M2 Air. |
| Voice in (STT) | **Deepgram Nova-3**, streamed while recording, with keyterms (tech vocabulary). Built behind an `SttProvider` interface so a free local model (Parakeet via MLX) can replace it later | Costs only ~$0.10–0.15 of a ~$0.60 interview (TTS is ~$0.45). The $200 credit still covers ~330 interviews vs ~440 with TTS alone. Gives live captions, keyterms, instant final transcript, and no RAM use on the 16 GB Mac. |
| Talk mode | Push-to-talk **toggle**. Default shortcut **⌥ Space** (rebindable), plus an on-screen mic button. Hold-to-talk is an option in Settings (F7.2) | User's requirement. Works while typing in the editor. |
| Storage | **SQLite** (`data/app.db`, better-sqlite3, FTS5) + workspace files under `data/workspaces/` | Local, zero-setup, one file, full-text search built in. |
| UI | Dark mode only, spacious, calm. React + Vite + Tailwind | User's requirement: "very smooth, beautiful, intuitive, not cluttered". |

## 3. How to use this plan

- Each phase file lists **functionalities**, each with an ID like `F2.6`. Each has:
  - what it does,
  - **acceptance criteria** (how we know it works),
  - implementation notes.
- At the **bottom of every phase file** there is a **Progress table**. When you finish a functionality:
  1. Set its status to ✅ and add a short note (files touched, anything surprising).
  2. Update the "Implemented: X / N" count under that table.
  3. Update the phase row in the table below.
- Work phases **in order**. A phase may start only when the previous phase is ✅, or when its "Depends on" line says otherwise.
- If a decision changes during implementation, record it in `architecture.md` → *Decision log*.

**Status legend:** ⬜ Not started · 🟡 In progress · ✅ Done · ⏸️ Deferred / blocked (say why in Notes)

## 4. Phases

| # | Phase | File | Goal in one line | Status |
|---|---|---|---|---|
| 0 | Foundations & spikes | [phase-0-foundations.md](phase-0-foundations.md) | Repo, config, DB, design system; prove Claude SDK + Deepgram work as planned | ✅ |
| 1 | Voice loop | [phase-1-voice-loop.md](phase-1-voice-loop.md) | Push-to-talk → transcript → Claude → natural voice reply, fast | ✅ |
| 2 | Interview engine | [phase-2-interview-engine.md](phase-2-interview-engine.md) | Setup screen, interview types, human-like interviewer, timer, ending, compaction | ✅ (your voice run pending) |
| 3 | Workspace | [phase-3-workspace.md](phase-3-workspace.md) | Interviewer board, code editor, file tree for LLD, HLD whiteboard | ✅ (your voice run pending) |
| 4 | Evaluation & debrief | [phase-4-evaluation-and-debrief.md](phase-4-evaluation-and-debrief.md) | Score + report at the end, then optional post-interview discussion | ✅ (your voice run pending) |
| 5 | Dashboard & history | [phase-5-dashboard.md](phase-5-dashboard.md) | Progress per interview type, history, usage | ✅ (your check pending) |
| 6 | Memory system | [phase-6-memory.md](phase-6-memory.md) | Human-like memory: keep what matters, forget the rest, recall on demand | ✅ (your voice run pending) |
| 7 | Polish & hardening | [phase-7-polish.md](phase-7-polish.md) | Settings, animation, resilience, docs, end-to-end test | ✅ (your voice run pending) |
| 8 | Teach mode | [phase-8-teach-mode.md](phase-8-teach-mode.md) | Voice lessons on any topic with visuals that follow the voice, quizzes, demos, notes and flashcards | ✅ (your voice run pending) |

**Why this order:**
- Phases 0 and 1 settle the two riskiest parts: Claude via the subscription, and voice latency.
- Phase 2 makes a real interview possible.
- Phases 3–5 complete the product.
- Memory (6) comes after evaluations exist, because it is built from them.

## 5. Running heavy jobs

If you have `headroom` installed, use it for heavy jobs such as `headroom --mem 4G -- npm run build`. Otherwise use the npm commands directly.

## 6. Glossary

- **Turn**: one candidate message plus the interviewer's reply.
- **Board**: the read-only panel where the interviewer shows things.
- **Workspace**: the candidate's editor, file tree and whiteboard.
- **Playbook**: the per-interview-type instructions given to the interviewer (`apps/server/src/prompts/types/*.md`).
- **Brief**: the short memory summary about the candidate, built before each interview.
- **Digest**: the short summary stored for each finished interview.
- **Debrief**: the post-interview discussion.
- **Compaction**: replacing old turns with a short summary to keep context small.
