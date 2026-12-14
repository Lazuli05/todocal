"use strict";
// The shell: sidebar (pages tree, boards, tags), the main pane (a page, a
// board or a tag view), the calendar beside it, the Ctrl+K command bar,
// undo, import/export and the phone layout.

// Pages and boards live in one list (saved under "v2:tabs-list", the same
// key the original tabs used, so older backups and devices still read it):
//   { id, name, type: "planner" | "doc" | "vision", parent?, storageKey? }
// "planner" is the original Notes page (its text stays in "v2:main-notes").
const Pages = (() => {
  let list = [];

  function load() {
    let l;
    try { l = JSON.parse(Store.get(TABS_KEY)); } catch (e) { l = null; }
    if (!Array.isArray(l) || !l.length) {
      l = [
        { id: "planner", name: "Notes", type: "planner" },
        { id: "vision-default", name: "Vision Board", type: "vision", storageKey: "vision-board" }
      ];
    }
    if (!l.some((t) => t.type === "planner")) l.unshift({ id: "planner", name: "Notes", type: "planner" });
    const ids = new Set(l.map((t) => t.id));
    l.forEach((t) => {
      if (t.parent && (!ids.has(t.parent) || t.type === "vision")) delete t.parent;
    });
    list = l;
  }

  function save() { Store.set(TABS_KEY, JSON.stringify(list)); }
  const keyOf = (t) => (t.type === "planner" ? MAIN_NOTES_KEY : V2 + (t.storageKey || t.id));

  return {
    load, save, keyOf,
    all: () => list,
    byId: (id) => list.find((t) => t.id === id),
    byKey: (key) => list.find((t) => keyOf(t) === key),
    docs: () => list.filter((t) => t.type !== "vision"),
    boards: () => list.filter((t) => t.type === "vision"),
    children: (id) => list.filter((t) => t.type !== "vision" && (t.parent || null) === (id || null)),
    ancestors(id) {
      const out = [];
      let t = list.find((x) => x.id === id);
      while (t && t.parent) {
        t = list.find((x) => x.id === t.parent);
        if (t) out.unshift(t);
      }
      return out;
    },
    isDescendant(id, of) {
      let t = list.find((x) => x.id === id);
      while (t && t.parent) {
        if (t.parent === of) return true;
        t = list.find((x) => x.id === t.parent);
      }
      return false;
    },
    // Pages in sidebar order (depth first), then boards
    ordered() {
      const out = [];
      const walk = (pid) => Pages.children(pid).forEach((t) => { out.push(t); walk(t.id); });
      walk(null);
      return out.concat(list.filter((t) => t.type === "vision"));
    },
    add(tab, afterId) {
      const i = afterId ? list.findIndex((t) => t.id === afterId) : -1;
      if (i === -1) list.push(tab);
      else list.splice(i + 1, 0, tab);
      save();
    },
    remove(id) {
      const t = list.find((x) => x.id === id);
      if (!t) return;
      list.forEach((c) => { if (c.parent === id) { if (t.parent) c.parent = t.parent; else delete c.parent; } });
      list = list.filter((x) => x.id !== id);
      save();
    },
    move(id, targetId, where) {
      const t = list.find((x) => x.id === id);
      const target = list.find((x) => x.id === targetId);
      if (!t || !target || t === target) return;
      if (where === "in" && Pages.isDescendant(targetId, id)) return;
      list = list.filter((x) => x !== t);
      if (t.type !== "vision") {
        if (where === "in") t.parent = target.id;
        else if (target.parent) t.parent = target.parent;
        else delete t.parent;
      }
      let i = list.indexOf(target);
      if (where === "after" || where === "in") {
        // after the target and all its descendants
        i++;
        while (i < list.length && Pages.isDescendant(list[i].id, target.id)) i++;
      }
      list.splice(i, 0, t);
      save();
    }
  };
})();

const shell = document.getElementById("shell");
const editor = document.getElementById("editor");
const pageView = document.getElementById("page-view");
const tagView = document.getElementById("tag-view");
const mainPane = document.getElementById("main-pane");
const titleInput = document.getElementById("page-title");
const crumbsEl = document.getElementById("crumbs");
const pageTree = document.getElementById("page-tree");
const boardList = document.getElementById("board-list");
const tagList = document.getElementById("tag-list");

let current = { kind: "page", id: "planner" }; // or {kind:"board",id} / {kind:"tag",tag}
let editorKey = MAIN_NOTES_KEY;
const boardViews = new Map(); // id -> { view, api }
const pageScroll = new Map();
const collapsed = new Set((Local.get("collapsed") || "").split(",").filter(Boolean));
const isMobile = () => matchMedia("(max-width: 900px)").matches;

// ---------------------------------------------------------------- editor
wireRichText(editor, (html) => {
  if (html) Store.set(editorKey, html);
  else Store.remove(editorKey);
});
const pageFmt = makeFmtGroup(() => editor, "btn", false, true);
document.getElementById("page-fmt").append(...pageFmt.all);

