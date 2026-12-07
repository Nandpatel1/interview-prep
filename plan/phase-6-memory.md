# Phase 6 — Memory system

**Goal:** the interviewer **remembers like a human**:
- It keeps what matters across interviews: recurring weaknesses, strengths, questions already asked, goals, and what was discussed in debriefs.
- It forgets noise.
- It brings the right memory into an interview **at the right time**, without stuffing the context.

Read `architecture.md` §5 first.

**Depends on:** Phase 4 (evaluations + debrief takeaways are the input to memory).

**When this phase is done you can:** do a second HLD interview. The interviewer doesn't repeat last time's URL-shortener question, and it deliberately probes caching, which you were weak at last time ("Last time we talked about cache invalidation — let's see how you'd handle it here."). The context stays small.

---

## F6.1 — Memory data model

**Acceptance criteria:**
- [ ] Tables `profile`, `digests`, `memory_items` and `fts_memory` exist and are used as in `architecture.md` §3. Add a migration if Phase 0's schema needs changes.
- [ ] `memory_items.kind` is one of `weakness`, `strength`, `question_asked`, `topic_covered`, `goal`, `preference`, `context` (e.g. "targets backend roles at fintechs").
- [ ] Each item has `type_tags` (the interview types it applies to, or `*`), `importance` 1–5, `evidence_count`, `first_seen`, `last_seen`, `status`, `pinned`.

---

## F6.2 — Digest & memory writer

**What:** after evaluation (and again after a debrief, if one happens), Haiku writes the memory for that interview.

**Acceptance criteria:**
- [ ] It writes a **digest** of ≤ ~400 tokens: what was asked, how it went, key moments, and anything the candidate said about themselves.
- [ ] It records **questions asked**: a normalised list (e.g. "Design a URL shortener", "Explain Redis eviction policies"), stored in `digests.questions_json` and as `question_asked` items.
- [ ] It extracts **atomic items** with kind, type_tags and an importance suggestion. Each item is one short sentence.
- [ ] The digest is indexed in `fts_memory`.
- [ ] It runs in the background and never blocks the UI.

---

## F6.3 — Consolidation (keep vs forget)

**What:** merge new items into long-term memory, the way sleep consolidates memory.

**Acceptance criteria:**
- [ ] **Merge:** a new item that matches an existing one (same kind and type, similar meaning, judged by Haiku over candidate pairs from FTS) increments `evidence_count`, updates `last_seen`, and raises `importance` (max 5).
- [ ] **Resolve:** a `weakness` whose dimension later scores ≥ 4 in an evaluation is marked `resolved`. It is kept, but not shown in briefs.
- [ ] **Forget:** active items with importance ≤ 2 that haven't been seen in 60 days or 8 interviews are `archived`. Pinned items are never archived.
- [ ] **Profile rewrite:** Haiku rewrites `profile.profile_md` within **≤ ~500 tokens** from the active high-importance items and the score trend.
- [ ] A unit test with fixtures covers merge, resolve and forget.

---

## F6.4 — Pre-interview brief

**What:** a compact memory block placed in the cached system prompt (F2.5) at interview start.

**Acceptance criteria:**
- [ ] Built from:
  - the profile,
  - the top active items for this type (ranked by importance × recency, ~8 items),
  - questions already asked in this type over the last ~10 interviews (titles only),
  - the last score and the main improvement for this type.
- [ ] A hard budget of **≤ ~600 tokens**, enforced by trimming the lowest-ranked items first.
- [ ] The persona tells the interviewer to:
  - avoid repeating listed questions,
  - probe known weak areas naturally,
  - never mention internal memory mechanics.
- [ ] A dev view shows the exact brief used for each interview.

---

## F6.5 — `recall_memory` tool

**Acceptance criteria:**
- [ ] `recall_memory(query)` runs an FTS5 search over digests and transcript chunks (BM25), and returns the top 3 snippets with date and type, ≤ 300 tokens in total.
- [ ] Results exclude the current interview.
- [ ] The persona tells the interviewer to call it only when the past is clearly relevant, e.g. the candidate says "like I said last time…".
- [ ] Calls and their token cost are logged. Expect a few calls per interview at most.

---

## F6.6 — Memory viewer (`/memory`)

**Acceptance criteria:**
- [ ] Shows the profile (editable text) and memory items grouped by kind, with filters for type and status.
- [ ] Each item can be **pinned**, edited, marked resolved, or deleted.
- [ ] **Forget everything** wipes all memory but keeps interviews and reports, after a strong confirmation.
- [ ] Friendly copy explains what the interviewer remembers and why.

---

## F6.7 — Memory quality check

**Acceptance criteria:**
- [ ] A scripted check with 3 fake past HLD interviews proves that:
  - the brief stays ≤ 600 tokens,
  - it includes the recurring weakness,
  - it lists past questions,
  - a resolved weakness is absent.
- [ ] In a manual run, a second interview of the same type does not repeat a past question.

---

## Definition of done (Phase 6)

- Across several interviews, the interviewer visibly uses memory (no repeated questions, probes weak areas), while per-turn token usage stays the same as in Phase 2 (the brief is cached).
- The user can see and edit everything that is remembered.

---

## Progress

| ID | Functionality | Status | Notes |
|---|---|---|---|
| F6.1 | Memory data model | ⬜ | |
| F6.2 | Digest & memory writer | ⬜ | |
| F6.3 | Consolidation (keep vs forget) | ⬜ | |
| F6.4 | Pre-interview brief | ⬜ | |
| F6.5 | `recall_memory` tool | ⬜ | |
| F6.6 | Memory viewer | ⬜ | |
| F6.7 | Memory quality check | ⬜ | |

**Implemented: 0 / 7** · **Next up:** F6.1
