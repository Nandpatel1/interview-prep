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
| F3.1 | Workspace layout | ✅ | `components/ui/SplitView.tsx` (drag, ←/→ keys, double-click reset, min 360 px each side), `features/workspace/{layout.ts,WorkspacePane.tsx}`. Size is one global preference; collapsed + open tab remembered per interview (localStorage). Defaults per type in `workspaceDefaults()` (table + tech/mixed → editor, resume → collapsed). ⌘\ toggles; collapsed = 48 px rail. New board items: count badge + one-off glow on the tab/rail, never switches tab or focus (tests). `BoardItem` + `board.item` / `session.ready.board` added to the protocol now; server sends `[]` until F3.2. Pause overlay now covers both panes. |
| F3.2 | Interviewer board | ✅ | `show_on_board` (`interview/tools.ts`) → `board_items` (`db/repos/board.ts`) → `board.item`; restored from `session.ready.board`. Web `features/workspace/board/`: lazy Shiki (JS regex engine, shared palette with Monaco in `editor/theme.ts`), lazy Mermaid (strict, themed; bad source shows the source + a warning), safe markdown/table renderer. Newest first and expanded, older folded; Copy; code → "Open in my editor" creates `from-board/<slug>.<ext>`. Verified in the browser with all four kinds. Persona: things to be seen go on the board, one spoken line. |
| F3.3 | Code editor | ✅ | `editor/{monaco.ts,CodeEditor.tsx,theme.ts}`: Monaco bundled locally (no CDN), `interview-dark` theme from design tokens, JetBrains Mono 14, minimap off, bracket colours, suggestions off. Language from the extension; the picker (`Select size="sm"`) renames the extension. ⌥Space never reaches the editor (key trace: the Space keydown is consumed before Monaco's EditContext). Autosave 500 ms + unsaved dot, verified on disk. Vite pre-bundles the lazy libs so dev never reloads mid-interview. |
| F3.4 | File-tree workspace | ✅ | Server: `workspace/store.ts` (path cleaning, containment, no symlinks/dotfiles, 200 files / 200 KB, friendly errors), REST `routes/workspace.ts` (409 `read_only` after the end). Web: `files.ts` store (tabs restored per interview, autosave, flush), `FileTree.tsx` (new file/folder at root, in the selected folder or via row button; rename F2/double-click; delete with confirm; drag-to-move, tabs follow), `FilesWorkspace.tsx`. Finished interviews show the workspace read-only next to the Complete screen (the Phase 4 report reuses it). Browser-verified end to end. |
| F3.5 | Sharing work (diff-based) | ✅ | `workspace/reader.ts`: tree + full new files + context-2 diffs + unchanged list, ~6k-token cap (rest listed by path), `paths` filter; snapshots follow renames. Share button / ⌘↵ flushes saves, then sends `(candidate shared their workspace)` now, or with the next answer if busy (`workspace.shared`). Each read is logged as a system turn. Real LLD run (`scripts/smoke-workspace.ts`): read 1 = 3 full · ~219 tokens; read 2 = 1 diff, 2 unchanged · ~176 tokens, and the interviewer discussed only the change. |
| F3.6 | `seed_workspace` | ✅ | Never overwrites; checks the file limit; snapshots saved with `seeded = 1` (migration 004) so seeds count as seen. `workspace.seeded` → notice "The interviewer added N files", tree reload, first seed opened, sparkle marker. Real DSA run: PROBLEM.md seeded before the opening line; the next read sent only `solution.py` (PROBLEM.md "unchanged", ~54 tokens). |
| F3.7 | HLD whiteboard | ✅ | `WhiteboardCanvas.tsx` (Excalidraw 0.18, dark, local fonts, no image tool, view mode when read-only), `whiteboardStore.ts` (1 s debounced autosave to `whiteboard.excalidraw`, only on real changes). `workspace/whiteboard.ts` → `Nodes / Edges / Groups / Notes` text graph, included and diffed in `read_workspace`. Browser: zero non-local requests. Real HLD run: interviewer named every drawn component and the note from a ~65-token graph. Fixed: labels on loose arrows were dropped (now notes). |

**Implemented: 7 / 7** · **Next up:** Phase 4 (F4.1). Your voice run: an LLD and an HLD interview by voice, using Share.
