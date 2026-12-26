<p align="center">
  <img src="docs/icon.svg" alt="Todocal icon" width="88">
</p>

<h1 align="center">Todocal</h1>

<p align="center">
  <b>A personal notes, to-do list, calendar, and whiteboard workspace synced in real time.</b><br>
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

- **Flexible split-pane pages**: Organize work across custom sidebar pages, showing up to three views side by side (**Doc**, **Calendar**, or **Whiteboard**) under one header with a single formatting toolbar. Pages rename in place, reorder by dragging and delete with Undo. `+` in the header adds a view, the dividers drag or take arrow keys, and narrow windows fold the sidebar first, then show fewer views at once. On a phone, pages follow your finger in from the left and views sit in a dock.
- **Keyboard first**: `Ctrl+K` searches pages, notes, days and boards, `Ctrl+.` adds a task (`Pay rent @fri`), `Ctrl+\` toggles the sidebar and `Alt+↑/↓` moves the block or list item under the caret, or switches pages outside text. `Ctrl+Enter` checks a task or folds a heading.
- **Rich-text notes & checklists**: Built on **TipTap**, supporting Markdown-style shortcuts (`#`/`##`/`###` foldable headings, `-`/`[]`/`1.` lists, `---` dividers, `**bold**`, `*italic*`, `~~strike~~`), tables, `Ctrl+S` quick strikethrough, and inline resizable images with captions, compressed to WebP. Blocks drag by a handle in the margin, pasted Markdown is formatted, copying gives Markdown as plain text, and a page exports to `.md`.
- **Inline date tokens & live queries**:
  - `@today`, `@fri`, `@mon-fri`, `@2027-01-01` — link any line or task directly onto calendar dates. Weekdays mean the coming one.
  - `@!2027-01-01` — insert a live countdown chip that automatically marks itself `done` when the task is checked off or struck through.
  - `@@today`, `@@mon-fri` — embed a live query showing all tasks and notes referencing that date or range across every page.
  - `<Page name>` — jump straight to another page with clickable internal links.
- **Shared calendar views**: Zoom smoothly between **Detail**, **Week**, and **Month** views. Every date displays both its own notes and all linked lines from documents, boards and project cards. Tasks can be checked off or dragged to another day right there, or moved with `Alt` + arrow keys, and overdue ones wait in one line above today.
- **Infinite whiteboard**: Pan-and-zoom canvas (scroll, one-finger drag, pinch, `Ctrl + scroll`, `Space` + drag) for visual planning with rich-text cards, images you paste, drop, crop and caption in place, and arrows that stick to items. `Shift + drag` selects several items, and every board action can be undone.
- **Offline-first Firebase sync & customization**: Multi-tab Firestore local persistence, Google sign-in and passwordless email links, dark, light, system and extra themes, accent colors, fonts, text size and spacing, calendar options, and JSON backup export and import (including images).

<p align="center">
  <img src="docs/screenshots/week.png" alt="Todocal weekly calendar view showing cross-page references and daily checklist items" width="49%">
  <img src="docs/screenshots/month.png" alt="Todocal monthly calendar overview" width="49%">
</p>

---

## How It Works

```mermaid
flowchart LR
    A[TipTap Docs + Whiteboard] --> B[Inline Token Parser]
    B --> C[Date Refs · Countdowns · Live Queries]
    C --> D[Shared Calendar Views]
    A --> E[Debounced Store]
    D --> E
    E --> F[(Firestore + Local Cache)]
    F --> G[Real-Time Multi-Device Sync]
```

Each page's document, whiteboard state, and calendar day notes are stored under the authenticated user's `users/{uid}` path in Cloud Firestore: the page list and preferences in `meta/overview`, each page's document and whiteboard in `pages/{pageId}`, day notes grouped by month in `cal/{YYYY-MM}`, and uploaded images, compressed client-side to WebP, in `img`. Inline tokens (`@`, `@!`, `@@`, `<Page>`) are scanned client-side with a per-key cache so calendar days and live queries stay instantly in sync without extra database reads.

---

## Quick Start

### Use the hosted app
Open **[todocal.ca](https://todocal.ca)** and sign in with Google or an email sign-in link.

### Run & build locally
Requires [Node.js](https://nodejs.org/) (and the [Firebase CLI](https://firebase.google.com/docs/cli) if deploying your own instance):

```powershell
git clone https://github.com/Lazuli05/todocal.git
cd todocal
npm install
npm run build      # bundles src/app.js -> public/js/app.js via esbuild
npm run dev        # demo at http://localhost:4173 with an in-browser store, no sign-in
npm test           # builds and runs Playwright end-to-end tests
```

To deploy to Firebase Hosting and update Firestore rules:

```powershell
firebase deploy
```

---

## Project Layout

| Path | Description |
|---|---|
| `src/app.js` | Application shell: view registry, page header, split layouts and shortcuts |
| `src/sidebar.js` | Page list, page actions and search |
| `src/calendar.js` | Detail, week and month calendar, quick task |
| `src/settings.js` | Theme, settings view, backup export and import |
| `src/ui.js` | Small DOM helpers shared by every view |
| `dev/` | Demo server and the in-browser store used by it and the tests |
| `src/editor.js` | TipTap rich-text editor, Markdown shortcuts and foldable headings |
| `src/markdown.js` | Markdown to notes and back, for paste, copy and page export |
| `src/table.js` | Tables edited in place: handles, resizing, reordering and the cell strip |
| `src/images.js` | Image paste, drop, upload placeholders and WebP compression |
| `src/suggest.js` | Inline suggestion list behind `@`, `/` and `<` |
| `src/dates.js` | Inline `@date`, `@!countdown`, `@@query`, and `<Page>` token engine and cross-page reference scanner |
| `src/board.js` | Infinite pan-and-zoom whiteboard canvas (text boxes, croppable images, arrows) |
| `src/camera.js`, `src/snap.js`, `src/shapes.js`, `src/photo.js`, `src/clip.js` | Whiteboard parts: view, guides, geometry, images, clipboard |
| `src/list.js` | What Projects and Tracker share: dragging, renaming, adding, colours |
| `src/history.js` | Undo and redo for the board, Projects and Tracker |
| `public/index.html` | App entry point, Firebase Auth & Firestore bootstrap |
| `public/css`, `public/js` | Stylesheet, core utilities, Firestore sync layer (`store-firebase.js`), and bundled JS output |
| `firestore.rules` | Verified-email Firestore security rules for owners and shared-page members |
| `tests/` | End-to-end Playwright test suite |

---

## Privacy & Data

- **Per-user isolation**: `firestore.rules` restricts reads and writes to the signed-in owner (`request.auth.uid == uid` with verified email), except for shared pages and images.
- **Shared pages**: **Page actions (⋯) → Share** copies a link holding a secret token. Opening it while signed in adds that account to the page's `members`, who can edit its document and whiteboard. Only the owner can delete it. Calendar day notes stay private. Edits sync as whole pages, so if two people type at once the last save wins. Any signed-in user who knows an image's random ID can load that image.
- **Per-user limits**: The rules cap each user at 250 MB of images, using a counter in `users/{uid}/meta/usage` that every image create/delete must update in the same batch, plus 200 listed pages and 500 whiteboard items per page. Images no longer used by any note are deleted the next time the app opens.
- **Offline persistence**: Uses Firestore's multi-tab IndexedDB cache so edits remain available offline and sync automatically on reconnect.
- **Full export**: Export your entire workspace (notes, calendar, whiteboards, and embedded images) to a single `.json` file from **Settings → Export**, and import one next to your existing pages.
