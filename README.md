<p align="center">
  <img src="docs/icon.svg" alt="Todocal icon" width="88">
</p>

<h1 align="center">Todocal</h1>

<p align="center">
  <b>A personal workspace for notes, tasks, calendar, whiteboards, habits and projects, synced in real time.</b><br>
  JavaScript &amp; TipTap · Firebase Auth &amp; Firestore · Offline-first · Bundled with esbuild.
</p>

<p align="center">
  <a href="https://todocal.ca"><b>🌐 Open todocal.ca</b></a>
  &nbsp;·&nbsp; Web &amp; Mobile &nbsp;·&nbsp; Real-time multi-device sync &nbsp;·&nbsp; JSON backup export
</p>

<p align="center">
  <img src="docs/screenshots/workspace.png" alt="Todocal split workspace showing rich-text notes with inline date chips, countdowns, and a live weekly calendar">
</p>
<p align="center"><sub>Demo workspace showing split Notes + Calendar view with inline date references and countdowns.</sub></p>

---

## Highlights

- **Pages made of views**: a page shows any of **Doc**, **Calendar**, **Whiteboard**, **Tracker** and **Projects**, up to three side by side under one header. `+` adds a view, views reorder by dragging and dividers drag or take arrow keys. Pages rename in place, reorder, duplicate, share, export to PDF or Markdown and delete with Undo. Narrow windows fold the sidebar first, then show fewer views. On a phone the page list slides in from the left and views sit in a dock.
- **Doc**: rich text on TipTap with Markdown shortcuts, foldable headings, checklists, highlights, tables edited in place and resizable images with captions. Blocks drag by a handle in the margin, pasted Markdown is formatted and copying gives Markdown as plain text.
- **Dates anywhere**: `@fri` links a line to a day, `@!2027-01-01` counts down to one, `@@mon-fri` lists everything on those days and `<Page name>` links a page.
- **Calendar**: one calendar shared by all pages, zooming between Detail, Week and Month. A day shows its own notes and every line linked to it from documents, boards and project cards. Tasks are checked off or dragged to another day right there, and overdue ones wait in one line above today.
- **Whiteboard**: an endless canvas of text cards, images you crop and caption in place, and arrows that stick to items.
- **Projects**: cards move between a few focus slots, a shelf and Done. A slot named `Creative 2` holds two cards.
- **Tracker**: a row of days per habit, with goals written in the name: `Run 3x/week`, `Water 8`, `Sleep 7.5h`. Rest days keep the streak.
- **Offline first**: edits are kept in the browser and sync through Firestore when you are online. Themes, accent, fonts, spacing and calendar options are in Settings, with JSON backup export and import.

### Shortcuts

Settings lists them all. The main ones:

| Keys | Action |
|---|---|
| `Ctrl+K` | Search pages, notes, days, boards, habits and projects |
| `Ctrl+.` | Add a task, like `Pay rent @fri` |
| `Ctrl+\` | Show or hide the sidebar |
| `F2` | Rename the page |
| `Alt+↑/↓` | Move the block or list item; outside text, change page (with `Shift`, move the page) |
| `Alt+arrows` | On a calendar task, move it to another day |
| `Ctrl+Enter` | Check a task or fold a heading |
| `Ctrl+S` | Strike through the selection or line |
| `/` `@` `<` | Insert a block, a date or a page link |
| `Ctrl+scroll`, `Space`+drag, `Shift`+drag | Zoom, pan and select on the whiteboard |

<p align="center">
  <img src="docs/screenshots/week.png" alt="Todocal weekly calendar view showing cross-page references and daily checklist items" width="49%">
  <img src="docs/screenshots/month.png" alt="Todocal monthly calendar overview" width="49%">
</p>

---

## How It Works

```mermaid
flowchart LR
    A[Views] --> B[Store]
    B --> C[(Firestore + local cache)]
    C --> B
    B --> D[Date and page link index]
    D --> A
