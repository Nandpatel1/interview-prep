# Phase 8 — Teach mode ("Learn")

**Goal:** a teacher, not a reviewer. Pick any topic, or one you missed in an interview, and Alex teaches it to you by voice:
- simply, warmly and precisely,
- visual-first, with the board moving in step with the explanation,
- interactive, with checks, quizzes, demos, practice and "I'm lost" buttons,
- with notes and flashcards left behind so it sticks.

**Why:** the post-interview discussion (F4.5) is a review. Its persona says "put it on the board, say one short line", replies are capped at ~120 words, and nothing checks that you understood. Teaching needs a different shape, and a better prompt alone won't give it that.

**Depends on:** Phases 1–7. The lesson reuses the voice loop, board, workspace, compaction and usage accounting.

**When this phase is done you can:**
1. Open **Learn**, type "consistent hashing", and press **Start lesson**.
2. Alex asks one question to see what you know, then puts a short roadmap up.
3. Alex explains with an analogy, then walks a diagram step by step. Each step lights up as Alex talks about it.
4. Alex gives you a quick quiz to click and builds a small interactive demo you can play with.
5. You tap **I'm lost** and Alex re-explains it another way.
6. Alex sets you an exercise in your editor and reviews it.
7. At the end you have notes and flashcards. The flashcards come back for review on later days.

---

## How it fits (design)

- **A lesson is a row in `interviews` with `kind = 'lesson'`.** Turns, board, workspace and usage all hang off `interviews.id`, so this reuses them. Every interview-only view (dashboard, history, progress, memory, setup pre-fill) filters `kind = 'interview'`. Lesson details live in `config.lesson`.
- **Status:** `setup → lesson → closed ⇄ lesson`. A closed lesson can be continued any time and resumes its SDK session.
- **Session phase `lesson`** in `InterviewSession`. Like the debrief, it has its own persona and tools and no hard stop. Unlike the debrief, it has a soft clock tag (`[12:30 / 20:00]`) so the teacher can pace itself, and a gentle time note instead of "wrap up now".
- **Token rules (architecture §4) still hold:**
  - Stable cached prefix: teacher persona + lesson facts + small memory note + (from an interview) a capped excerpt of that scorecard.
  - Per-turn messages stay tiny: reactions and quiz answers are one-line notes.
  - Demos are built **outside** the teacher's context.
  - Compaction keeps long lessons small.
  - Notes and flashcards are written by Haiku once, at the end.

---

## F8.1 — Lesson data + API

**Acceptance criteria:**
- [ ] Migration 009 does the following:
  - adds `interviews.kind`, `lesson_plan_json`, `lesson_notes_md`;
  - adds a `cards` table (front, back, Leitner box, due);
  - rebuilds `turns` / `board_items` so `phase = 'lesson'` and the new board kinds are allowed.
- [ ] `POST /api/lessons` creates a lesson. Fields: `topic`, `known` (new / basics / solid), `goal` (interview / understand / refresh), `minutes`, `focus?`, `teacher?`, `sourceInterviewId?`.
- [ ] The REST API also covers:
  - `GET /api/lessons` (list),
  - `GET /api/lessons/:id` (notes, cards, plan),
  - `GET /api/lessons/suggestions` (study topics from recent reports + memory weak spots),
  - `GET /api/cards/due`,
  - `POST /api/cards/:id/review`.
- [ ] Lessons never show up in the dashboard, history, progress, memory catch-up or the setup pre-fill.

## F8.2 — Teacher persona + prompt

**Acceptance criteria:**
- [ ] `prompts/teacher.md` sets the teaching method:
  - Diagnose first, then plan.
  - For each step: intuition → picture → mechanics → concrete example → check.
  - Speak in bite-sized chunks, then hand back to the learner.
  - Adapt to reactions.
  - Use the interview angle when the goal is interviews.
  - Recap at the end.
  - Warm, human and precise.
- [ ] The system prompt is persona + lesson facts + (optional) memory note ≤ ~300 tokens + (optional) source-interview excerpt ≤ ~1.2k tokens. It is byte-stable across turns and restarts.
- [ ] Prompt + tools stay ≤ ~5.5k tokens. Measured in the check script.

## F8.3 — Teaching tools

**Acceptance criteria:**
- [ ] `show_on_board` as before, plus `highlight` (code line numbers, or flowchart node ids).
- [ ] `walkthrough(title, frames[])`: step-by-step visual.
  - A frame that leaves out `content` reuses the previous frame's, so "same diagram, now highlight B" costs a few tokens.
  - The teacher writes `[step N]` in its speech. The server strips the tag (never spoken) and sends a cue that the browser applies when the **audio** reaches that point.
- [ ] `quiz(question, options, answer, explain)`: clickable multiple choice. The answer is saved, the browser shows right/wrong at once, and the teacher gets a one-line note after its current reply.
- [ ] `lesson_plan(steps?, current)`: the roadmap rail. It is saved, so it survives a reload.
- [ ] `build_demo(title, spec)`: a background one-shot (Sonnet 5.5) writes one self-contained HTML widget. It shows on the board in a sandboxed iframe: scripts only, no network (CSP), opaque origin. The teacher is told when it is ready; the HTML never enters its context.
- [ ] `read_workspace` / `seed_workspace` for practice; `end_lesson`.

## F8.4 — Learner interaction

**Acceptance criteria:**
- [ ] Reaction chips: **I'm lost · Slower · Example? · Go deeper · Got it · Quiz me**.
  - A chip interrupts the teacher, like a raised hand, and sends a one-line note.
  - They are disabled while recording.
