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
| F5.1 | Dashboard overview | ✅ | `GET /api/dashboard` (`stats/progress.ts`, `db/repos/history.ts`); `routes/Dashboard.tsx` + `features/dashboard/*`. Greeting, Start button and a one-line summary; type cards (latest, best, count, sparkline of the last 10, trend = latest vs the mean of the 3 before it, ±3 points); quiet "Try it" cards that open `/new` with the type; a three-line first-run state. "Last 7 days" rather than calendar week (no timezone on the server). Unscored types show "Not scored yet". |
| F5.2 | Progress per type | ✅ | `/progress/:type` (`routes/Progress.tsx`, `GET /api/progress/:type`). Line chart (one series, evenly spaced per interview, crosshair + tooltip, arrow keys / Enter, click opens the report, latest value labelled) and rubric dimensions (bar = last 5, tick = all time, 1–5 with the 3 "meets the bar" line, legend). Every chart has a table view. Series colours checked with the dataviz validator on the dark panel (`--color-series-1/2`). |
| F5.3 | History | ✅ | `/history` (`routes/History.tsx`, `GET /api/history`). Newest first; type and level filters kept in the URL (`?type=hld&level=senior`, linked from the progress page); row (click / Enter) opens the report; **Resume** for unfinished, **Evaluate** (POST `/evaluate`, then the report) for unscored; delete on hover. Playground rooms are left out. |
| F5.4 | Weak areas panel | ✅ | `stats/weakAreas.ts`: `WeakAreaSource` interface (injectable as `AppDeps.weakAreas`; Phase 6 swaps in memory items). Now: rubric dimensions scored ≤ 2 in the last 10 scored interviews, ranked by count then recency, dropped once the latest assessment is ≥ 4. **Practice this** opens `/new` on the details step with the type and a focus note (theme + latest advice, ≤ 300 chars); the details step now shows the chosen type with **Change**. |
| F5.5 | Data management | ✅ | `DELETE /api/interviews/:id` (`stats/data.ts`): turns, board, snapshots, evaluation, digest, FTS rows and the workspace folder; usage rows are kept unlinked. Refused (409) while the room is open or the evaluation is running. Confirm dialog on History rows and the report page. `GET /api/export` = one JSON file (settings, profile, resumes, interviews with turns/board/evaluation/digest/workspace files + whiteboard, memory items, usage; SDK session ids left out). Settings page: data folder (copy), sizes, interview count, Export. |
| F5.6 | Usage panel | ✅ | `GET /api/usage` (`stats/usage.ts`): last 7 days and all time, Claude tokens per purpose (interview / discussion / evaluation / background: input, cache read, cache write, output), STT minutes, TTS characters, Deepgram cost at $0.0090/min STT (incl. keyterms) + $0.030/1k chars TTS. `/usage` page (sidebar) with the credit meter (start $200, editable; `settings.deepgram_credit_usd`, migration 006), cache efficiency overall and for interview turns, and a per-interview table that expands to the purpose split. The dashboard shows credit left + cache efficiency; the report has a Usage section. |

**Implemented: 6 / 6** · **Next up:** your check of the dashboard with real interviews, then Phase 6
