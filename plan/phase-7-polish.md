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
| F7.1 | Visual & motion polish | ✅ | `motion` 15: page rise-and-fade (`AppShell`), workspace slide-in, board item arrival, score ring fill (200–250 ms); `MotionConfig reducedMotion="user"` + CSS rule. Page-shaped skeletons (`components/shell/Skeleton.tsx`) replace spinners. Orb was already level-reactive (Phase 1). Screenshot review at 1280×800, 1440×900, 1920×1080 on scratch data: fixed duplicate inner titles, extra header gap (Settings/Usage/Memory), empty mic-picker padding, "Normal" mark off 1.0× on the speed slider. Known: before the mic is enabled, the room's left column scrolls at 1280×800. |
| F7.2 | Settings page | ✅ | `routes/Settings.tsx` + `features/settings/`: 8 Aura-2 voices with ▶ previews, speed 0.7–1.5 (`?voice=&speed=` sample, cached per pair); PTT recorder with conflict reasons + toggle/hold; mic picker + live-caption test; default length/level; Opus/Sonnet + effort with trade-off notes; status card (Claude login, key, real balance or estimate); data with export + typed delete-all (keeps settings/usage). Migration 008. |
| F7.3 | Pre-interview device check | ✅ | `MicCheck` streams to `/ws/mic-test` (Nova-3) and shows live captions; plain-word diagnoses: permission blocked, no device, silent mic, sound-but-no-words, missing/rejected key, server gone. `SoundCheck` asks the server why playback failed. `ServicesCheck` (Claude login + key) on the ready step. |
| F7.4 | Resilience | ✅ | Reconnect with backoff and restart-resume verified in the browser (killed the server mid-interview; "Reconnecting…", back without reload, transcript + clock intact, next answer answered). Fixed: room stuck on a spinner if opened while the server was down. Usage limit → auto-pause + re-send on resume (unit test). Deepgram failure → banner, typing box opens, full reply text in the caption; verified with a rejected key, cleared when audio returns. `unhandledRejection` logged. Soak (`npm run soak -w @ip/server`): ran 17 min, cut short at your request (default now 15 min): **2,814 turns, 2,539 replies, 0 problems**, memory flat at 59–80 MB, compaction every ~25 turns. |
| F7.5 | Keyboard & accessibility | ✅ | `?` overlay (`ShortcutsDialog`) + top-bar button; ⌥P pause/resume, ⌥E end (asks), ⌥T transcript, capture phase so the editor can't swallow them. ARIA labels on new icon buttons, `role=alert/status` on problems, visible focus rings, radiogroup for voices; contrast test (Phase 0) still passes. Whole E2E flow runs on keyboard-reachable controls. |
| F7.6 | README & onboarding | ✅ | Root `README.md`: screenshot, requirements, 5 setup commands, usage, troubleshooting table, data location, privacy, dev commands. First-run `Welcome` (live checks for Claude, key, mic, sound; "Skip for now"); existing installs with interviews skip it. Key optional at startup so the welcome can explain it. |
| F7.7 | End-to-end test | ✅ | `e2e/interview.spec.ts` (`npm run test:e2e`, ~25 s): welcome + mic test, setup, 3 typed turns, end by button, scored summary, report, dashboard; no page errors. Fake providers via `FAKE_CLAUDE`/`FAKE_VOICE`. `npm run test:e2e:real` runs a real-Claude room check (passed once, 8 s). |

**Implemented: 7 / 7** · **Next up:** your voice run