function flashEl(el) {
  const r = el.getBoundingClientRect();
  if (!r.width && !r.height) return;
  const f = document.createElement("div");
  f.className = "flash";
  Object.assign(f.style, { left: r.left - 3 + "px", top: r.top - 2 + "px", width: r.width + 6 + "px", height: r.height + 4 + "px" });
  document.body.appendChild(f);
  setTimeout(() => f.remove(), 1300);
}

// --------------------------------------------------------------- routing
function openItem(id) {
  const t = Pages.byId(id);
  if (!t) return openPage("planner");
  if (t.type === "vision") openBoard(id);
  else openPage(id);
}

function leaveCurrent() {
  if (current.kind === "page") pageScroll.set(current.id, editor.scrollTop);
  DateAC.close();
  closeChipPop();
  closeMenu();
  if (isEditing(document.activeElement)) document.activeElement.blur();
}

function showView(el) {
  [pageView, tagView, ...[...boardViews.values()].map((b) => b.view)].forEach((v) => {
    const on = v === el;
    v.hidden = !on;
    v.classList.toggle("active", on);
  });
  shell.classList.toggle("board-mode", !!(el && el.classList.contains("vision-view")));
}

function openPage(id, opts) {
  const t = Pages.byId(id);
  if (!t || t.type === "vision") return openPage("planner");
  leaveCurrent();
  current = { kind: "page", id };
  editorKey = Pages.keyOf(t);
  setRt(editor, Store.get(editorKey) || "");
  renderPageHead();
  showView(pageView);
  applyCalForCurrent();
  editor.scrollTop = pageScroll.get(id) || 0;
  Local.set("active-tab", id);
  renderSidebar();
  mobileShow("page");
  if (opts && opts.focusTitle) {
    titleInput.focus();
    titleInput.select();
  }
}

function renderPageHead() {
  const t = Pages.byId(current.id);
  if (!t) return;
  if (document.activeElement !== titleInput) titleInput.value = t.name;
  crumbsEl.innerHTML = "";
  Pages.ancestors(t.id).forEach((a) => {
    const b = document.createElement("button");
    b.className = "link-btn";
    b.textContent = a.name;
    b.addEventListener("click", () => openPage(a.id));
    crumbsEl.append(b, document.createTextNode(" / "));
  });
}

const saveTitle = debounce(() => Pages.save(), 400);
titleInput.addEventListener("input", () => {
  const t = Pages.byId(current.id);
  if (!t) return;
  t.name = titleInput.value.trim() || "Untitled";
  saveTitle();
  renderSidebar();
});
titleInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === "ArrowDown") {
    e.preventDefault();
    editor.focus();
  }
});
titleInput.addEventListener("blur", () => {
  if (!titleInput.value.trim()) titleInput.value = (Pages.byId(current.id) || {}).name || "";
});

// ---------------------------------------------------------------- boards
function mountBoard(t) {
  if (boardViews.has(t.id)) return boardViews.get(t.id);
  const view = document.createElement("section");
  view.className = "pane-view vision-view";
  view.hidden = true;
  view.innerHTML =
    '<header class="vb-header">' +
      '<input class="vb-title" spellcheck="false" aria-label="Board name">' +
      '<div class="vb-actions">' +
        '<button class="btn" data-a="text">+ Text</button>' +
        '<button class="btn" data-a="image">+ Image</button>' +
        '<span class="vb-zoom"><button class="icon-btn" data-a="zout" title="Zoom out">−</button>' +
        '<button class="icon-btn vb-zl" data-a="zl" title="Reset zoom">100%</button>' +
        '<button class="icon-btn" data-a="zin" title="Zoom in">+</button></span>' +
        '<button class="icon-btn" data-a="del" title="Delete board">✕</button>' +
      "</div>" +
      '<span class="vb-hint"></span>' +
    "</header>" +
    '<div class="vb-stage"><div class="vb-board"><div class="vb-sizer"><div class="vb-canvas"></div></div></div>' +
    '<div class="vb-empty"></div></div>';
  mainPane.appendChild(view);
  const q = (s) => view.querySelector(s);
  q(".vb-empty").textContent = IS_TOUCH
    ? "Tap + Image to add photos, or + Text for a note."
    : "Paste an image with Ctrl+V, drop an image file, or press T for a text box.";
  const title = q(".vb-title");
  title.value = t.name;
  title.addEventListener("input", () => {
    t.name = title.value.trim() || "Untitled";
    saveTitle();
    renderSidebar();
  });
  title.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter" || e.key === "Escape") title.blur();
  });
  q('[data-a="del"]').addEventListener("click", () => deleteItem(t.id));
  const api = createVisionBoard({
    view,
    addTextBtn: q('[data-a="text"]'),
    addImageBtn: q('[data-a="image"]'),
    zoomOut: q('[data-a="zout"]'),
    zoomIn: q('[data-a="zin"]'),
    zoomLabel: q('[data-a="zl"]'),
    hint: q(".vb-hint"),
    stage: q(".vb-stage"),
    board: q(".vb-board"),
    sizer: q(".vb-sizer"),
    canvas: q(".vb-canvas"),
    emptyEl: q(".vb-empty")
  }, Pages.keyOf(t));
  const b = { view, api, title };
  boardViews.set(t.id, b);
  return b;
}

