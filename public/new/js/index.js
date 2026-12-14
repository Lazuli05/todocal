"use strict";
// Content index: every page, calendar day and board text box split into
// lines, with the dates (chips) and #tags on each. Powers the calendar's
// "mentioned here" lines, the unfinished strip, tag views and search.
// Lines are cached per key and re-parsed only when that key's text changes.

const Index = (() => {
  const cache = new Map(); // key -> { raw, lines }
  const tpl = document.createElement("template");

  // Split saved HTML into lines. Each line: { text, plain, dates, tags,
  // check, done, blk (index of its block in BLOCK_SEL order), li (index of
  // its <li>) }
  function extractLines(root) {
    const lines = [];
    let cur = null;
    let blk = -1, liCount = -1;
    const flush = () => {
      if (cur && (cur.text.trim() || cur.dates.length)) lines.push(cur);
      cur = null;
    };
    const ensure = (ctx) => cur || (cur = {
      text: "", plain: "", dates: [], check: !!ctx.check, done: !!ctx.done, li: ctx.li, blk: ctx.blk, heading: !!ctx.heading, struck: false
    });
    function walk(node, ctx) {
      for (const n of node.childNodes) {
        if (n.nodeType === 3) {
          const c = ensure(ctx);
          c.text += n.data;
          c.plain += n.data;
          if (ctx.struck && n.data.trim()) c.struck = true;
        } else if (n.nodeType === 1) {
          const t = n.tagName;
          if (n.hasAttribute("data-dt") || n.hasAttribute("data-cd")) {
            const date = n.getAttribute("data-date") || "";
            if (CD_DATE_RE.test(date)) {
              const c = ensure(ctx);
              c.dates.push({ date, cd: n.hasAttribute("data-cd") });
              c.text += chipLabel(n);
            }
            continue;
          }
          if (t === "BR") { flush(); continue; }
          if (BLOCK_RE.test(t)) {
            flush();
            blk++;
            const sub = Object.assign({}, ctx, { blk });
            if (t === "LI") {
              liCount++;
              sub.li = liCount;
              sub.check = !!(n.parentNode && n.parentNode.classList && n.parentNode.classList.contains("checklist"));
              sub.done = n.classList.contains("done");
            } else if (t !== "UL" && t !== "OL" && ctx.li !== undefined && node.tagName !== "LI") {
              // a block nested deeper than the item no longer belongs to it
            }
            if (/^H[1-3]$/.test(t)) sub.heading = true;
            walk(n, sub);
            flush();
          } else {
            const struck = /^(S|STRIKE|DEL)$/.test(t) || /line-through/.test(n.getAttribute("style") || "");
            walk(n, struck ? Object.assign({}, ctx, { struck: true }) : ctx);
          }
        }
      }
    }
    walk(root, {});
    flush();
    lines.forEach((l) => {
      l.text = l.text.replace(/[ \s]+/g, " ").trim();
      l.plain = l.plain.replace(/[ \s]+/g, " ").trim();
      if (l.text.startsWith("✅")) l.done = true;
      if (l.struck && !l.check) l.done = true;
      l.tags = [...l.text.matchAll(TAG_RE)].map((m) => m[2].toLowerCase());
    });
    return lines;
  }

  function linesFromHtml(html) {
    tpl.innerHTML = html || "";
    return extractLines(tpl.content);
  }

  // What a key holds: a calendar day, a page or a board (or nothing indexed)
  function source(key) {
    if (key.startsWith(CALENDAR_KEY_PREFIX)) {
      const date = key.slice(CALENDAR_KEY_PREFIX.length);
      if (!CD_DATE_RE.test(date)) return null;
      return { kind: "day", date, name: fmtDay(date) };
    }
    const tab = Pages.byKey(key);
    if (!tab) return null;
    return { kind: tab.type === "vision" ? "board" : "page", id: tab.id, name: tab.name };
  }

  function get(key) {
    const raw = Store.get(key);
    if (raw == null) return [];
    const c = cache.get(key);
    if (c && c.raw === raw) return c.lines;
    const src = source(key);
    let lines = [];
    if (src && src.kind === "board") {
      try {
        (JSON.parse(raw) || []).forEach((it) => {
          if (it && it.type === "text") {
            linesFromHtml(it.html || "").forEach((l) => {
              l.item = it.id;
              lines.push(l);
            });
          }
        });
      } catch (e) {}
    } else if (src) {
      lines = linesFromHtml(raw);
    }
    lines.forEach((l) => { l.key = key; });
    cache.set(key, { raw, lines });
    return lines;
  }

  function indexedKeys() {
    return Store.keys().filter((k) => source(k));
  }

  function allLines() {
    const out = [];
    indexedKeys().forEach((k) => get(k).forEach((l) => out.push(l)));
    return out;
  }

  // date -> lines elsewhere that carry a chip for that date
  function mentionMap() {
    const map = new Map();
    allLines().forEach((l) => {
      const seen = new Set();
      l.dates.forEach((d) => {
        if (seen.has(d.date) || l.key === CALENDAR_KEY_PREFIX + d.date) return;
        seen.add(d.date);
        if (!map.has(d.date)) map.set(d.date, []);
        map.get(d.date).push(l);
      });
    });
    return map;
  }

  function tags() {
    const counts = new Map();
    allLines().forEach((l) => new Set(l.tags).forEach((t) => counts.set(t, (counts.get(t) || 0) + 1)));
    return counts;
  }

  function linesWithTag(tag) {
    return allLines().filter((l) => l.tags.includes(tag));
  }

  function search(q, limit) {
    const ql = q.toLowerCase();
    const out = [];
    for (const l of allLines()) {
      if (l.text.toLowerCase().includes(ql)) {
        out.push(l);
        if (out.length >= (limit || 40)) break;
      }
    }
    return out;
  }

  return { get, source, allLines, mentionMap, tags, linesWithTag, search, linesFromHtml };
})();

// Change saved content outside its editor: fn(root) edits a parsed copy
// and returns true when it changed something
function mutateKey(key, fn) {
  const t = document.createElement("template");
  t.innerHTML = Store.get(key) || "";
  if (!fn(t.content)) return false;
  const html = t.innerHTML;
  if (html.trim()) Store.set(key, html);
  else Store.remove(key);
  if (typeof refreshKey === "function") refreshKey(key);
  return true;
}

// Tick or untick a checklist line wherever it lives (page or day)
function toggleLineDone(line) {
  if (line.li === undefined) return;
  const src = Index.source(line.key);
  if (!src || src.kind === "board") return;
  mutateKey(line.key, (root) => {
    const li = root.querySelectorAll("li")[line.li];
    if (!li) return false;
    li.classList.toggle("done");
    if (!li.className) li.removeAttribute("class");
    return true;
  });
}