```

Everything is stored under the authenticated user's `users/{uid}` path in Cloud Firestore: the page list and preferences in `meta/overview`, each page's document and the items of its other views in `pages/{pageId}`, day notes grouped by month in `cal/{YYYY-MM}`, and uploaded images, compressed client-side to WebP, in `img`. Edits are saved a second after typing stops, or every second on a shared page. Each save is a transaction that merges the change into the newest saved copy, so two saves at the same moment both count. Unsaved edits are also kept in the browser and merged in later if the tab closes or the connection drops. Date and page links are indexed in the browser, so calendar days and live lists need no extra reads.

---

## Quick Start

### Use the hosted app
Open **[todocal.ca](https://todocal.ca)** and sign in with Google or an email sign-in link.

### Run & build locally
Requires [Node.js](https://nodejs.org/) (and the [Firebase CLI](https://firebase.google.com/docs/cli) if deploying your own instance):

```powershell
git clone https://github.com/Lazuli05/todocal.git
cd todocal
npm ci
npm run build      # bundles src/app.js -> public/js/app.js via esbuild
npm run dev        # demo at http://localhost:4173 with an in-browser store, no sign-in
npm test           # builds and runs the Playwright tests in Microsoft Edge
npm run shots      # screenshots of the running demo into test-results/shots
```

To deploy to Firebase Hosting and update Firestore rules:

```powershell
firebase deploy
```

---

## Project Layout

| Path | Description |
|---|---|
| `src/app.js` | Shell: views, page header, split panes, phone gestures and global shortcuts |
| `src/sidebar.js` | Page list, page actions and search |
| `src/settings.js` | Themes, settings, backup export and import |
| `src/ui.js` | DOM helpers, dragging and sorting shared by every view |
| `src/editor.js` | TipTap editor, toolbar, selection bar and block moving |
| `src/table.js`, `src/images.js`, `src/suggest.js` | Tables, images and the `/` `@` `<` list inside the editor |
| `src/print.js` | PDF export through the browser's print window |
| `src/markdown.js` | Markdown to notes and back, and clean-up of pasted HTML |
| `src/dates.js` | Date and page links, live lists, overdue tasks and moving tasks between days |
| `src/calendar.js` | Detail, week and month calendar, quick task |
| `src/board.js` | Whiteboard, with `camera.js` (pan and zoom), `snap.js` (guides), `shapes.js` (geometry), `photo.js` (crop, caption) and `clip.js` (clipboard) |
| `src/projects.js`, `src/tracker.js` | Projects and Tracker, built on `src/list.js` |
| `src/history.js` | Undo and redo for Whiteboard, Projects and Tracker |
| `public/index.html` | Entry point, sign-in and Firebase setup |
| `public/js/core.js` | Date helpers, local storage and messages |
| `public/js/merge.js` | Merges the text two people changed at the same time |
| `public/js/store-firebase.js` | Saving, syncing, sharing and image storage |
| `public/css/app.css` | All styles |
| `firestore.rules` | Access and size limits for owners and members of shared pages |
| `dev/` | Demo server, its in-browser store and the screenshot script |
| `tests/` | Playwright tests |

---

## Privacy & Data

- **Per-user isolation**: `firestore.rules` restricts reads and writes to the signed-in owner (`request.auth.uid == uid` with verified email), except for shared pages and images.
- **Shared pages**: **Page actions (⋯) → Share** copies a link holding a secret token. Opening it while signed in adds that account to the page's `members`, who can edit everything on it. Only the owner can delete it. Calendar day notes stay private. When several people edit at once, everyone's changes are kept, down to words typed on the same line. Any signed-in user who knows an image's random ID can load that image.
- **Per-user limits**: The rules cap each user at 250 MB of images, using a counter in `users/{uid}/meta/usage` that every image create/delete must update in the same batch, plus 200 listed pages and 500 items per page over all its views. Images no longer used by any note are deleted the next time the app opens.
- **Offline persistence**: Uses Firestore's multi-tab IndexedDB cache so edits remain available offline and sync automatically on reconnect.
- **Full export**: Export your entire workspace (notes, calendar, whiteboards, and embedded images) to a single `.json` file from **Settings → Export**, and import one next to your existing pages.