function openBoard(id) {
  const t = Pages.byId(id);
  if (!t) return openPage("planner");
  leaveCurrent();
  current = { kind: "board", id };
  const b = mountBoard(t);
  if (document.activeElement !== b.title) b.title.value = t.name;
  showView(b.view);
  b.api.resize();
  Local.set("active-tab", id);
  renderSidebar();
  mobileShow("page");
}

// --------------------------------------------------------------- tag view
function openTag(tag) {
  tag = String(tag).toLowerCase().replace(/^#/, "");
  leaveCurrent();
  current = { kind: "tag", tag };
  showView(tagView);
  applyCalForCurrent();
  renderTagView();
  Local.set("active-tab", "tag:" + tag);
  renderSidebar();
  mobileShow("page");
}

function renderTagView() {
  const tag = current.tag;
  const lines = Index.linesWithTag(tag);
  document.getElementById("tag-title").textContent = "#" + tag;
  document.getElementById("tag-count").textContent = lines.length + (lines.length === 1 ? " line" : " lines");
  const list = document.getElementById("tag-lines");
  list.innerHTML = "";
  if (!lines.length) {
    list.innerHTML = '<div class="empty-note">Nothing is tagged #' + escapeHtml(tag) + " any more.</div>";
    return;
  }
  const groups = new Map();
  lines.forEach((l) => {
    if (!groups.has(l.key)) groups.set(l.key, []);
    groups.get(l.key).push(l);
  });
  // Pages first (sidebar order), then days by date
  const order = Pages.ordered().map((t) => Pages.keyOf(t));
  const keys = [...groups.keys()].sort((a, b) => {
    const ia = order.indexOf(a), ib = order.indexOf(b);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 1e9 : ia) - (ib === -1 ? 1e9 : ib);
    return a < b ? -1 : 1;
  });
  keys.forEach((k) => {
    const src = Index.source(k);
    const g = document.createElement("div");
    g.className = "line-group";
    const h = document.createElement("button");
    h.className = "line-group-head link-btn";
    h.textContent = (src.kind === "day" ? "▦ " : src.kind === "board" ? "◫ " : "▤ ") + src.name;
    h.addEventListener("click", () => openLine(groups.get(k)[0]));
    g.appendChild(h);
    groups.get(k).forEach((l) => g.appendChild(lineRow(l)));
    list.appendChild(g);
  });
}

function lineRow(l) {
  const src = Index.source(l.key);
  const row = document.createElement("div");
  row.className = "line-row" + (l.done ? " done" : "");
  const icon = document.createElement("span");
  icon.className = "line-icon";
  icon.textContent = l.check ? (l.done ? "☑" : "☐") : "·";
  if (l.check && src.kind !== "board") {
    icon.classList.add("tick");
    icon.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleLineDone(l);
    });
  }
  const text = document.createElement("span");
  text.className = "line-text";
  text.textContent = l.text;
  row.append(icon, text);
  row.addEventListener("click", () => openLine(l));
  return row;
}

// Go to where a line lives and flash it
function openLine(l) {
  const src = Index.source(l.key);
  if (!src) return;
  if (src.kind === "day") {
    revealCalendar();
    Calendar.goTo(src.date, { flash: true });
  } else if (src.kind === "board") {
    openBoard(src.id);
    const b = boardViews.get(src.id);
    if (b && l.item) setTimeout(() => b.api.focusItem(l.item), 30);
  } else {
    if (current.kind !== "page" || current.id !== src.id) openPage(src.id);
    const el = l.blk >= 0 ? editor.querySelectorAll(BLOCK_SEL)[l.blk] : null;
    if (el) {
      // Unfold anything hiding it
      if (el.closest("[data-fh]")) {
        let h = el.closest("[data-fh]");
        while (h && !(h.nodeType === 1 && /^H[1-3]$/.test(h.tagName) && h.classList.contains("folded"))) h = h.previousElementSibling;
        if (h) toggleFold(editor, h);
      }
      el.scrollIntoView({ block: "center" });
      requestAnimationFrame(() => flashEl(el));
    }
  }
}

