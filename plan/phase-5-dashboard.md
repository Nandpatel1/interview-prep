# Phase 5 — Dashboard & history

**Goal:** the home screen shows **progress per interview type** at a glance, so the candidate can see whether they are improving. It also makes token and voice usage visible.

**Depends on:** Phase 4 (evaluations exist).

**When this phase is done you can:** open the app and see a card for each interview type you've done, with latest score, best score and a trend line. You can browse past interviews, see your recurring weak areas, and see how many tokens and how much Deepgram credit each interview used.

---

## F5.1 — Dashboard overview (`/`)

**Acceptance criteria:**
- [ ] **Hero:** a greeting, a big **Start new interview** button, and one-line stats (interviews done, this week, average score).
- [ ] **Type cards** in a grid, one per type practised:
  - latest score,
  - best score,
  - number of interviews,
  - a tiny sparkline of the last 10 scores,
  - a trend arrow (up/down vs the previous 3).
- [ ] Clicking a card opens that type's detail view (F5.2).
- [ ] Types never practised appear as subtle "Try it" cards.
- [ ] The first-run empty state explains the app in 3 short lines and offers **Start your first interview**.

---

## F5.2 — Progress per type

**Acceptance criteria:**
- [ ] A line chart of overall score over time for the selected type, with points linking to reports.
- [ ] Dimension averages for that type (e.g. HLD: requirements 3.8, scalability 2.9, …) as horizontal bars, comparing the last 5 interviews with all time.
- [ ] Charts use the design tokens and stay readable in dark mode. Follow the `dataviz` skill when building them.

---

## F5.3 — History (`/history`)

**Acceptance criteria:**
- [ ] A list of all interviews: date, type, level, duration, score, end reason.
- [ ] Filters by type and level. Sorted newest first.
- [ ] Clicking a row opens `/report/:id`.
- [ ] An unfinished interview shows **Resume**. An unevaluated one shows **Evaluate**.

---

## F5.4 — Weak areas panel

**Acceptance criteria:**
- [ ] On the dashboard: the top 5 recurring improvement themes across recent evaluations, each with how often it appeared and when it was last seen.
- [ ] Each theme has **Practice this**, which pre-fills `/new` with a suitable type and a focus note.
- [ ] Phase 6 later replaces the data source with memory items. Build the panel against an interface so the switch is trivial.

---

## F5.5 — Data management

**Acceptance criteria:**
- [ ] Delete an interview, with confirmation. This removes its turns, evaluation, digest, FTS rows and workspace folder.
- [ ] **Export all data** as a single JSON file. **Import** is out of scope.
- [ ] Data folder location and size are shown in Settings.

---

## F5.6 — Usage panel

**Acceptance criteria:**
- [ ] Per interview: Claude tokens (input / cached / output, split interview vs evaluation vs background), STT minutes, TTS characters, and estimated Deepgram cost.
- [ ] Totals for this week and all time, plus the remaining Deepgram credit (estimated from usage, starting at $200, editable).
- [ ] A small "cache efficiency" number (cache_read ÷ total input) to confirm the token strategy works.

---

## Definition of done (Phase 5)

- With 5+ interviews across 2+ types, the dashboard clearly shows progress per type and the weak areas.
- The usage numbers match the logged turn usage.

---

## Progress

| ID | Functionality | Status | Notes |
|---|---|---|---|
| F5.1 | Dashboard overview | ⬜ | |
| F5.2 | Progress per type | ⬜ | |
| F5.3 | History | ⬜ | |
| F5.4 | Weak areas panel | ⬜ | |
| F5.5 | Data management | ⬜ | |
| F5.6 | Usage panel | ⬜ | |

**Implemented: 0 / 6** · **Next up:** F5.1
