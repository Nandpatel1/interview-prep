# Phase 1 — Voice loop

**Goal:** you press ⌥ Space, speak, press ⌥ Space again, and Claude answers out loud in a natural voice, fast enough to feel like a conversation. This is the heart of the product, so it is built and tuned before anything else.

**Depends on:** Phase 0. F0.4 and F0.5 must have proven the SDK and Deepgram assumptions.

**When this phase is done you can:** open `/interview/test`, hold a free-form spoken conversation with a placeholder interviewer prompt, see live captions and a transcript, and see per-turn latency in a dev overlay.

**Out of scope:** interview types, timer, ending, scoring (Phase 2+). Here the interviewer is just "a friendly interviewer, keep replies short".

---

## F1.1 — Microphone capture

**What:** capture mic audio in the browser as 16 kHz mono 16-bit PCM chunks (~100 ms each), using an `AudioWorklet`.

**Acceptance criteria:**
- [ ] It asks for mic permission with a clear explanation. A denied permission shows a friendly fix-it message.
- [ ] A mic device selector is available, defaulting to the system default. The choice is remembered in settings.
- [ ] A live input-level meter appears while recording.
- [ ] It works in Chrome and Safari on macOS.

---

## F1.2 — Push-to-talk toggle

**What:** a keyboard shortcut and an on-screen button that toggle recording.

**Acceptance criteria:**
- [ ] The default shortcut is **⌥ Space** (rebindable in Phase 7, but stored in settings now). The first press starts recording; the second press stops it and sends.
- [ ] **Esc** while recording cancels: nothing is sent.
- [ ] It works even when focus is inside the code editor or whiteboard. The listener runs in the capture phase and calls `preventDefault`, so no character is typed.
- [ ] A big mic button in the interview room does the same thing on click.
- [ ] Clear states: `idle` → `recording` (red pulse + timer) → `transcribing` → `interviewer thinking` → `interviewer speaking`.
- [ ] A hint near the mic always shows the shortcut, e.g. **⌥ Space** to talk.
- [ ] Starting to record while the interviewer is speaking stops its audio immediately (barge-in), and the server cancels any remaining TTS for that reply.

---

## F1.3 — Streaming speech-to-text

**What:** while recording, the server proxies audio frames to Deepgram Nova-3 streaming. On stop it sends `Finalize` and returns the final transcript. All STT code sits behind an `SttProvider` interface (`start()`, `pushAudio()`, `finalize()` → partial/final events), so a local engine (e.g. Parakeet via MLX) can be swapped in later without touching the rest.

**Acceptance criteria:**
- [ ] Partial captions appear live under the mic while you speak.
- [ ] The final transcript is available ≤ 500 ms after you stop (measure it).
- [ ] Keyterms come from the session (e.g. the chosen technology and terms the interviewer used recently), so tech words are transcribed correctly.
- [ ] Empty or near-silent recordings are ignored with a gentle "didn't catch that" toast, and nothing is sent to Claude.
- [ ] STT seconds are recorded in `usage`.

---

## F1.4 — Claude interviewer session service

**What:** a server class `InterviewSession` that owns one long-lived Agent SDK `query()` in streaming-input mode, configured exactly as proven in F0.4.

**Acceptance criteria:**
- [ ] A candidate turn is pushed into the session's input generator. Text deltas come out as `interviewer.delta` events.
- [ ] Per-turn token usage is saved to `turns.usage_json` and the `usage` table.
- [ ] The SDK session id is saved to `interviews.sdk_session_id`. After a server restart the session is resumed with `resume`.
- [ ] Only one reply is in flight at a time. A new candidate turn during a reply interrupts it cleanly (barge-in).
- [ ] Subscription errors (not logged in, usage limit reached) become clear UI messages.

---

## F1.5 — Sentence chunker + streaming TTS

**What:** turn the streamed text into speakable chunks and stream them through Deepgram Aura-2.

**Acceptance criteria:**
- [ ] A chunk is cut at a sentence end (`.?!` followed by a space or the end of the stream). Very short fragments are merged with the next sentence.
- [ ] Text inside code fences, inline code or markdown syntax is **never spoken**. Markdown is stripped. A line like "see the board" stays spoken.
- [ ] The first chunk is sent to Aura-2 as soon as it is complete, without waiting for the full reply.
- [ ] Audio is streamed to the browser as binary frames with sequence numbers.
- [ ] TTS characters are recorded in `usage`.

---

## F1.6 — Audio playback

**What:** gapless playback of streamed TTS audio in the browser.

**Acceptance criteria:**
- [ ] It plays chunks in sequence with no clicks or gaps (Web Audio API, scheduled buffers).
- [ ] An **interviewer orb** visual reacts to the output audio level while speaking.
- [ ] A "Stop speaking" control (and starting push-to-talk) stops playback instantly.
- [ ] Autoplay restrictions are handled: the first user gesture unlocks the audio context.

---

## F1.7 — Live transcript panel

**What:** a calm, readable transcript of the conversation.

**Acceptance criteria:**
- [ ] Interviewer text streams in word by word, roughly in sync with speech.
- [ ] Candidate turns show the final transcript, so the candidate can see what the interviewer "heard".
- [ ] The panel auto-scrolls, but stops auto-scrolling if the user scrolls up.
- [ ] It is collapsible, so the room can be just the orb and captions.

---

## F1.8 — Latency instrumentation

**What:** measure where time goes in each turn.

**Acceptance criteria:**
- [ ] For each turn it records: stop → final transcript, transcript → first Claude delta, first delta → first sentence ready, sentence → first audio byte, first audio byte → playback start.
- [ ] A dev overlay (toggle with ⌘⇧L) shows these numbers live.
- [ ] Measured values go into `architecture.md` §11. The total target is ≤ 2.5 s. If it is missed, the biggest contributor is tuned before the phase closes.

---

## F1.9 — Text fallback & error handling

**Acceptance criteria:**
- [ ] A small "Type instead" input lets the candidate send a typed answer through the same path.
- [ ] A Deepgram outage or WebSocket drop shows a toast and auto-reconnects. The interview isn't lost.
- [ ] If TTS fails, the interviewer's text still appears, so the conversation continues silently.

---

## Definition of done (Phase 1)

- A 10-minute free-form spoken conversation works end to end without glitches.
- Median "stop talking → interviewer starts speaking" is ≤ 2.5 s, measured and recorded.
- Code in replies is never read aloud.

---

## Progress

| ID | Functionality | Status | Notes |
|---|---|---|---|
| F1.1 | Microphone capture | ⬜ | |
| F1.2 | Push-to-talk toggle | ⬜ | |
| F1.3 | Streaming speech-to-text | ⬜ | |
| F1.4 | Claude interviewer session service | ⬜ | |
| F1.5 | Sentence chunker + streaming TTS | ⬜ | |
| F1.6 | Audio playback | ⬜ | |
| F1.7 | Live transcript panel | ⬜ | |
| F1.8 | Latency instrumentation | ⬜ | |
| F1.9 | Text fallback & error handling | ⬜ | |

**Implemented: 0 / 9** · **Next up:** F1.1