// ---------------------------------------------------------------- sidebar
function sbRow(t, depth) {
  const row = document.createElement("div");
  row.className = "sb-row";
  row.dataset.id = t.id;
  row.tabIndex = 0;
  row.style.paddingLeft = 8 + depth * 14 + "px";
  if ((current.kind === "page" || current.kind === "board") && current.id === t.id) row.classList.add("active");
  const kids = t.type === "vision" ? [] : Pages.children(t.id);
  const tw = document.createElement("span");
  tw.className = "twisty";
  if (kids.length) {
    tw.textContent = collapsed.has(t.id) ? "▸" : "▾";
    tw.title = collapsed.has(t.id) ? "Show subpages" : "Hide subpages";
    tw.addEventListener("click", (e) => {
      e.stopPropagation();
      if (collapsed.has(t.id)) collapsed.delete(t.id);
      else collapsed.add(t.id);
      Local.set("collapsed", [...collapsed].join(","));
      renderSidebar();
    });
  } else {
    tw.textContent = t.type === "vision" ? "◫" : "";
  }
  const name = document.createElement("span");
  name.className = "name";
  name.textContent = t.name;
  row.append(tw, name);
  if (t.type !== "vision") {
    const add = document.createElement("button");
    add.className = "row-add";
    add.textContent = "+";
    add.title = "Add a subpage";
    add.addEventListener("click", (e) => {
      e.stopPropagation();
      newPage(t.id);
    });
    row.append(add);
  }
  row.addEventListener("click", () => { openItem(t.id); closeDrawer(); });
  row.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); openItem(t.id); closeDrawer(); }
  });
  row.addEventListener("dblclick", (e) => {
    e.preventDefault();
    if (t.type === "vision") { const b = boardViews.get(t.id); if (b) { b.title.focus(); b.title.select(); } }
    else { titleInput.focus(); titleInput.select(); }
  });
  wireDrag(row, t);
  return row;
}

function renderSidebar() {
  pageTree.innerHTML = "";
  const walk = (pid, depth) => {
    Pages.children(pid).forEach((t) => {
      pageTree.appendChild(sbRow(t, depth));
      if (!collapsed.has(t.id)) walk(t.id, depth + 1);
    });
  };
  walk(null, 0);
  boardList.innerHTML = "";
  Pages.boards().forEach((t) => boardList.appendChild(sbRow(t, 0)));
  if (!Pages.boards().length) boardList.innerHTML = '<div class="sb-empty">None yet</div>';
  renderTags();
}

function renderTags() {
  tagList.innerHTML = "";
  const tags = [...Index.tags()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 24);
  if (!tags.length) {
    tagList.innerHTML = '<div class="sb-empty">Type #something in any note</div>';
    return;
  }
  tags.forEach(([tag, n]) => {
    const row = document.createElement("div");
    row.className = "sb-row tag-row" + (current.kind === "tag" && current.tag === tag ? " active" : "");
    row.tabIndex = 0;
    row.innerHTML = '<span class="twisty">#</span><span class="name"></span><span class="count"></span>';
    row.querySelector(".name").textContent = tag;
    row.querySelector(".count").textContent = n;
    row.addEventListener("click", () => { openTag(tag); closeDrawer(); });
    row.addEventListener("keydown", (e) => { if (e.key === "Enter") { openTag(tag); closeDrawer(); } });
    tagList.appendChild(row);
  });
}

// Drag a page onto another: top edge = before, bottom edge = after,
// middle = inside (as a subpage). Boards reorder among boards.
let dragId = null;
function wireDrag(row, t) {
  if (t.type === "planner" && false) return;
  row.draggable = true;
  row.addEventListener("dragstart", (e) => {
    dragId = t.id;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/x-todocal-page", t.id);
  });
  row.addEventListener("dragend", () => { dragId = null; clearDropMarks(); });
  const zone = (e) => {
    const r = row.getBoundingClientRect();
    const y = (e.clientY - r.top) / r.height;
    const dragged = Pages.byId(dragId);
    if (!dragged) return null;
    if ((dragged.type === "vision") !== (t.type === "vision")) return null;
    if (dragged.type === "vision" || t.type === "vision") return y < 0.5 ? "before" : "after";
    if (y < 0.28) return "before";
    if (y > 0.72) return "after";
    return "in";
  };
  row.addEventListener("dragover", (e) => {
    if (!dragId || dragId === t.id || Pages.isDescendant(t.id, dragId)) return;
    const z = zone(e);
    if (!z) return;
    e.preventDefault();
    clearDropMarks();
    row.classList.add("drop-" + z);
  });
  row.addEventListener("dragleave", () => row.classList.remove("drop-before", "drop-after", "drop-in"));
  row.addEventListener("drop", (e) => {
    const z = zone(e);
    e.preventDefault();
    clearDropMarks();
    if (!z || !dragId || dragId === t.id) return;
    Pages.move(dragId, t.id, z);
    if (z === "in") collapsed.delete(t.id);
    renderSidebar();
    if (current.kind === "page") renderPageHead();
  });
}

function clearDropMarks() {
  document.querySelectorAll(".drop-before,.drop-after,.drop-in").forEach((r) => r.classList.remove("drop-before", "drop-after", "drop-in"));
}

