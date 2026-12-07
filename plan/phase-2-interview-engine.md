# Phase 2 — Interview engine

**Goal:** turn the voice loop into a **real interview**:
- a setup screen,
- an interviewer that behaves like a thoughtful human (follow-ups, adapting, pacing),
- a playbook for each interview type,
- a timer,
- every way an interview can end,
- context compaction, so long interviews stay cheap.

**Depends on:** Phase 1.

**When this phase is done you can:** choose "LLD, Senior, 30 min" on `/new`, start, and be interviewed by voice. The interviewer paces itself, wraps up near 30 minutes, and the interview ends cleanly whether it chooses to end it, you say "let's stop here", or you click **End interview**. The workspace panels and scoring come later.

---

## F2.1 — Setup screen (`/new`)

**What:** a simple, spacious form in three steps.

**Acceptance criteria:**
- [ ] **Step 1 — Type.** One large card per type, each with an icon and a one-line description:

  | Type | Asks about |
  |---|---|
  | Resume-based | Deep-dives into your own projects and claims |
  | Technology-specific | Asks which tech: Java, Spring, React, Node, Go, Python, Kubernetes, AWS, … (free text allowed) |
  | DSA / Problem solving | Algorithms, data structures, complexity |
  | LLD / Machine coding | Class design, patterns, a working code structure |
  | HLD / System design | Architecture, scale, trade-offs |
  | Database | SQL, modelling, indexing, transactions, NoSQL trade-offs |
  | Behavioral | STAR stories, ownership, conflict |
  | Mixed | A realistic blend, chosen by the interviewer |

- [ ] **Step 2 — Details:**
  - Level: Junior / Mid / Senior / Staff.
  - Duration: 15 / 30 / 45 / 60 min, or custom. The default is **30**.
  - Optional "Target role or company" and "Anything to focus on?" fields.
- [ ] **Step 3 — Ready check:** a summary, plus a mic check (speak and see the level meter) and a sound check (play a voice sample). Then a single **Start interview** button.
- [ ] Resume-based (and Mixed, when a resume exists) requires a resume. If there's none, it links to F2.2 inline.
- [ ] The last used settings are pre-filled.

---

## F2.2 — Resume intake

**What:** upload a PDF or paste text once, then reuse it.

**Acceptance criteria:**
- [ ] A PDF is parsed to text on the server (e.g. `unpdf`). Pasted text is accepted as-is.
- [ ] Haiku condenses it into a **≤ ~400-token** structured summary: role history, key projects with claimed impact, skills, and "claims worth probing".
- [ ] The condensed version is shown and editable. Only the condensed version goes into interviews.
- [ ] Multiple resumes can be stored; one is active.

---

## F2.3 — Interview-type playbooks

**What:** one markdown file per type in `apps/server/src/prompts/types/`.

