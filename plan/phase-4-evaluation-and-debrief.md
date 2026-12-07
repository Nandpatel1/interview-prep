# Phase 4 — Evaluation & post-interview discussion

**Goal:** when an interview ends:
1. The candidate gets an honest **score and report**.
2. The interviewer asks whether they want a **post-interview discussion**.
3. If yes, the discussion continues by voice, with Claude acting as a mentor.

**Depends on:** Phase 2 (ending, transcript). Phase 3 is recommended, so code can be part of the evaluation.

**When this phase is done you can:** finish an interview, see "Evaluating your interview…", get a report with an overall score, dimension scores and specific evidence, then choose "Discuss with interviewer". You can ask "what would a great answer to the caching question have been?" and get a spoken explanation, with code on the board.

---

## F4.1 — Wrap-up transition

**Acceptance criteria:**
- [ ] After the closing line finishes playing, the room fades to an **"Interview complete"** screen showing duration, number of questions and a calm progress indicator ("Evaluating…").
- [ ] Evaluation starts automatically in the background.
- [ ] If evaluation fails, there's a **Retry** button. The interview data is never lost.

---

## F4.2 — Evaluator

**What:** a **one-shot** call to Opus 5.5 with effort `high`, using `prompts/evaluation.md`.

**Acceptance criteria:**
- [ ] **Input:**
  - the type's rubric dimensions (from the playbook),
  - the level,
  - the transcript, using compaction notes plus verbatim turns so it fits comfortably,
  - a final workspace summary (file tree + key files, capped),
  - the board items.
- [ ] **Output:** strict JSON, validated with zod and retried once if invalid:

  ```jsonc
  {
    "overall": 0-100,
    "hireSignal": "strong_no" | "no" | "lean_no" | "lean_yes" | "yes" | "strong_yes",
    "summary": "2-3 sentences",
    "dimensions": [{ "name": "...", "score": 1-5, "evidence": "quote/paraphrase", "advice": "..." }],
    "questions": [{ "question": "...", "answerQuality": 1-5, "notes": "...", "idealAnswerSketch": "..." }],
    "strengths": ["..."],
    "improvements": ["..."],
    "studyTopics": ["..."]
  }
  ```

- [ ] Scoring is **calibrated to the selected level**: a senior is judged as a senior. The prompt includes anchor descriptions for each score.
- [ ] Hints given during the interview are taken into account.
- [ ] The result is saved in `evaluations`. Token usage is logged.

---

## F4.3 — Report page (`/report/:id`)

**Acceptance criteria:**
- [ ] **Header:** type, level, date, duration, end reason.
- [ ] **Score:** a large score ring (0–100), the hire signal as a pill, and the summary.
- [ ] **Dimensions:** horizontal bars from 1 to 5, each expandable to show evidence and advice.
- [ ] **Questions:** an accordion. Each question shows answer quality, notes, and an "ideal answer sketch" that is hidden until clicked, so the candidate can self-test.
- [ ] **Strengths / improvements / study topics:** three clean columns.
- [ ] **Full transcript and final workspace:** collapsible, read-only.
- [ ] The page is calm and readable, not a wall of text. Typography and spacing follow the design system.

---

## F4.4 — Post-interview discussion offer

**Acceptance criteria:**
- [ ] When the report is ready, a gentle panel appears: **"Want to talk it through with your interviewer?"** with **Start discussion** and **Not now**.
- [ ] "Not now" closes the interview and goes to the report. The discussion can still be started later from the report page, any time.

---

## F4.5 — Debrief mode

**What:** the same voice loop, board and workspace, with a different persona (`prompts/debrief.md`).

**Acceptance criteria:**
- [ ] It uses a **new** SDK session. Its system prompt is the debrief persona plus the evaluation JSON, compaction notes and the type's rubric, which is stable and cacheable.
- [ ] The mentor persona:
  - is candid and supportive,
  - explains ideal answers,
  - shows code and diagrams on the board,
  - answers "how did I do on X?" with evidence,
  - suggests what to practise next.
- [ ] Turns are saved with `phase = 'debrief'`. There's no timer, only an **End discussion** button and the voice equivalent.
- [ ] Debrief runs at effort `medium`, and uses compaction like Phase 2 if it grows long.

---

## F4.6 — Debrief takeaways

**Acceptance criteria:**
- [ ] When the debrief ends, Haiku writes ≤ ~200 tokens of takeaways: what the candidate asked about, what was explained, and any self-reported context (e.g. "was nervous", "never used Kafka"). These are saved for Phase 6 memory.
- [ ] The takeaways appear on the report under "From your discussion".

---

## Definition of done (Phase 4)

- Three different interview types produce sensible, evidence-based reports, with scores that differ by level.
- The debrief can be started right after the interview or later from the report, and works by voice with the board.

---

## Progress

| ID | Functionality | Status | Notes |
|---|---|---|---|
| F4.1 | Wrap-up transition | ⬜ | |
| F4.2 | Evaluator | ⬜ | |
| F4.3 | Report page | ⬜ | |
| F4.4 | Post-interview discussion offer | ⬜ | |
| F4.5 | Debrief mode | ⬜ | |
| F4.6 | Debrief takeaways | ⬜ | |

**Implemented: 0 / 6** · **Next up:** F4.1
