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
| F4.1 | Wrap-up transition | ✅ | The room switches once the closing line has played: "Interview complete" + duration, questions, end reason, "Evaluating…". Evaluation starts by itself (and again if an `evaluating` interview is opened after a restart); failures show the reason + **Retry**. Live `evaluation` messages over the socket. |
| F4.2 | Evaluator | ✅ | `evaluation/`: one-shot Opus 5.5, effort high, zod-validated JSON, one retry with the error. Input: rubric + level bar + goal, transcript (verbatim ≤ 24k tokens, else notes + latest turns), workspace summary (≤ 6k), interviewer board. Hints counted, untested dimensions `null`. Too little to judge / playground → "insufficient" without a model call. Real runs: 34–50 s; same HLD answers scored **68 at mid, 44 at senior**; LLD senior 24, behavioral junior 32 (canned answers that dodged questions — called out with evidence). |
| F4.3 | Report page | ✅ | `/report/:id`: header (type, level, date, duration, end reason, hints), score ring + hire pill + summary, expandable 1–5 dimension bars, question accordion with hidden "strong answer", strengths / improve / study columns, "From your discussion", collapsible transcript, discussion and read-only final workspace + board. Polls while evaluating; Retry on failure; Rejoin if still live. |
| F4.4 | Post-interview discussion offer | ✅ | Panel "Want to talk it through with your interviewer?" with Start discussion / Not now ("Not now" → `report → closed` → report page). Discuss is available any time from the report page and the room; no offer for unscored interviews. |
| F4.5 | Debrief mode | ✅ | Same session in `phase: 'debrief'`: own SDK session (resumed on reopen), mentor persona `prompts/debrief.md` + facts + scorecard + transcript (≤ 5k tokens) as a stable cached prompt (~6.3k), effort medium, no clock. Tools: board, `read_workspace`, `end_discussion`. Turns/board/usage tagged `debrief`; compaction keeps debrief notes. **End discussion** button and by voice. Mentor drew a mermaid diagram on the board in the real run. |
| F4.6 | Debrief takeaways | ✅ | Haiku writes 3–5 bullets (≤ ~130 words; ~1.3k in / ~210 out) when the discussion ends, merged with earlier ones on reopen. Saved in `interviews.debrief_md` + `fts_memory` (`source='debrief'`), shown under "From your discussion". |

**Implemented: 6 / 6** · **Next up:** your voice run, then Phase 5
