# Interview Prep

Mock interviews you practise **out loud**, running on your own computer. Claude is the interviewer: it asks, listens, follows up and draws on a board. You answer by voice (or by typing) while you sketch on a whiteboard or write code. Afterwards you get an honest scorecard, can talk it through with the interviewer, and it remembers your weak spots for next time.

![Example report from the scripted test interview with an overall score and ratings per skill](docs/screenshot.png)

- **Interview types:** resume-based, technology-specific, DSA / coding, LLD / machine coding, HLD / system design, database, behavioural, mixed.
- **Voice:** push-to-talk (⌥ Space by default), with live captions. The interviewer speaks with a natural voice and you can interrupt it.
- **Workspace:** a whiteboard for design rounds, and a code editor with files for coding rounds. Share it with the interviewer when you want it to look.
- **After the interview:** a score per skill with evidence from what you said, ideal answers, a study list, and an optional discussion with the interviewer as a mentor.
- **Learn:** voice lessons on any topic, or on what you missed in an interview. Diagrams and step-by-step walkthroughs move with the explanation, with quick quizzes, interactive demos and practice. Buttons like _I'm lost_ and _Example?_ redirect it any time. You keep notes and flashcards with spaced review.
- **Progress and memory:** score history per interview type; weak areas and past questions carry over to the next interview.

## Requirements

- **macOS or Linux** with **Node.js 24+** and a recent **Chrome** (or Safari).
- **[Claude Code](https://docs.claude.com/en/docs/claude-code) installed and logged in** with your own Claude account. Interviews use your account's model access and usage limits.
- **For voice**, use your own [Deepgram API key](https://console.deepgram.com), microphone and speakers or headphones. You can skip the voice checks and type your answers if you leave the key blank.

## Setup

```sh
git clone https://github.com/Nandpatel1/interview-prep.git
cd interview-prep
npm ci
cp .env.example .env          # then paste your key after DEEPGRAM_API_KEY=
claude                        # only if Claude Code isn't logged in yet: log in, then exit
npm run dev                   # open http://localhost:5173
```

The server creates the database on first launch. A fresh clone starts with the welcome screen, default settings and no interviews, reports or memory. The welcome screen checks your Claude login, Deepgram key, mic and speakers.

## Using it

1. **Start new interview:** pick a type, level and length, then test your mic and sound.
2. **In the room:** press **⌥ Space** to talk and again to send (or switch to hold-to-talk in Settings). Press **?** for all shortcuts. _Type instead_ works any time.
3. **End** when you're done, or let the interviewer close at time. The report is ready about a minute later.
4. **Learn:** type a topic (or pick a suggestion from your interviews), or press _Teach me_ on a study topic in a report. End a lesson whenever you like; your notes and flashcards appear a few seconds later, and you can continue it later.

Settings has the voice (with previews and speed), the push-to-talk key, your mic, default length and level, the interviewer model (Opus or Sonnet) and effort, and your data.

## Troubleshooting

| Problem                                                 | Fix                                                                                                                                                            |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **"Claude Code isn't logged in"**                       | Run `claude` in a terminal, log in, exit, then press _Check again_ (or reload).                                                                                |
| **"You've hit your Claude usage limit"**                | The interview pauses with the clock stopped. Resume when your plan's limit resets; your last answer is sent again.                                             |
| **"No Deepgram key" / "Deepgram rejected the API key"** | Put the key in `.env` as `DEEPGRAM_API_KEY=…` (no quotes or spaces), then restart `npm run dev`.                                                               |
| **Microphone blocked**                                  | Click the icon at the left of the address bar and allow the microphone. On macOS also allow your browser in System Settings → Privacy & Security → Microphone. |
| **The mic test hears nothing**                          | Pick another mic in the test (or in Settings), and check it isn't muted.                                                                                       |
| **No sound from the interviewer**                       | Turn the volume up and check the output device; play the sound check again. If Deepgram is down the interviewer's replies still appear as text.                |
| **⌥ Space types a character or does nothing**           | Another app may own that shortcut. Pick a different one in Settings → Push-to-talk.                                                                            |
| **"Server offline"**                                    | The server isn't running. Start `npm run dev` again and watch its output for errors.                                                                           |
| **Port already in use**                                 | Run `PORT=4318 npm run dev` to change the API port for both the server and the web proxy, or stop the other app using 5173. |

## Your data

**Use a separate clone per person.** The app has one profile per data directory. Anyone using the same running server shares that profile. Keep the server local. On shared computers, use separate OS accounts for separate credentials and browser storage.

- `data/app.db` holds interviews, lessons, transcripts, reports, notes and flashcards, résumés, memory, settings and usage.
- `data/workspaces/` holds your whiteboard and code files, one folder per interview.
- The browser saves layout preferences locally. Claude Code manages its own login and session files outside the checkout.

Git ignores `.env`, `data/` and the default `interview-prep-YYYY-MM-DD.json` exports. Keep exports and personal documents outside the checkout, especially if you rename them. For custom storage, set `DATA_DIR` to a dedicated directory outside the repo. Reusing a populated directory loads its existing history.

Settings → _Your data_ shows storage use and lets you export or delete interview data. The export includes résumé text, transcripts and workspace files. Deleting all interviews and memory keeps settings and usage totals. You can also delete a single interview from History.

## Privacy: what leaves your computer

- **Claude (Anthropic)** processes interview and lesson messages, workspace content the interviewer reads, résumé text you submit and relevant past interview context. It also generates reports, memory summaries, lesson notes and interactive demos.
- **Deepgram** processes microphone audio during mic tests and recording, technical terms for transcription, and text for speech synthesis. The server also checks your key and requests your balance when permitted. The key stays on the server.

## Development

```sh
npm run check        # typecheck, lint, unit tests
npm run test:e2e     # end-to-end test in Chrome with fake Claude and fake voice (no usage)
npm run test:e2e:real    # the same room check against real Claude (uses a little of your plan)
npm run soak -w @ip/server   # 15-minute soak test (SOAK_MINUTES=2 quick, 45 for a long one)
```

The plan, architecture and decision log are in [`plan/`](plan/README.md).
