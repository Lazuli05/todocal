"use strict";
// Calendar: weeks that scroll forever both ways (more load as you near an
// edge), grid or list layout, past days dimmed, each day a text box plus
// the lines elsewhere that mention it. Above it, the unfinished strip:
// unticked checklist items from the last 30 days, one click to today.

const Calendar = (() => {
  const pane = document.getElementById("cal-pane");
  const scroller = document.getElementById("calendar");
  const monthEl = document.getElementById("cal-month");
  const unfEl = document.getElementById("unfinished");
  const wdEl = document.getElementById("cal-weekdays");
  const MODE_KEY = "cal-mode";
  const UNF_DAYS = 30;

  let first = null; // Monday of the first rendered week
  let last = null;  // Monday after the last rendered week
  const cells = new Map(); // dateKey -> { cell, box, ments }
  let lastDay = null;
  let mentionMap = new Map();
  let unfOpen = Local.get("unf-open") === "1";
  let todayKey = keyFor(today());

  // Header: ◂ Month ▸ Today | format buttons | ⏳ pick | grid/list
  const head = document.getElementById("cal-head");
  const mkBtn = (text, title, fn, cls) => {
    const b = document.createElement("button");
    b.className = cls || "btn";
    b.type = "button";
    b.textContent = text;
    b.title = title;
    b.addEventListener("click", fn);
    return b;
  };
  const prevBtn = mkBtn("◂", "Previous month", () => stepMonth(-1), "icon-btn");
  const nextBtn = mkBtn("▸", "Next month", () => stepMonth(1), "icon-btn");
  const todayBtn = mkBtn("Today", "Jump to today", () => goTo(keyFor(today()), { block: "start" }));
  const fmt = makeFmtGroup(() => lastDay, "btn", false);
  const cdBtn = mkBtn("⏳", "Add a countdown: click this, then click a day", () => setPickMode(!document.body.classList.contains("pick-mode")));
  const modeBtn = mkBtn("", "", () => setMode(pane.classList.contains("list") ? "grid" : "list"));
  modeBtn.classList.add("cal-mode-btn");

  // Zoom: how many weeks fill the calendar's height. Level 0 fits as many
  // as the default day size allows; then 4 weeks, 2 weeks, 1 week.
  const ZOOM_KEY = "cal-zoom";
  const ZOOM_WEEKS = [0, 4, 2, 1];
  const ZOOM_NAMES = ["as many weeks as fit", "4 weeks", "2 weeks", "1 week"];
  let zoomLevel = clamp(parseInt(Local.get(ZOOM_KEY), 10) || 0, 0, ZOOM_WEEKS.length - 1);
  const zoomOutBtn = mkBtn("−", "", () => setZoom(zoomLevel - 1), "icon-btn");
  const zoomInBtn = mkBtn("+", "", () => setZoom(zoomLevel + 1), "icon-btn");
  const zoomWrap = document.createElement("span");
  zoomWrap.className = "cal-zoom";
  zoomWrap.append(zoomOutBtn, zoomInBtn);
  const spacer = document.createElement("span");
  spacer.className = "cal-spacer";
  const fmtWrap = document.createElement("span");
  fmtWrap.className = "cal-fmt";
  fmtWrap.append(...fmt.all, cdBtn);
  head.prepend(prevBtn);
  head.append(nextBtn, todayBtn, spacer, fmtWrap, zoomWrap, modeBtn);

  ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].forEach((d) => {
    const s = document.createElement("span");
    s.textContent = d;
    wdEl.appendChild(s);
  });

  function setMode(mode) {
    pane.classList.toggle("list", mode === "list");
    modeBtn.textContent = mode === "list" ? "⊞" : "☰";
    modeBtn.title = mode === "list" ? "Show as a grid" : "Show as a list";
    Local.set(MODE_KEY, mode);
    if (first) applyZoom(true);
  }
  setMode(Local.get(MODE_KEY) || "grid");

  function isGrid() {
    const wk = scroller.querySelector(".week");
    return wk ? getComputedStyle(wk).display === "grid" : !pane.classList.contains("list");
  }

  function setZoom(level) {
    level = clamp(level, 0, ZOOM_WEEKS.length - 1);
    if (level === zoomLevel) return;
    zoomLevel = level;
    Local.set(ZOOM_KEY, String(level));
    applyZoom(true);
  }

  // Day height for the zoom level, from the calendar's current height.
  // keep: stay on the week that was at the top.
  let lastH = 0;
  function applyZoom(keep) {
    // (nothing to keep before the first render, e.g. behind the sign-in screen)
    const anchor = keep && scroller.clientHeight && scroller.querySelector(".week") ? visibleMonday() : null;
    pane.dataset.zoom = zoomLevel;
    const n = ZOOM_WEEKS[zoomLevel];
    if (n && scroller.clientHeight) {
      const grid = isGrid();
      const rows = grid ? n : n * 7;
      const gap = grid ? 6 : 4;
      const h = Math.floor((scroller.clientHeight - 10 - rows * gap) / rows);
      scroller.style.setProperty("--day-h", Math.max(grid ? 92 : 38, h) + "px");
    } else {
      scroller.style.removeProperty("--day-h");
    }
    lastH = scroller.clientHeight;
    zoomOutBtn.disabled = zoomLevel === 0;
    zoomInBtn.disabled = zoomLevel === ZOOM_WEEKS.length - 1;
    zoomOutBtn.title = zoomLevel === 0 ? "Zoomed all the way out" : "Zoom out: show " + ZOOM_NAMES[zoomLevel - 1];
    zoomInBtn.title = zoomLevel === ZOOM_WEEKS.length - 1 ? "Zoomed all the way in (1 week)" : "Zoom in: show " + ZOOM_NAMES[zoomLevel + 1];
    if (anchor) goTo(keyFor(anchor), { block: "start", instant: true });
  }

  function makeCell(date) {
    const k = keyFor(date);
    const cell = document.createElement("div");
    cell.className = "day";
    if (k === todayKey) cell.classList.add("today");
    else if (k < todayKey) cell.classList.add("past");
    if (date.getDay() === 0 || date.getDay() === 6) cell.classList.add("weekend");
    cell.dataset.date = k;

    const label = document.createElement("div");
    label.className = "label";
    const wd = document.createElement("span");
    wd.className = "wd";
    wd.textContent = DOW_SHORT[date.getDay()];
    const dn = document.createElement("span");
    dn.className = "dn";
    dn.textContent = (date.getDate() === 1 ? MONTH_SHORT[date.getMonth()] + " " : "") + date.getDate();
    label.append(wd, dn);
    if (k === todayKey) {
      const tb = document.createElement("span");
      tb.className = "today-badge";
      tb.textContent = "today";
      label.append(tb);
    }

    const body = document.createElement("div");
    body.className = "body";
    const box = document.createElement("div");
    box.dataset.key = CALENDAR_KEY_PREFIX + k;
    box.dataset.placeholder = k === todayKey ? "What's on today?" : "";
    wireRichText(box, (html) => {
      if (html) Store.set(box.dataset.key, html);
      else Store.remove(box.dataset.key);
    });
    setRt(box, Store.get(box.dataset.key) || "");
    box.addEventListener("focus", () => { lastDay = box; });
    const ments = document.createElement("div");
    ments.className = "ments";
    body.append(ments, box);
    cell.append(label, body);
    cells.set(k, { cell, box, ments });
    renderMents(k);
    return cell;
  }

  function makeWeek(monday) {
    const frag = document.createDocumentFragment();
    const days = [...Array(7)].map((_, i) => addDays(monday, i));
    const firstOfMonth = days.find((d) => d.getDate() === 1);
    if (firstOfMonth) {
      const sep = document.createElement("div");
      sep.className = "month-sep";
      sep.textContent = MONTH_LONG[firstOfMonth.getMonth()] + " " + firstOfMonth.getFullYear();
      frag.appendChild(sep);
    }
    const wk = document.createElement("div");
    wk.className = "week";
    wk.dataset.monday = keyFor(monday);
    days.forEach((d) => wk.appendChild(makeCell(d)));
    frag.appendChild(wk);
    return frag;
  }

  function appendWeeks(n) {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < n; i++) {
      frag.appendChild(makeWeek(last));
      last = addDays(last, 7);
    }
    scroller.appendChild(frag);
  }

  function prependWeeks(n) {
    const frag = document.createDocumentFragment();
    const from = addDays(first, -7 * n);
    for (let i = 0; i < n; i++) frag.appendChild(makeWeek(addDays(from, 7 * i)));
    const before = scroller.scrollHeight;
    const top = scroller.scrollTop;
    scroller.prepend(frag);
    first = from;
    scroller.scrollTop = top + (scroller.scrollHeight - before);
  }

  function render() {
    scroller.innerHTML = "";
    cells.clear();
    lastDay = null;
    todayKey = keyFor(today());
    mentionMap = Index.mentionMap();
    first = addDays(getMondayOfWeek(today()), -7 * 6);
    last = first;
    appendWeeks(6 + 16);
    renderUnfinished();
    applyZoom(false);
    goTo(todayKey, { block: "start", instant: true });
  }

  // A jump asked for while the calendar is hidden (no layout yet) runs
  // once it's on screen
  let pending = null;
  new ResizeObserver(() => {
    if (scroller.clientHeight && scroller.clientHeight !== lastH) applyZoom(!pending);
    if (pending && scroller.clientHeight) {
      const p = pending;
      pending = null;
      goTo(p.k, p.opts);
    }
  }).observe(scroller);

  // Load more weeks near either edge; keep the month label current
  scroller.addEventListener("scroll", () => {
    if (scroller.scrollTop < 500) prependWeeks(8);
    else if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 600) appendWeeks(8);
    updateMonthLabel();
  }, { passive: true });

  function visibleMonday() {
    const top = scroller.scrollTop + scroller.offsetTop;
    for (const wk of scroller.querySelectorAll(".week")) {
      if (wk.offsetTop + wk.offsetHeight > top + 30) return parseKey(wk.dataset.monday);
    }
    return getMondayOfWeek(today());
  }

  function updateMonthLabel() {
    const thu = addDays(visibleMonday(), 3);
    monthEl.textContent = MONTH_LONG[thu.getMonth()] + " " + thu.getFullYear();
  }

  function stepMonth(dir) {
    const thu = addDays(visibleMonday(), 3);
    const target = new Date(thu.getFullYear(), thu.getMonth() + dir, 1);
    goTo(keyFor(target), { block: "start" });
  }

  // Scroll a day into view (loading weeks as needed); optionally focus or flash it
  function goTo(k, opts) {
    opts = opts || {};
    if (opts.reveal && typeof revealCalendar === "function") revealCalendar();
    const d = parseKey(k);
    while (d < first) prependWeeks(8);
    while (d >= last) appendWeeks(8);
    const c = cells.get(k);
    if (!c) return;
    if (!scroller.clientHeight) {
      pending = { k, opts: Object.assign({}, opts, { instant: true }) };
      return;
    }
    // In the grid, "start" shows the day's whole week; in a list, the day itself
    const grid = getComputedStyle(c.cell.parentNode).display === "grid";
    if (!grid && opts.block === "start") opts = Object.assign({}, opts, { block: "day-start" });
    const target = opts.block === "start" ? c.cell.closest(".week") : c.cell;
    const sep = target.previousElementSibling;
    const top = (sep && sep.classList.contains("month-sep") && opts.block === "start" ? sep : target).offsetTop - scroller.offsetTop;
    const y = opts.block === "start" || opts.block === "day-start"
      ? top - 4
      : top - scroller.clientHeight / 2 + c.cell.offsetHeight / 2;
    scroller.scrollTo({ top: Math.max(0, y), behavior: opts.instant ? "auto" : "smooth" });
    if (opts.flash) setTimeout(() => flashEl(c.cell), opts.instant ? 0 : 300);
    if (opts.focus) {
      c.box.focus();
      const r = document.createRange();
      r.selectNodeContents(c.box);
      r.collapse(false);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
    }
    setTimeout(updateMonthLabel, opts.instant ? 0 : 400);
  }

  function lineIcon(l) {
    return l.check ? (l.done ? "☑" : "☐") : "↗";
  }

  // Lines from pages, boards and other days that carry this date
  function renderMents(k) {
    const c = cells.get(k);
    if (!c) return;
    const lines = mentionMap.get(k) || [];
    c.ments.innerHTML = "";
    lines.forEach((l) => {
      const src = Index.source(l.key);
      const row = document.createElement("div");
      row.className = "ment" + (l.done ? " done" : "");
      const icon = document.createElement("span");
      icon.className = "ment-icon";
      icon.textContent = lineIcon(l);
      if (l.check && src && src.kind !== "board") {
        icon.classList.add("tick");
        icon.title = l.done ? "Untick" : "Tick off";
        icon.addEventListener("click", (e) => {
          e.stopPropagation();
          toggleLineDone(l);
        });
      }
      const text = document.createElement("span");
      text.className = "ment-text";
      text.textContent = l.plain || l.text;
      const from = document.createElement("span");
      from.className = "ment-src";
      from.textContent = src ? src.name : "";
      row.append(icon, text, from);
      row.title = (l.plain || l.text) + "  (" + (src ? src.name : "") + "). Click to open.";
      row.addEventListener("click", () => openLine(l));
      c.ments.appendChild(row);
    });
  }

  // Unfinished: unticked checklist items on past days (last 30)
  function collectUnfinished() {
    const t = keyFor(today());
    const min = keyFor(addDays(today(), -UNF_DAYS));
    const out = [];
    Store.keys()
      .filter((k) => k.startsWith(CALENDAR_KEY_PREFIX))
      .map((k) => k.slice(CALENDAR_KEY_PREFIX.length))
      .filter((d) => CD_DATE_RE.test(d) && d < t && d >= min)
      .sort()
      .forEach((d) => {
        Index.get(CALENDAR_KEY_PREFIX + d).forEach((l) => {
          if (l.check && !l.done && l.text && l.li !== undefined) out.push(Object.assign({ date: d }, l));
        });
      });
    return out;
  }

  function renderUnfinished() {
    const items = collectUnfinished();
    unfEl.hidden = !items.length;
    unfEl.innerHTML = "";
    if (!items.length) return;
    const headRow = document.createElement("div");
    headRow.className = "unf-head";
    const tog = mkBtn((unfOpen ? "▾ " : "▸ ") + items.length + " unfinished from past days", "Show or hide them", () => {
      unfOpen = !unfOpen;
      Local.set("unf-open", unfOpen ? "1" : "0");
      renderUnfinished();
    }, "unf-toggle");
    const move = mkBtn("Move all to today", "Move these items to today's list", () => moveToToday(items));
    headRow.append(tog, move);
    unfEl.appendChild(headRow);
    if (!unfOpen) return;
    const list = document.createElement("div");
    list.className = "unf-list";
    items.forEach((l) => {
      const row = document.createElement("div");
      row.className = "unf-row";
      const box = document.createElement("span");
      box.className = "unf-box";
      box.title = "Tick off";
      box.addEventListener("click", () => toggleLineDone(l));
      const text = document.createElement("span");
      text.className = "unf-text";
      text.textContent = l.text;
      text.title = "Show this day";
      text.addEventListener("click", () => goTo(l.date, { flash: true }));
      const date = document.createElement("span");
      date.className = "unf-date";
      date.textContent = relDay(l.date);
      const one = mkBtn("→", "Move to today", () => moveToToday([l]), "icon-btn");
      row.append(box, text, date, one);
      list.appendChild(row);
    });
    unfEl.appendChild(list);
  }

  function moveToToday(lines) {
    const tk = CALENDAR_KEY_PREFIX + keyFor(today());
    const byKey = new Map();
    lines.forEach((l) => {
      if (!byKey.has(l.key)) byKey.set(l.key, []);
      byKey.get(l.key).push(l);
    });
    const prev = new Map([[tk, Store.get(tk)]]);
    const moved = [];
    byKey.forEach((ls, key) => {
      prev.set(key, Store.get(key));
      mutateKey(key, (root) => {
        const lis = root.querySelectorAll("li");
        const pick = ls.map((l) => lis[l.li]).filter(Boolean);
        pick.forEach((li) => {
          const c = li.cloneNode(true);
          c.querySelectorAll("ul,ol").forEach((u) => u.remove());
          moved.push(c.innerHTML);
          li.remove();
        });
        root.querySelectorAll("ul,ol").forEach((u) => { if (!u.querySelector("li")) u.remove(); });
        return pick.length > 0;
      });
    });
    if (!moved.length) return;
    mutateKey(tk, (root) => {
      let ul = root.lastElementChild;
      if (!(ul && ul.matches("ul.checklist"))) {
        ul = document.createElement("ul");
        ul.className = "checklist";
        root.appendChild(ul);
      }
      moved.forEach((h) => ul.insertAdjacentHTML("beforeend", "<li>" + h + "</li>"));
      return true;
    });
    Undo.push("Moved " + moved.length + (moved.length === 1 ? " item" : " items") + " to today.", () => {
      prev.forEach((v, k) => {
        if (v == null) Store.remove(k);
        else Store.set(k, v);
        refreshKey(k);
      });
    });
    goTo(keyFor(today()), { flash: true });
  }

  // Countdown pick mode: the ⏳ button lights up every day; the next click
  // on a day drops a countdown to it at the end of that day's notes
  function setPickMode(on) {
    document.body.classList.toggle("pick-mode", on);
    cdBtn.classList.toggle("on", on);
  }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") setPickMode(false); });
  scroller.addEventListener("click", (e) => {
    if (!document.body.classList.contains("pick-mode")) return;
    const cell = e.target.closest(".day");
    if (!cell) return;
    e.preventDefault();
    setPickMode(false);
    const c = cells.get(cell.dataset.date);
    if (!c) return;
    const token = cdHtml(cell.dataset.date, "");
    if (c.box.textContent.trim() || c.box.querySelector(".cd,.dt")) c.box.insertAdjacentHTML("beforeend", "<div>" + token + " </div>");
    else c.box.innerHTML = token + " ";
    fire(c.box);
  }, true);

  // A saved day changed elsewhere: update its box unless it's being typed in
  function updateDay(key, force) {
    const k = key.slice(CALENDAR_KEY_PREFIX.length);
    const c = cells.get(k);
    if (!c) return;
    if (!force && document.activeElement === c.box) return;
    setRt(c.box, Store.get(key) || "");
  }

  // Mentions and the unfinished strip, after content changed
  function refresh() {
    mentionMap = Index.mentionMap();
    cells.forEach((_, k) => renderMents(k));
    renderUnfinished();
  }

  // Midnight: re-render so "today" moves
  setInterval(() => {
    if (keyFor(today()) !== todayKey) render();
  }, 60000);

  return {
    render, refresh, goTo, updateDay,
    shown: () => applyZoom(false),
    zoom: (d) => setZoom(zoomLevel + d),
    getLastDay: () => lastDay,
    toggleMode: () => setMode(pane.classList.contains("list") ? "grid" : "list")
  };
})();