- [ ] **Ask about this** on a board item (and walkthrough step): your next message carries "(pointing at …)".
- [ ] Quizzes answer by click. Walkthroughs can be stepped by hand, and the teacher's cues move them too.
- [ ] Interactive demos can be expanded to a large view.

## F8.5 — Lesson room (`/lesson/:id`)

**Acceptance criteria:**
- [ ] The board is the stage: it opens on the Board tab and takes a wider share of the screen.
- [ ] The roadmap rail runs across the top.
- [ ] A compact conversation column holds the orb, captions, mic, chips, typing and transcript.
- [ ] The workspace (whiteboard + files) is one tab away.
- [ ] Not started → **Start lesson**. Closed → **Lesson complete**: notes, flashcards, **Review cards**, **Continue lesson**.
- [ ] **End lesson** stops right away. The voice equivalent is the teacher calling `end_lesson` after a recap.

## F8.6 — Notes + flashcards + review

**Acceptance criteria:**
- [ ] When a lesson ends, Haiku writes notes (≤ ~300 words: key ideas, mental model, pitfalls, what you practised, next) and 4–10 flashcards, in one call. On a continued lesson, it merges them with the earlier notes and adds new cards.
- [ ] Notes go into `fts_memory` (`source='lesson'`), so the interviewer's `recall_memory` can find what you studied.
- [ ] Review uses Leitner boxes 1→5 (intervals 1, 3, 7, 16, 35 days). **Again** sends a card back to box 1, due again in 10 minutes.

## F8.7 — Entry points

**Acceptance criteria:**
- [ ] A **Learn** item in the sidebar opens `/learn`, with:
  - a topic box with known / goal / length / teacher options,
  - suggestions,
  - due cards,
  - your lessons.
- [ ] Report → each study topic has **Teach me**. The after-interview panel has **Learn what I missed**. Both create a lesson linked to the interview and open it.

---

## Definition of done (Phase 8)

- A real lesson by voice uses walkthrough cues, a quiz, the roadmap and a demo. The board moves with the voice.
- Unit tests cover:
  - tag filtering and cues,
  - lesson tools,
  - prompt stability and size,
  - lesson status flow,
  - card scheduling,
  - routes and exclusions.
- `npm run check` is green.

---

## Progress

| ID | Functionality | Status | Notes |
|---|---|---|---|
| F8.1 | Lesson data + API | ✅ | Migration 009: `interviews.kind` (`lesson`), `lesson_plan_json`, `lesson_notes_md`, `cards`; `turns`/`board_items` rebuilt for the new CHECKs. `/api/lessons` (create, list, suggestions, detail), `/api/cards/due`, `/api/cards/:id/review`. Lessons stay out of history, dashboard, last-config, data counts; deleting one deletes its cards. Route tests. |
| F8.2 | Teacher persona + prompt | ✅ | `prompts/teacher.md` (Alex as teacher: intuition → picture → mechanics → example → check; ≤120 words before handing back). `buildLessonPrompt` is byte-stable: memory note (≤300 tok) stored in `brief_md` at first open; source-interview scorecard excerpt ≤1.2k tok. Prefix ≈ **2.6k** est. (1.6k prompt + 1.0k tool schemas) vs ≈2.0k for an HLD interview; test-capped at 5.5k with full memory + source. |
| F8.3 | Teaching tools | ✅ | `walkthrough` (frames reuse the previous content; code-line / flowchart-node highlights), `quiz`, `lesson_plan`, `build_demo` (Sonnet 5.5 one-shot in the background; HTML never enters the teacher's context; sandboxed iframe + CSP), plus `show_on_board`, workspace tools, `end_lesson`. `[step N]` cues in speech → `board.cue` at a character offset, applied when the caption reveal gets there (in sync with the voice). |
| F8.4 | Learner interaction | ✅ | Reaction chips (I'm lost ⌥L · Slower · Example? · Go deeper · Quiz me · Got it) barge in with a one-line note; quiz answers and "demo ready" are deferred until the teacher stops talking; "Ask about this" on any board item rides along with the next message; step through walkthroughs by hand (buttons, ←/→). |
| F8.5 | Lesson room | ✅ | `/lesson/:id`: top bar (topic, teacher, soft "N min of ~M", End lesson), roadmap rail, orb + captions + mic + chips on the left, board-first workspace (62%, own size key) on the right; autostart from Learn; "Nice work" screen with notes, cards and Continue (resumes the same SDK session). Shared room parts moved to `RoomParts.tsx`. |
| F8.6 | Notes + flashcards + review | ✅ | Haiku writes notes (Key ideas / Mental model / Watch out for / You practised / Next) + 4–10 cards after each lesson; continued lessons merge. Notes indexed in `fts_memory` (`source='lesson'`), so interviews can recall them. Leitner boxes 1–5 → 1/3/7/16/35 days, "Again" = box 1 in 10 min. Review dialog (flip, 1/2 keys) on Learn; "Practise now" after a lesson. |
| F8.7 | Entry points | ✅ | Sidebar **Learn** page (topic, how well you know it, goal, minutes, teacher, focus; suggestions from recent reports + weak spots; due cards; your lessons). "Teach me" on each report study topic; "Learn what I missed" after an interview (lesson aimed at that interview's scorecard). Usage page labels lesson rows. |

**Implemented: 7 / 7** · Fake-provider e2e (`e2e/lesson.spec.ts`) passes; a real-Claude text run (Opus 5.5 medium) passed: roadmap + walkthrough on the first turns, no tags leaked, good notes and cards. **Your voice run is pending.**
