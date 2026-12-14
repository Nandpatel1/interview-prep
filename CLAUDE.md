# Interview Prep

A local voice mock-interview app: Claude (via the Agent SDK on the user's subscription) is the interviewer; Deepgram Aura-2 / Nova-3 handle voice.

**Before doing anything, read `plan/README.md`.** It explains the product, the decisions already made, and how the phased plan works. Then read `plan/architecture.md`.

- Work phase by phase. Find the first phase whose **Progress** table (bottom of each `plan/phase-*.md`) is not all ✅. Continue from its first ⬜ row.
- When you finish a functionality:
  1. update its row (status + short note),
  2. update the "Implemented: X / N" line,
  3. update the phase status in `plan/README.md`.
- Record changed decisions in `plan/architecture.md` → Decision log.
- Token efficiency is a core requirement. Don't add anything to the interviewer's per-turn context without checking `plan/architecture.md` §4.
- Run builds and other heavy jobs under `headroom` when installed.
- Keep personal data out of Git. Use temporary data directories and scripted providers for tests.
