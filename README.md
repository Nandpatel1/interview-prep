# Interview Prep

Mock interviews you practise **out loud**, running on your own computer. Claude is the interviewer: it asks, listens, follows up and draws on a board. You answer by voice (or by typing) while you sketch on a whiteboard or write code. Afterwards you get an honest scorecard, can talk it through with the interviewer, and it remembers your weak spots for next time.

![A report: overall score ring, hire signal and summary, then a 1–5 score per skill](docs/screenshot.png)

- **Interview types:** resume-based, technology-specific, DSA / coding, LLD / machine coding, HLD / system design, database, behavioural, mixed.
- **Voice:** push-to-talk (⌥ Space by default), with live captions. The interviewer speaks with a natural voice and you can interrupt it.
- **Workspace:** a whiteboard for design rounds, and a code editor with files for coding rounds. Share it with the interviewer when you want it to look.
- **After the interview:** a score per skill with evidence from what you said, ideal answers, a study list, and an optional discussion with the interviewer as a mentor.
- **Progress and memory:** score history per interview type; weak areas and past questions carry over to the next interview.

## Requirements

- **macOS or Linux** with **Node.js 24+** and a recent **Chrome** (or Safari).
- **[Claude Code](https://docs.claude.com/en/docs/claude-code) installed and logged in** with a Claude Pro or Max plan. The interviewer runs on that subscription; there's no API key and no per-token bill.
- **A Deepgram API key** for the voice. New accounts get **$200 of free credit**, roughly 300 interviews. Create one at [console.deepgram.com](https://console.deepgram.com).
- A microphone and speakers (headphones are best).

## Setup

```sh
git clone <this repo> interview-prep && cd interview-prep
npm install
cp .env.example .env          # then paste your key after DEEPGRAM_API_KEY=
claude                        # only if Claude Code isn't logged in yet: log in, then exit
npm run dev                   # open http://localhost:5173
```

The first time you open it, a welcome screen checks everything (Claude login, Deepgram key, mic, speakers) and says how to fix anything that's off.

## Using it

1. **Start new interview:** pick a type, level and length, then test your mic and sound.
2. **In the room:** press **⌥ Space** to talk and again to send (or switch to hold-to-talk in Settings). Press **?** for all shortcuts. _Type instead_ works any time.
3. **End** when you're done, or let the interviewer close at time. The report is ready about a minute later.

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
| **Port already in use**                                 | Set `PORT=4318` in `.env` (the server), or stop the other app using 5173.                                                                                      |

## Your data

Everything stays on this computer, in `data/` at the repo root (or `DATA_DIR` in `.env`):

- `data/app.db`: one SQLite file with interviews, transcripts, reports, memory, settings and usage.
- `data/workspaces/`: your whiteboard and code files, one folder per interview.

Settings → _Your data_ shows the size, exports everything as one JSON file, and can delete it all. Delete a single interview from History. `data/` and `.env` are git-ignored.

## Privacy: what leaves your computer

- **To Claude (Anthropic), through Claude Code:** the interview transcript, what you share from your workspace, your resume if you use one, and a short summary of past interviews from memory. This uses your own Claude account.
- **To Deepgram:** your voice, only while you're recording (push-to-talk), and the interviewer's lines to be spoken. Deepgram's own data policy applies to it.
- **Stays local:** everything else, including all stored data. The Deepgram key stays on the server and never reaches the browser. The whiteboard's fonts are served locally; there are no analytics or other third-party requests.

## Development

```sh
npm run check        # typecheck, lint, unit tests
npm run test:e2e     # end-to-end test in Chrome with fake Claude and fake voice (no usage)
npm run test:e2e:real    # the same room check against real Claude (uses a little of your plan)
npm run soak -w @ip/server   # 15-minute soak test (SOAK_MINUTES=2 quick, 45 for a long one)
```

The plan, architecture and decision log are in [`plan/`](plan/README.md).