// --------------------------------------------------------- create, delete
function nextName(base) {
  const names = new Set(Pages.all().map((t) => t.name));
  let n = 1;
  while (names.has(n === 1 ? base : base + " " + n)) n++;
  return n === 1 ? base : base + " " + n;
}

function newPage(parentId) {
  const t = { id: "page-" + uid(), name: nextName("Untitled"), type: "doc" };
  if (parentId) {
    t.parent = parentId;
    collapsed.delete(parentId);
  }
  // Put a subpage after its parent's last descendant; a top-level page at the end of pages
  const after = parentId
    ? [...Pages.ordered()].filter((x) => x.id === parentId || Pages.isDescendant(x.id, parentId)).pop().id
    : (Pages.docs().slice(-1)[0] || {}).id;
  Pages.add(t, after);
  openPage(t.id, { focusTitle: true });
}

function newBoard() {
  const t = { id: "vision-" + uid(), name: nextName("Board"), type: "vision" };
  Pages.add(t);
  openBoard(t.id);
  const b = boardViews.get(t.id);
  if (b) { b.title.focus(); b.title.select(); }
}

function deleteItem(id) {
  const t = Pages.byId(id);
  if (!t) return;
  if (t.type === "planner") {
    toast("Notes is your home page, so it stays. Rename it if you like.", false, 4000);
    return;
  }
  Pages.save(); // a rename may still be waiting to save
  const tabsBefore = Store.get(TABS_KEY);
  const key = Pages.keyOf(t);
  const content = Store.get(key);
  const ordered = Pages.ordered();
  const neighbour = ordered[ordered.findIndex((x) => x.id === id) - 1] || ordered[0];
  Pages.remove(id);
  Store.remove(key);
  const b = boardViews.get(id);
  if (b) { b.view.remove(); boardViews.delete(id); }
  if (current.id === id) openItem(neighbour && neighbour.id !== id ? neighbour.id : "planner");
  else renderSidebar();
  Undo.push('Deleted "' + t.name + '".', () => {
    Store.set(TABS_KEY, tabsBefore);
    if (content != null) Store.set(key, content);
    Pages.load();
    openItem(id);
  });
}

// ------------------------------------------------------------ page menu
let menuEl = null;
function closeMenu() {
  if (menuEl) menuEl.remove();
  menuEl = null;
}

function openMenu(anchor, entries) {
  closeMenu();
  menuEl = document.createElement("div");
  menuEl.className = "pop menu";
  entries.forEach(([label, fn, danger]) => {
    const it = document.createElement("div");
    it.className = "menu-item" + (danger ? " danger" : "");
    it.textContent = label;
    it.addEventListener("click", () => { closeMenu(); fn(); });
    menuEl.appendChild(it);
  });
  document.body.appendChild(menuEl);
  const r = anchor.getBoundingClientRect();
  placePop(menuEl, { left: r.right - menuEl.offsetWidth, top: r.top, bottom: r.bottom });
}

document.addEventListener("mousedown", (e) => {
  if (menuEl && !menuEl.contains(e.target)) closeMenu();
});

document.getElementById("page-menu-btn").addEventListener("click", (e) => {
  const t = Pages.byId(current.id);
  const entries = [["New subpage", () => newPage(current.id)]];
  if (t && t.type !== "planner") entries.push(["Delete page", () => deleteItem(current.id), true]);
  openMenu(e.currentTarget, entries);
});

// ------------------------------------------------------ layout toggles
// Whether the calendar shows is remembered per page (saved on the page, so
// it follows you to other devices); tag views share one setting
function setCalHidden(on, persist) {
  const wasHidden = shell.classList.contains("cal-hidden");
  shell.classList.toggle("cal-hidden", on);
  document.getElementById("toggle-cal").classList.toggle("on", !on);
  if (persist !== false) {
    const t = current.kind === "page" && Pages.byId(current.id);
    if (t) {
      if (on) t.hideCal = true;
      else delete t.hideCal;
      Pages.save();
    } else if (current.kind === "tag") {
      Local.set("cal-hidden-tags", on ? "1" : "0");
    }
  }
  if (wasHidden && !on) Calendar.shown();
}

function toggleCalendar() {
  setCalHidden(!shell.classList.contains("cal-hidden"));
}

// Show or hide the calendar as the current page last had it
function applyCalForCurrent() {
  let on = false;
  if (current.kind === "page") on = !!(Pages.byId(current.id) || {}).hideCal;
  else if (current.kind === "tag") on = Local.get("cal-hidden-tags") === "1";
  setCalHidden(on, false);
}

function revealCalendar() {
  if (current.kind === "board") openPage("planner");
  if (isMobile()) mobileShow("cal");
  // Shown for now; the page's saved setting stays as it was
  if (!isMobile() && shell.classList.contains("cal-hidden")) setCalHidden(false, false);
}

