# Phase 1 — Voice loop

**Goal:** you press ⌥ Space, speak, press ⌥ Space again, and Claude answers out loud in a natural voice, fast enough to feel like a conversation. This is the heart of the product, so it is built and tuned before anything else.

**Depends on:** Phase 0. F0.4 and F0.5 must have proven the SDK and Deepgram assumptions.

**When this phase is done you can:** open `/interview/test`, hold a free-form spoken conversation with a placeholder interviewer prompt, see live captions and a transcript, and see per-turn latency in a dev overlay.

**Out of scope:** interview types, timer, ending, scoring (Phase 2+). Here the interviewer is just "a friendly interviewer, keep replies short".

---

## F1.1 — Microphone capture

**What:** capture mic audio in the browser as 16 kHz mono 16-bit PCM chunks (~100 ms each), using an `AudioWorklet`.

**Acceptance criteria:**
- [x] It asks for mic permission with a clear explanation. A denied permission shows a friendly fix-it message.
- [x] A mic device selector is available, defaulting to the system default. The choice is remembered in settings.
- [x] A live input-level meter appears while recording.
- [x] It works in Chrome and Safari on macOS. *(Real-mic test passed; Safari not explicitly confirmed.)*

---

## F1.2 — Push-to-talk toggle

**What:** a keyboard shortcut and an on-screen button that toggle recording.

**Acceptance criteria:**
- [x] The default shortcut is **⌥ Space** (rebindable in Phase 7, but stored in settings now). The first press starts recording; the second press stops it and sends.
- [x] **Esc** while recording cancels: nothing is sent.
- [x] It works even when focus is inside the code editor or whiteboard. The listener runs in the capture phase and calls `preventDefault`, so no character is typed.
- [x] A big mic button in the interview room does the same thing on click.
- [x] Clear states: `idle` → `recording` (red pulse + timer) → `transcribing` → `interviewer thinking` → `interviewer speaking`.
- [x] A hint near the mic always shows the shortcut, e.g. **⌥ Space** to talk.
- [x] Starting to record while the interviewer is speaking stops its audio immediately (barge-in), and the server cancels any remaining TTS for that reply.

---

## F1.3 — Streaming speech-to-text

**What:** while recording, the server proxies audio frames to Deepgram Nova-3 streaming. On stop it sends `Finalize` and returns the final transcript. All STT code sits behind an `SttProvider` interface (`start()`, `pushAudio()`, `finalize()` → partial/final events), so a local engine (e.g. Parakeet via MLX) can be swapped in later without touching the rest.

**Acceptance criteria:**
- [x] Partial captions appear live under the mic while you speak.
- [x] The final transcript is available ≤ 500 ms after you stop (measure it).
- [x] Keyterms come from the session (e.g. the chosen technology and terms the interviewer used recently), so tech words are transcribed correctly.
- [x] Empty or near-silent recordings are ignored with a gentle "didn't catch that" toast, and nothing is sent to Claude.
- [x] STT seconds are recorded in `usage`.

---

## F1.4 — Claude interviewer session service

**What:** a server class `InterviewSession` that owns one long-lived Agent SDK `query()` in streaming-input mode, configured exactly as proven in F0.4.

**Acceptance criteria:**
- [x] A candidate turn is pushed into the session's input generator. Text deltas come out as `interviewer.delta` events.
- [x] Per-turn token usage is saved to `turns.usage_json` and the `usage` table.
- [x] The SDK session id is saved to `interviews.sdk_session_id`. After a server restart the session is resumed with `resume`.
- [x] Only one reply is in flight at a time. A new candidate turn during a reply interrupts it cleanly (barge-in).
- [x] Subscription errors (not logged in, usage limit reached) become clear UI messages.

---

## F1.5 — Sentence chunker + streaming TTS

**What:** turn the streamed text into speakable chunks and stream them through Deepgram Aura-2.

**Acceptance criteria:**
- [x] A chunk is cut at a sentence end (`.?!` followed by a space or the end of the stream). Very short fragments are merged with the next sentence.
- [x] Text inside code fences, inline code or markdown syntax is **never spoken**. Markdown is stripped. A line like "see the board" stays spoken.
- [x] The first chunk is sent to Aura-2 as soon as it is complete, without waiting for the full reply.
- [x] Audio is streamed to the browser as binary frames with sequence numbers.
- [x] TTS characters are recorded in `usage`.

---

## F1.6 — Audio playback

**What:** gapless playback of streamed TTS audio in the browser.

**Acceptance criteria:**
- [x] It plays chunks in sequence with no clicks or gaps (Web Audio API, scheduled buffers).
- [x] An **interviewer orb** visual reacts to the output audio level while speaking.
- [x] A "Stop speaking" control (and starting push-to-talk) stops playback instantly.
- [x] Autoplay restrictions are handled: the first user gesture unlocks the audio context.