**Acceptance criteria:**
- [ ] Each playbook defines:
  1. Goal of this interview type.
  2. Typical structure with rough time split (e.g. LLD: clarify requirements 5' → entities & relationships 10' → class design & patterns 15' → extensibility questions 5').
  3. The kinds of questions to ask, and how to **pick fresh ones** (avoid questions in the brief's "already asked" list).
  4. Follow-up and probing patterns ("why that over X?", "what breaks at 10× load?", "walk me through the failure case").
  5. Hint policy: when to give a hint, how small, and to note in the transcript that a hint was given.
  6. Rubric dimensions, which the evaluator uses in Phase 4. For example, HLD: requirements gathering, high-level design, deep dive, scalability & trade-offs, communication.
  7. When to use the board, the workspace or `seed_workspace`.
- [ ] Each playbook stays under ~800 tokens.
- [ ] Level (junior … staff) changes depth and expectations through a short level section, not separate files.

---

## F2.4 — Interviewer persona prompt

**What:** `prompts/persona.md`, the static instructions that make the interviewer feel human.

**Acceptance criteria:**
- [ ] **Speaks like a person:**
  - short spoken sentences, natural acknowledgements ("Okay.", "Got it.", "Hmm, interesting."),
  - one question at a time,
  - usually 1–4 sentences per reply,
  - no bullet lists or markdown in speech.
- [ ] **Interviews like a good human:**
  - listens, then follows up on what the candidate *actually said*,
  - adapts difficulty up or down from the answers,
  - lets the candidate think ("take your time"),
  - doesn't lecture or give answers away during the interview,
  - stays neutral but warm.
- [ ] **Uses tools correctly:**
  - code, diagrams and tables go to `show_on_board` and are never read aloud,
  - calls `read_workspace` before commenting on the candidate's code,
  - calls `recall_memory` sparingly, only when the past is clearly relevant,
  - calls `end_interview` after its closing line.
- [ ] **Understands the clock tag** `[mm:ss / mm:ss]` and paces against the playbook's time split.
- [ ] **Handles meta requests:** "can you repeat?" → repeats more simply; "let's end" → confirms briefly, then closes; off-topic chat → is politely steered back.
- [ ] The opening line is a brief, warm introduction and a statement of the format, then the first question.
- [ ] Persona + one playbook + tool definitions ≤ 4k tokens (measured).

---

## F2.5 — Context assembly (cache-friendly)

**What:** the server builds the system prompt **once** per interview, in a fixed order.

**Acceptance criteria:**
- [ ] The order is: persona → playbook (type + level section) → session facts (role, focus, duration) → candidate brief (empty until Phase 6) → condensed resume (only when relevant).
- [ ] Nothing in the system prompt changes during the interview. Dynamic data goes in user messages.
- [ ] A test asserts that, for the same inputs, the assembled prompt is byte-identical across calls (cache stability).

---

## F2.6 — Clock & pacing

**What:** server-side interview time.

**Acceptance criteria:**
- [ ] The timer starts when the interviewer's first audio starts. Pauses stop it.
- [ ] Each candidate turn is prefixed with `[elapsed / planned]`, e.g. `[12:30 / 30:00]`.
- [ ] At **80%** of planned time, a one-line note is attached to the next candidate turn: `(time check: ~6 min left — start steering to a close)`. At **100%**: `(time is up — wrap up now)`.
- [ ] Hard stop at **planned + 5 min**: the server asks for a closing line and ends the interview.
- [ ] The UI shows a quiet timer in the top bar that turns amber in the last 20%.

---

## F2.7 — Ending the interview (all three ways)

**Acceptance criteria:**
- [ ] **Interviewer decides:** it says a closing line and calls `end_interview(reason)`. The server waits for that line's audio to finish, then moves to `wrapping`.
- [ ] **Candidate says so** ("I'd like to stop", "let's end here"): the interviewer briefly confirms, closes, and calls `end_interview`.
- [ ] **End interview button**, always visible in the top bar:
  - It opens a confirm dialog ("End now? You'll get your score next.").
  - On confirm, the server injects `(candidate ended the interview)`.
  - The interviewer gives a one-sentence goodbye, with no new questions.
- [ ] `end_reason` is saved as `interviewer` / `candidate_voice` / `candidate_button` / `time_cap`.
- [ ] After ending, the mic is disabled and the UI moves to the "Interview complete" screen (Phase 4 fills it with scoring).

---

## F2.8 — Interview state machine & persistence

**What:** implement the states in `architecture.md` §7.

**Acceptance criteria:**
- [ ] Status transitions are enforced on the server (an invalid transition is an error) and broadcast as `state.changed`.
- [ ] Refreshing the browser mid-interview reconnects to the same live interview, restores the transcript, and continues.
- [ ] A server restart mid-interview resumes the SDK session with `resume` and continues.
- [ ] **Pause** button: stops the timer and the mic. The interviewer is told `(paused)` and `(resumed)` only if needed. Pausing does not cost tokens.

---

## F2.9 — Transcript persistence

**Acceptance criteria:**
- [ ] Every candidate and interviewer turn is saved with its text, timestamps, phase and usage.
- [ ] Interviewer turns are saved after streaming completes. Interrupted (barged-in) replies are saved with what was actually spoken and an `interrupted` flag.
- [ ] Transcript chunks are also written to `fts_memory` for Phase 6 search.

---

## F2.10 — Context compaction

**What:** keep the live context small in long interviews (`architecture.md` §4, point 7).

**Acceptance criteria:**
- [ ] After each turn, the total context is estimated from `usage`. Above the threshold (default **30k tokens**, configurable), compaction runs **between turns**, never mid-reply.
- [ ] Haiku writes "interview so far" notes (≤ ~600 tokens): questions asked, the gist and quality of each answer, hints given, open threads, current phase of the playbook.
- [ ] A new SDK session starts with the same system prompt plus a first user message holding the notes and the last 4 turns verbatim. `interviews.sdk_session_id` and `compaction_md` are updated.
- [ ] The candidate notices nothing: no extra delay over ~1 s on the next turn.
- [ ] A forced-compaction test shows the interviewer still knows earlier questions and doesn't repeat them.

---

## F2.11 — Interview room layout v1

**What:** the focused interview screen, before the workspace exists.

**Acceptance criteria:**
- [ ] **Top bar:** interview type + level, timer, Pause, **End interview**.
- [ ] **Centre:** the interviewer orb + current caption.
- [ ] **Below:** mic button with the shortcut hint, and the collapsible transcript.
- [ ] The screen is spacious and calm, with no clutter. It looks good at 1280×800 and larger.
- [ ] An empty slot on the right is reserved for the workspace (Phase 3).

---

## Definition of done (Phase 2)

- A full 30-minute LLD and a 15-minute behavioral interview, run by voice, feel natural:
  - follow-ups refer to what was said,
  - no repeated questions,
  - the interviewer paces to time and closes properly.
- All three ending paths work.
- Compaction has been triggered at least once in a real run, with no visible effect.

---

## Progress

| ID | Functionality | Status | Notes |
|---|---|---|---|
| F2.1 | Setup screen | ⬜ | |
| F2.2 | Resume intake | ⬜ | |
| F2.3 | Interview-type playbooks | ⬜ | |
| F2.4 | Interviewer persona prompt | ⬜ | |
| F2.5 | Context assembly (cache-friendly) | ⬜ | |
| F2.6 | Clock & pacing | ⬜ | |
| F2.7 | Ending the interview (3 ways) | ⬜ | |
| F2.8 | State machine & persistence | ⬜ | |
| F2.9 | Transcript persistence | ⬜ | |
| F2.10 | Context compaction | ⬜ | |
| F2.11 | Interview room layout v1 | ⬜ | |

**Implemented: 0 / 11** · **Next up:** F2.1