function setSidebarCollapsed(on) {
  shell.classList.toggle("sb-collapsed", on);
  Local.set("sb-collapsed", on ? "1" : "0");
}

document.getElementById("toggle-cal").addEventListener("click", toggleCalendar);
document.getElementById("sb-toggle").addEventListener("click", () => {
  if (isMobile()) closeDrawer();
  else setSidebarCollapsed(!shell.classList.contains("sb-collapsed"));
});
document.getElementById("sb-search").addEventListener("click", () => { closeDrawer(); Palette.open(); });
document.getElementById("sb-today").addEventListener("click", () => {
  closeDrawer();
  revealCalendar();
  Calendar.goTo(keyFor(today()), { focus: !IS_TOUCH, flash: true });
});
document.getElementById("add-page").addEventListener("click", () => { closeDrawer(); newPage(); });
document.getElementById("add-board").addEventListener("click", () => { closeDrawer(); newBoard(); });

// Divider between page and calendar (width saved per device)
const LAYOUT_KEY = "layout-width";
(() => {
  const divider = document.getElementById("divider");
  const ws = document.getElementById("workspace");
  const saved = Local.get(LAYOUT_KEY);
  if (saved) mainPane.style.width = saved;
  let drag = false;
  divider.addEventListener("mousedown", (e) => {
    drag = true;
    divider.classList.add("dragging");
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    e.preventDefault();
  });
  document.addEventListener("mousemove", (e) => {
    if (!drag) return;
    const r = ws.getBoundingClientRect();
    const pct = ((e.clientX - r.left) / r.width) * 100;
    if (pct >= 20 && pct <= 80) mainPane.style.width = pct + "%";
  });
  document.addEventListener("mouseup", () => {
    if (!drag) return;
    drag = false;
    divider.classList.remove("dragging");
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    Local.set(LAYOUT_KEY, mainPane.style.width);
  });
})();

// ------------------------------------------------------------ phone layout
function mobileShow(which) {
  shell.classList.toggle("m-cal", which === "cal");
  document.querySelectorAll("#mobile-bar [data-m]").forEach((b) => b.classList.toggle("on", b.dataset.m === which));
}
function closeDrawer() { shell.classList.remove("sb-open"); }
document.getElementById("scrim").addEventListener("click", closeDrawer);
document.querySelectorAll("#mobile-bar button").forEach((b) => b.addEventListener("click", () => {
  const m = b.dataset.m;
  if (m === "pages") shell.classList.toggle("sb-open");
  else if (m === "search") { closeDrawer(); Palette.open(); }
  else { closeDrawer(); mobileShow(m); }
}));