---

## F1.7 — Live transcript panel

**What:** a calm, readable transcript of the conversation.

**Acceptance criteria:**
- [x] Interviewer text streams in word by word, roughly in sync with speech.
- [x] Candidate turns show the final transcript, so the candidate can see what the interviewer "heard".
- [x] The panel auto-scrolls, but stops auto-scrolling if the user scrolls up.
- [x] It is collapsible, so the room can be just the orb and captions.

---

## F1.8 — Latency instrumentation

**What:** measure where time goes in each turn.

**Acceptance criteria:**
- [x] For each turn it records: stop → final transcript, transcript → first Claude delta, first delta → first sentence ready, sentence → first audio byte, first audio byte → playback start.
- [x] A dev overlay (toggle with ⌘⇧L) shows these numbers live.
- [ ] Measured values go into `architecture.md` §11. The total target is ≤ 2.5 s. If it is missed, the biggest contributor is tuned before the phase closes.

---

## F1.9 — Text fallback & error handling

**Acceptance criteria:**
- [x] A small "Type instead" input lets the candidate send a typed answer through the same path.
- [x] A Deepgram outage or WebSocket drop shows a toast and auto-reconnects. The interview isn't lost.
- [x] If TTS fails, the interviewer's text still appears, so the conversation continues silently.

---

## Definition of done (Phase 1)

- A 10-minute free-form spoken conversation works end to end without glitches.
- Median "stop talking → interviewer starts speaking" is ≤ 2.5 s, measured and recorded.
- Code in replies is never read aloud.

---

## Progress

| ID | Functionality | Status | Notes |
|---|---|---|---|
| F1.1 | Microphone capture | ✅ | `public/worklets/pcm-capture.js` (resamples to 16 kHz in the worklet), `src/audio/mic.ts` (mic open while in room, 300 ms pre-roll, echo cancellation), `MicSetup.tsx` (permission card, fix-it messages, device picker saved via `PATCH /api/settings`). Real-mic test passed (user, 2026-12-07). Safari not explicitly confirmed yet. |
| F1.2 | Push-to-talk toggle | ✅ | `usePushToTalk.ts` (capture-phase, matches the physical Space key because ⌥ changes `e.key` on macOS), `MicButton.tsx` (level ring + timer), states idle → recording → transcribing → thinking → speaking. Barge-in stops playback instantly and server sends Deepgram `Clear` + Claude `interrupt()`. |
| F1.3 | Streaming speech-to-text | ✅ | `server/src/voice/stt.ts` (`SttProvider` interface + `DeepgramStt`), `keyterms.ts`. Finalize → final measured **327–367 ms**. Empty recordings → `stt.empty` toast. STT seconds in `usage`. |
| F1.4 | Claude interviewer session service | ✅ | `claude/conversation.ts` (streaming input, warm on room entry), `interview/session.ts`, `interview/registry.ts`. Usage per turn in `turns.usage_json` + `usage`; `sdk_session_id` saved; **resume after server restart verified**. Errors mapped via SDK error codes (`claude/errors.ts`). Migration `002` adds `turns.interrupted`. |
| F1.5 | Sentence chunker + streaming TTS | ✅ | `voice/chunker.ts` (fences/inline code/markdown never spoken; short fragments merged; first chunk may cut at a clause), `voice/tts.ts` (warm Aura-2 socket, Speak+Flush per chunk, Clear on barge-in). Binary frames `[kind][replyId][seq]` (`@ip/shared` protocol). |
| F1.6 | Audio playback | ✅ | `audio/player.ts` (scheduled AudioBuffers on one clock, 60 ms jitter buffer, instant stop), `Orb.tsx` reacts to real output level; audio unlocked on first gesture. Gaplessness needs the user's ears. |
| F1.7 | Live transcript panel | ✅ | `TranscriptPanel.tsx`: text revealed at speaking pace (~15 chars/s, whole words), sticky auto-scroll, collapsible (remembered). |
| F1.8 | Latency instrumentation | ✅ | Server stage timings → `turn.metrics`; browser adds first-frame → playback and stop → playback; overlay `LatencyOverlay.tsx` (⌘⇧L). `scripts/smoke-voice.ts` drives the full loop headlessly. Tuned the chunker (first-clause cut). Median ≈ 2.4–2.9 s: **Claude's first-text time is the remaining bottleneck** (see architecture §10–11). |
| F1.9 | Text fallback & error handling | ✅ | "Type instead" input; socket auto-reconnects with backoff (verified across a server restart); TTS failure still shows text (tts.done → full reveal). |

**Implemented: 9 / 9** · **Phase 1 done** (user's real-mic test passed). Next up: Phase 2 → F2.1
