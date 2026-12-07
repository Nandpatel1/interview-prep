# Phase 3 — Workspace (board, editor, file tree, whiteboard)

**Goal:** give both sides a place to show things.
- The **interviewer board** is where Claude shows code, diagrams and tables.
- The **candidate workspace** has:
  - a code editor,
  - a real **file/folder tree** for LLD and machine coding,
  - a whiteboard for HLD.

The interviewer sees the candidate's work **only when it needs to, and only what changed**, which keeps tokens low.

**Depends on:** Phase 2.

**When this phase is done you can:** in an LLD interview, the interviewer seeds a starter structure. You create `parking/ParkingLot.java`, `parking/Spot.java` and so on, press **Share** (⌘↵), and the interviewer discusses your actual code. In HLD you draw boxes and arrows, and it reasons about your diagram.

---

## F3.1 — Workspace layout

**Acceptance criteria:**
- [ ] The interview room becomes a resizable two-pane layout:
  - **left:** conversation (orb, captions, transcript),
  - **right:** workspace with tabs **Board** and **Your workspace**.
- [ ] Pane sizes are remembered. The workspace can be collapsed to a thin rail for voice-only rounds.
- [ ] The default tab and tools depend on the interview type:

  | Type | Default view |
  |---|---|
  | LLD | File tree + editor |
  | DSA | Single-file editor |
  | HLD | Whiteboard |
  | Behavioral | Workspace collapsed |
  | Database | Editor in SQL mode |

- [ ] When the interviewer posts to the board, the Board tab shows an unobtrusive badge and a soft highlight. It **does not** steal focus while the candidate is typing.

---

## F3.2 — Interviewer board (`show_on_board`)

**Acceptance criteria:**
- [ ] The tool accepts `kind` (`code` | `text` | `mermaid` | `table`), `title`, `content`, and an optional `language`.
- [ ] Rendering:
  - code with syntax highlighting (Shiki, dark theme matching the app),
  - Mermaid diagrams (dark theme),
  - markdown tables and short text.
- [ ] The board keeps a scrollable history: newest on top, earlier items collapsible.
- [ ] Each item has a **Copy** button. Code items also have **Open in my editor**, which copies the snippet into the workspace as a new file.
- [ ] Items are saved in `board_items` and survive a refresh.

---

## F3.3 — Code editor

**Acceptance criteria:**
- [ ] Monaco editor (`@monaco-editor/react`) with a custom dark theme matching the design tokens.
- [ ] A language selector; the language is auto-detected from the file extension.
- [ ] Comfortable defaults: JetBrains Mono, 14 px, minimap off, bracket colouring.
- [ ] ⌥ Space push-to-talk still works inside the editor (F1.2) and never inserts a character.
- [ ] Autosave (debounced ~500 ms) to `data/workspaces/<interviewId>/`.

---

## F3.4 — File-tree workspace (LLD / machine coding)

**Acceptance criteria:**
- [ ] A tree view with: new file, new folder, rename, delete (with confirmation), drag-to-move.
- [ ] Editor tabs for open files, with an unsaved dot until autosave completes.
- [ ] Files are real files on disk under `data/workspaces/<interviewId>/`. Path traversal outside that folder is impossible (validated on the server).
- [ ] Limits: 200 files and 200 KB per file, with friendly messages when exceeded.
- [ ] After the interview the workspace is read-only and viewable from the report.

---

## F3.5 — Sharing work with the interviewer (token-efficient)

**What:** the interviewer reads the candidate's work through `read_workspace`. It never gets code automatically.

**Acceptance criteria:**
- [ ] `read_workspace(paths?)` returns:
  1. the file tree (paths only),
  2. the **full content** of files the interviewer has never seen,
  3. a **unified diff** for files changed since the last read,
  4. "unchanged" for the rest.

  It updates `workspace_snapshots`.
- [ ] Output is capped (default ~6k tokens). Anything beyond is listed by path, so the interviewer can ask for specific files.
- [ ] A **Share with interviewer** button (⌘↵):
  - sends the candidate's next turn with a `(candidate shared their workspace)` note,
  - the interviewer then calls `read_workspace`.

  Saying "have a look at my code" works the same way, through the persona.
- [ ] The token cost of each read is logged, so the diff approach can be verified.

---

## F3.6 — `seed_workspace` (starter code from the interviewer)

**Acceptance criteria:**
- [ ] The interviewer can create starter files: problem statement, interface skeletons, a test harness.
- [ ] Seeded files appear in the tree with a subtle "from interviewer" marker. The UI announces "The interviewer added 3 files".
- [ ] Seeded content counts as "seen" in `workspace_snapshots`, so it isn't sent back to Claude.

---

## F3.7 — HLD whiteboard

**Acceptance criteria:**
- [ ] An Excalidraw canvas in dark theme, autosaved to the workspace folder (`whiteboard.excalidraw`).
- [ ] When shared, the server converts the scene into a **compact text graph** rather than raw JSON or an image:
  - nodes: their labels, plus the text near or inside each shape,
  - edges: their source, target and arrow label,
  - free-floating text notes.

  For example:
  ```
  Nodes: [Client] [API Gateway] [Shortener Svc] [Redis] [Postgres]
  Edges: Client→API Gateway; API Gateway→Shortener Svc "POST /shorten"; Shortener Svc→Redis "cache lookup"; …
  Notes: "Base62 IDs, 7 chars"
  ```
- [ ] The whiteboard is included in `read_workspace` output as the text graph, with a diff when it changes.
- [ ] The interviewer can still draw *its own* diagrams on the board through Mermaid (F3.2).

---

## Definition of done (Phase 3)

- In a real LLD interview, the interviewer reviews actual multi-file code via diffs, and the second review reads only changes. This is verified by the token log.
- In a real HLD interview, the interviewer correctly discusses the candidate's drawn components.
- Push-to-talk works everywhere in the workspace.

---

## Progress

| ID | Functionality | Status | Notes |
|---|---|---|---|
| F3.1 | Workspace layout | ⬜ | |
| F3.2 | Interviewer board | ⬜ | |
| F3.3 | Code editor | ⬜ | |
| F3.4 | File-tree workspace | ⬜ | |
| F3.5 | Sharing work (diff-based) | ⬜ | |
| F3.6 | `seed_workspace` | ⬜ | |
| F3.7 | HLD whiteboard | ⬜ | |

**Implemented: 0 / 7** · **Next up:** F3.1