// ----------------------------------------------------- command bar (Ctrl+K)
const Palette = (() => {
  const wrap = document.getElementById("palette");
  const input = document.getElementById("pal-input");
  const results = document.getElementById("pal-results");
  let items = [];
  let idx = 0;

  const commands = () => [
    { label: "New page", run: () => newPage() },
    { label: "New subpage here", run: () => newPage(current.kind === "page" ? current.id : null), hide: current.kind !== "page" },
    { label: "New board", run: newBoard },
    { label: "Go to today", run: () => { revealCalendar(); Calendar.goTo(keyFor(today()), { focus: true, flash: true }); } },
    { label: "Show or hide the calendar on this page", sub: "Ctrl+Shift+\\", run: toggleCalendar },
    { label: "Show or hide the sidebar", sub: "Ctrl+\\", run: () => setSidebarCollapsed(!shell.classList.contains("sb-collapsed")) },
    { label: "Calendar: grid or list", run: () => Calendar.toggleMode() },
    { label: "Keyboard shortcuts", run: showHelp },
    { label: "Export a backup", run: exportData },
    { label: "Import a backup", run: importData },
    { label: "Switch to the old version", sub: "its notes are as you left them", run: switchToOldVersion },
    { label: "Copy the old version's notes again", sub: "replaces everything in the new version", run: recopyFromOldVersion }
  ].filter((c) => !c.hide);

  function compute(q) {
    const ql = q.trim().toLowerCase();
    const out = [];
    const push = (group, list) => list.forEach((it) => out.push(Object.assign({ group }, it)));
    const pages = Pages.ordered();
    if (!ql) {
      push("Pages", pages.slice(0, 8).map((t) => ({ label: t.name, sub: t.type === "vision" ? "board" : "", run: () => openItem(t.id) })));
      push("Commands", commands());
      return out;
    }
    const d = parseDateQuery(ql.replace(/^@/, ""));
    if (d) {
      const k = keyFor(d);
      push("Date", [{ label: "Go to " + fmtDay(k), sub: relDay(k), run: () => { revealCalendar(); Calendar.goTo(k, { flash: true }); } }]);
    }
    push("Pages", pages.filter((t) => t.name.toLowerCase().includes(ql)).slice(0, 8)
      .map((t) => ({ label: t.name, sub: t.type === "vision" ? "board" : Pages.ancestors(t.id).map((a) => a.name).join(" / "), run: () => openItem(t.id) })));
    const tq = ql.replace(/^#/, "");
    push("Tags", [...Index.tags().keys()].filter((t) => t.startsWith(tq)).slice(0, 5)
      .map((t) => ({ label: "#" + t, run: () => openTag(t) })));
    push("Commands", commands().filter((c) => c.label.toLowerCase().includes(ql)));
    if (ql.length >= 2) {
      push("Text", Index.search(ql, 30).map((l) => {
        const src = Index.source(l.key);
        return { label: l.text, sub: src ? src.name : "", hl: ql, run: () => openLine(l) };
      }));
    }
    return out;
  }

  function render() {
    results.innerHTML = "";
    let group = null;
    items.forEach((it, i) => {
      if (it.group !== group) {
        group = it.group;
        const g = document.createElement("div");
        g.className = "pal-group";
        g.textContent = group;
        results.appendChild(g);
      }
      const row = document.createElement("div");
      row.className = "pal-item" + (i === idx ? " sel" : "");
      const main = document.createElement("span");
      main.className = "main";
      if (it.hl) {
        const at = it.label.toLowerCase().indexOf(it.hl);
        const start = Math.max(0, at - 30);
        const pre = (start ? "…" : "") + it.label.slice(start, at);
        main.append(pre);
        const mark = document.createElement("mark");
        mark.textContent = it.label.slice(at, at + it.hl.length);
        main.append(mark, it.label.slice(at + it.hl.length));
      } else {
        main.textContent = it.label;
      }
      const sub = document.createElement("span");
      sub.className = "sub";
      sub.textContent = it.sub || "";
      row.append(main, sub);
      row.addEventListener("mousemove", () => { if (idx !== i) { idx = i; highlight(); } });
      row.addEventListener("click", () => run(i));
      results.appendChild(row);
    });
    if (!items.length) results.innerHTML = '<div class="pal-empty">Nothing matches.</div>';
  }

  function highlight() {
    results.querySelectorAll(".pal-item").forEach((r, i) => r.classList.toggle("sel", i === idx));
    const sel = results.querySelector(".pal-item.sel");
    if (sel) sel.scrollIntoView({ block: "nearest" });
  }

  function run(i) {
    const it = items[i];
    close();
    if (it) it.run();
  }

  function open(q) {
    leaveCurrentFocus();
    wrap.hidden = false;
    input.value = q || "";
    items = compute(input.value);
    idx = 0;
    render();
    input.focus();
  }

  function close() { wrap.hidden = true; }

  input.addEventListener("input", () => {
    items = compute(input.value);
    idx = 0;
    render();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { idx = Math.min(items.length - 1, idx + 1); highlight(); }
    else if (e.key === "ArrowUp") { idx = Math.max(0, idx - 1); highlight(); }
    else if (e.key === "Enter") run(idx);
    else if (e.key === "Escape") close();
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) close(); });
  return { open, close, isOpen: () => !wrap.hidden };
})();

function leaveCurrentFocus() {
  DateAC.close();
  closeChipPop();
  closeMenu();
}

// ------------------------------------------------------------------- help
function showHelp() {
  document.getElementById("help").hidden = false;
  document.getElementById("help-close").focus();
}
document.getElementById("help-close").addEventListener("click", () => { document.getElementById("help").hidden = true; });
document.getElementById("help").addEventListener("mousedown", (e) => { if (e.target.id === "help") e.target.hidden = true; });
document.getElementById("btn-help").addEventListener("click", showHelp);

// ------------------------------------------------------- global shortcuts
document.addEventListener("keydown", (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && !e.altKey && e.key.toLowerCase() === "k") {
    e.preventDefault();
    if (Palette.isOpen()) Palette.close();
    else Palette.open();
    return;
  }
  if (mod && e.code === "Backslash") {
    e.preventDefault();
    if (e.shiftKey) toggleCalendar();
    else setSidebarCollapsed(!shell.classList.contains("sb-collapsed"));
    return;
  }
  if (e.altKey && !mod && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
    e.preventDefault();
    const list = Pages.ordered();
    const i = list.findIndex((t) => t.id === current.id);
    const n = list[(i + (e.key === "ArrowUp" ? -1 : 1) + list.length) % list.length];
    if (n) openItem(n.id);
    return;
  }
  if (e.key === "Escape") {
    document.getElementById("help").hidden = true;
    closeMenu();
  }
  if (mod && !e.shiftKey && e.key.toLowerCase() === "z" && !isEditing(document.activeElement)) {
    if (Undo.pop()) e.preventDefault();
  }
});

