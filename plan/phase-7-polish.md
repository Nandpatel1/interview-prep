# Phase 7 — Polish & hardening

**Goal:** make it feel finished:
- smooth, beautiful and intuitive,
- configurable where it matters,
- resilient to real-world failures,
- easy for someone else to clone and run.

**Depends on:** Phases 0–6.

**When this phase is done you can:** hand the repo to a friend. They follow the README, add their Deepgram key, log in to `claude`, and have a polished experience on their own machine.

---

## F7.1 — Visual & motion polish

**Acceptance criteria:**
- [ ] A full design pass on every screen: spacing, alignment, typography hierarchy, empty states, loading skeletons.
- [ ] Motion with Framer Motion, kept short and purposeful (150–250 ms):
  - page transitions,
  - workspace slide-in,
  - board item arrival,
  - score ring fill.
- [ ] The interviewer orb reacts to the real audio level, with distinct idle, listening, thinking and speaking states.
- [ ] `prefers-reduced-motion` is respected.
- [ ] A screenshot review at 1280×800, 1440×900 and 1920×1080 finds no clutter or overflow.

---

## F7.2 — Settings page (`/settings`)

**Acceptance criteria:**
- [ ] **Voice:** a list of Aura-2 voices with a ▶ preview for each. Speaking speed if Aura-2 supports it.
- [ ] **Push-to-talk:** rebind the key (press the new combination, with conflict warnings), and choose toggle or hold-to-talk.
- [ ] **Microphone:** device picker and level test.
- [ ] **Interview defaults:** duration, level.
- [ ] **Interviewer model:** Opus 5.5 (default) or Sonnet 5.5, and effort low / medium (default) / high. A note explains the trade-off between speed, quality and usage.
- [ ] **Data:** location, size, export, delete-all.
- [ ] **Deepgram:** key status (valid / invalid, checked through the server) and the credit estimate.

---

## F7.3 — Pre-interview device check

**Acceptance criteria:**
- [ ] The ready step (F2.1, step 3) gets a polished mic test: speak, see the level, and see a live caption to confirm STT works.
- [ ] A speaker test plays a short voice line.
- [ ] Problems are diagnosed in plain words: no mic permission, wrong device, Deepgram key invalid, `claude` not logged in.

---

## F7.4 — Resilience

**Acceptance criteria:**
- [ ] The WebSocket auto-reconnects with backoff, and the interview continues where it was.
- [ ] Server restart mid-interview: the session resumes (F2.8). This is verified with a manual test.
- [ ] Subscription usage limit reached: a clear message, the interview is paused (not lost), and it can be resumed later.
- [ ] Deepgram failure: it falls back to text input and text replies with a banner, and retries in the background.
- [ ] No unhandled promise rejections or crashes during a 45-minute soak test.

---

## F7.5 — Keyboard & accessibility

**Acceptance criteria:**
- [ ] `?` opens a shortcuts overlay: push-to-talk, cancel, share workspace, end interview, toggle transcript, latency overlay.
- [ ] Visible focus states, ARIA labels on icon buttons, and readable contrast.
- [ ] All primary flows work by keyboard alone.

---

## F7.6 — README & onboarding

**Acceptance criteria:**
- [ ] A root `README.md` covering:
  - what it is (with a screenshot or GIF),
  - requirements (Node 24+, Claude Code installed and logged in, a Deepgram key with the free $200 credit),
  - setup in ≤ 5 commands,
  - troubleshooting,
  - where data lives,
  - privacy notes: what goes to Claude and Deepgram, and what stays local.
- [ ] A first-run welcome flow in the app checks the prerequisites and links to fixes.

---

## F7.7 — End-to-end test

**Acceptance criteria:**
- [ ] A Playwright test runs a short interview in **text-input mode** with a mocked Deepgram:
  - setup,
  - 3 turns,
  - end by button,
  - evaluation,
  - report rendered,
  - dashboard updated.
- [ ] A Claude-dependent step can run against the real SDK behind an env flag, skipped by default to save usage.

---

## Definition of done (Phase 7)

- A fresh clone works by following the README.
- The UI passes a full visual review.
- The soak test passes.
- The E2E test is green.

---

## Progress

| ID | Functionality | Status | Notes |
|---|---|---|---|
| F7.1 | Visual & motion polish | ⬜ | |
| F7.2 | Settings page | ⬜ | |
| F7.3 | Pre-interview device check | ⬜ | |
| F7.4 | Resilience | ⬜ | |
| F7.5 | Keyboard & accessibility | ⬜ | |
| F7.6 | README & onboarding | ⬜ | |
| F7.7 | End-to-end test | ⬜ | |

**Implemented: 0 / 7** · **Next up:** F7.1