// ------------------------------------------------------ import / export
async function exportData() {
  const data = {};
  for (const k of Store.keys().filter((k) => k.startsWith(V2)).sort()) {
    let v = Store.get(k);
    try {
      const items = JSON.parse(v);
      if (Array.isArray(items) && items.some((it) => it && it.type === "image")) {
        for (const it of items) if (it && it.type === "image") it.src = await imageDataUrl(it.src);
        v = JSON.stringify(items);
      }
    } catch (e) {}
    data[k] = v;
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  a.download = "todocal-backup-" + keyFor(new Date()) + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function importData() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    let data;
    try {
      data = JSON.parse(await file.text());
      if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error();
    } catch (err) {
      toast("That file isn't a todocal backup (expected a .json export).", true);
      return;
    }
    if (!Object.keys(data).some((k) => k.startsWith(V2))) data = convertV1Backup(data);
    const entries = Object.entries(data).filter(([k, v]) => k.startsWith(V2) && typeof v === "string");
    if (!entries.length) {
      toast("Nothing to import in that file.", true);
      return;
    }
    const ok = await askConfirm(
      "Import " + entries.length + " saved items from " + file.name + "? Notes, days and boards in the file replace the ones here.",
      "Import"
    );
    if (!ok) return;
    toast("Importing...", false, 0);
    let failedImages = 0;
    for (const entry of entries) {
      let items;
      try { items = JSON.parse(entry[1]); } catch (err) { continue; }
      if (!Array.isArray(items)) continue;
      let changed = false;
      for (const it of items) {
        if (it && it.type === "image" && typeof it.src === "string" && it.src.startsWith("data:") && Store.fb()) {
          const url = await uploadImage(dataUrlToBlob(it.src));
          if (url) { it.src = url; changed = true; } else failedImages++;
        }
      }
      if (changed) entry[1] = JSON.stringify(items);
    }
    entries.forEach(([k, v]) => {
      if (k === V2 + "active-tab") Local.set("active-tab", v);
      else if (k === V2 + "layout-width") Local.set(LAYOUT_KEY, v);
      else if (k !== V2 + "migrated") Store.set(k, v);
    });
    await Store.flushAll();
    refreshAll();
    toast(failedImages
      ? "Imported, but " + failedImages + " image(s) couldn't be uploaded and stay inline."
      : "Imported " + file.name + ".", !!failedImages);
  };
  input.click();
}

document.getElementById("btn-import").addEventListener("click", importData);
document.getElementById("btn-export").addEventListener("click", exportData);
document.getElementById("btn-signout").addEventListener("click", signOutNow);
document.getElementById("btn-old").addEventListener("click", switchToOldVersion);

// ------------------------------------------------------- keeping in sync
// A key changed outside its editor (Undo, a move, a tick from the calendar
// or a tag view, another device): show the new text where it's on screen
function refreshKey(key, remote) {
  if (key === TABS_KEY) {
    Pages.load();
    boardViews.forEach((b, id) => {
      if (!Pages.byId(id)) { b.view.remove(); boardViews.delete(id); }
      else if (document.activeElement !== b.title) b.title.value = Pages.byId(id).name;
    });
    if ((current.kind === "page" || current.kind === "board") && !Pages.byId(current.id)) openPage("planner");
    else {
      if (current.kind === "page") {
        renderPageHead();
        applyCalForCurrent();
      }
      renderSidebar();
    }
    return;
  }
  if (key === editorKey && current.kind === "page" && !(remote && document.activeElement === editor)) {
    const top = editor.scrollTop;
    setRt(editor, Store.get(key) || "");
    editor.scrollTop = top;
  }
  if (key.startsWith(CALENDAR_KEY_PREFIX)) Calendar.updateDay(key, !remote);
  const t = Pages.byKey(key);
  if (t && t.type === "vision" && boardViews.has(t.id)) boardViews.get(t.id).api.reload();
}

function refreshAll() {
  Pages.load();
  boardViews.forEach((b, id) => { if (!Pages.byId(id)) { b.view.remove(); boardViews.delete(id); } else b.api.reload(); });
  Calendar.render();
  openItem(current.kind === "tag" ? "planner" : current.id);
}

// Tags, calendar mentions, the unfinished strip and an open tag view
// follow every change, shortly after typing pauses
const refreshDerived = debounce(() => {
  renderTags();
  Calendar.refresh();
  if (current.kind === "tag" && !tagView.contains(document.activeElement)) renderTagView();
}, 350);

// ------------------------------------------------------------------- boot
function bootApp() {
  Pages.load();
  if (Local.get("sb-collapsed") === "1") setSidebarCollapsed(true);
  Calendar.render();
  const last = Local.get("active-tab") || "planner";
  if (last.startsWith("tag:")) openTag(last.slice(4));
  else openItem(last === "vision" ? "vision-default" : last);
  if (isMobile()) mobileShow("page");
  Store.onRemoteChange((k) => refreshKey(k, true));
  Store.onChange(() => refreshDerived());
  document.getElementById("loading").hidden = true;
  refreshHighlights();
}

Store.init().then(bootApp);
