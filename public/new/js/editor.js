"use strict";
// Rich text. Every text area (a page, a calendar day, a board text box) is a
// contenteditable ".rt" wired by wireRichText. Structure comes from what you
// type: "- " bullets, "[] " checkboxes, "# " headings, "---" dividers,
// "@fri" date chips, "#tag" tags. Nothing needs setting up.

try {
  document.execCommand("defaultParagraphSeparator", false, "div");
  document.execCommand("styleWithCSS", false, false);
} catch (e) {}

const BLOCK_RE = /^(DIV|P|LI|UL|OL|H1|H2|H3|HR|BLOCKQUOTE)$/;
const BLOCK_SEL = "div,p,li,ul,ol,h1,h2,h3,hr,blockquote";
const TAG_RE = /(^|[^\w&#\/])#([A-Za-z][\w-]{0,40})/g;
const URL_RE = /\bhttps?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]'"]/g;

function fire(el) {
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

// A box's HTML for saving: fold markers are view state, not content
function serialize(el) {
  return el.innerHTML.replace(/ data-fh=""/g, "");
}

// Put saved HTML into a box (and re-apply heading folds)
function setRt(el, html) {
  el.innerHTML = html || "";
  applyFolds(el);
  updateChips(el);
  scheduleHighlights();
}

function wireRichText(el, onChange) {
  el.classList.add("rt");
  el.contentEditable = "true";
  el.spellcheck = false;

  el.addEventListener("mousedown", (e) => {
    // Ctrl/Cmd+click a #tag or a link
    if ((e.ctrlKey || e.metaKey) && e.button === 0) {
      const hit = hitAtPoint(e.clientX, e.clientY);
      if (hit) {
        e.preventDefault();
        if (hit.type === "tag") openTag(hit.value);
        else window.open(hit.value, "_blank", "noopener");
        return;
      }
    }
    const li = checklistItemAt(el, e);
    if (li) {
      // Toggle without moving the caret
      e.preventDefault();
      li.classList.toggle("done");
      if (!li.className) li.removeAttribute("class");
      fire(el);
      return;
    }
    const h = headingGutterAt(el, e);
    if (h) {
      e.preventDefault();
      toggleFold(el, h);
    }
  });

  el.addEventListener("keydown", (e) => onEditorKey(e, el));

  el.addEventListener("input", (e) => {
    if (e.inputType === "insertParagraph") {
      // Enter on a checked item copies its "done" class into the new, empty item
      const sel = window.getSelection();
      const li = sel.rangeCount && closestIn(sel.anchorNode, "LI", el);
      if (li && li.classList.contains("done") && !li.textContent.trim()) {
        li.classList.remove("done");
        if (!li.className) li.removeAttribute("class");
      }
      clearNewLineFormat(el, sel);
    }
    if (e.inputType === "insertText") autoFormat(el, e.data);
    // A box emptied by deleting leaves a stray <br>; clear it so the placeholder shows
    if (el.innerHTML === "<br>") el.innerHTML = "";
    applyFolds(el);
    DateAC.check(el);
    scheduleHighlights();
    onChange(serialize(el));
  });

  el.addEventListener("blur", () => setTimeout(() => {
    if (document.activeElement !== el) DateAC.close();
  }, 0));

  el.addEventListener("paste", (e) => {
    // Images are handled by the board's paste listener; never paste outside HTML
    e.preventDefault();
    // Copied date chips and countdowns come back as chips, not plain text
    const html = e.clipboardData ? e.clipboardData.getData("text/html") : "";
    if (html.indexOf("data-cd") !== -1 || html.indexOf("data-dt") !== -1) {
      const out = chipPasteHtml(html);
      if (out) {
        document.execCommand("insertHTML", false, out + (/<\/span>$/.test(out) ? "&nbsp;" : ""));
        return;
      }
    }
    const text = e.clipboardData ? e.clipboardData.getData("text/plain") : "";
    if (text) document.execCommand("insertText", false, text);
  });
}

// Keys inside a box
function onEditorKey(e, el) {
  if (DateAC.handleKey(e)) return;
  if (e.key === "Tab" && !e.ctrlKey && !e.altKey && !e.metaKey) {
    e.preventDefault();
    const sel = window.getSelection();
    if (sel.rangeCount && closestIn(sel.anchorNode, "LI", el)) {
      // Indent / outdent the list item
      document.execCommand(e.shiftKey ? "outdent" : "indent", false, null);
      el.querySelectorAll("ul.checklist ul:not(.checklist)").forEach((u) => u.classList.add("checklist"));
      fire(el);
    } else if (!e.shiftKey) {
      document.execCommand("insertText", false, "\t");
    }
  }
}

// Markdown-style shortcuts at the start of a line
function autoFormat(el, data) {
  const sel = window.getSelection();
  if (!sel.rangeCount || !sel.isCollapsed) return;
  const node = sel.anchorNode;
  if (!node || node.nodeType !== 3) return;
  const off = sel.anchorOffset;
  const before = node.data.slice(0, off);
  const line = lineAt(el, node, off);
  if (line.firstText !== node) return;

  const caretTo = (n, o) => {
    const r = document.createRange();
    r.setStart(n, o);
    r.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r);
  };

  const inHeading = /^H[1-3]$/.test(line.block.tagName);
  const li = closestIn(node, "LI", el);

  if (data === " ") {
    const m = before.match(/^(-|\*|\[ ?\]|\[x\]|#{1,3})[  ]$/i);
    if (!m || inHeading) return;
    const tok = m[1].toLowerCase();
    let action = null;
    if (tok === "-" || tok === "*") action = li ? null : "ul";
    else if (tok[0] === "[") {
      if (!li) action = "check";
      else if (!li.parentNode.classList.contains("checklist")) action = "toChecklist";
      else if (tok === "[x]") action = "done";
    } else if (!li) action = tok.length === 1 ? "h2" : "h3";
    if (!action) return;

    node.deleteData(0, off);
    if (action === "toChecklist" || action === "done") {
      if (action === "toChecklist") li.parentNode.classList.add("checklist");
      if (tok === "[x]") li.classList.add("done");
      caretTo(node, 0);
      return;
    }
    let wrapper, inner;
    if (action === "h2" || action === "h3") {
      wrapper = inner = document.createElement(action);
    } else {
      wrapper = document.createElement("ul");
      if (action === "check") wrapper.className = "checklist";
      inner = document.createElement("li");
      if (tok === "[x]") inner.className = "done";
      wrapper.appendChild(inner);
    }
    wrapLine(el, line, wrapper, inner);
    // Join the list above when it's the same kind
    const prev = wrapper.previousElementSibling;
    if (wrapper.tagName === "UL" && prev && prev.tagName === "UL" &&
        prev.classList.contains("checklist") === wrapper.classList.contains("checklist")) {
      prev.appendChild(inner);
      wrapper.remove();
    }
    if (node.isConnected && node.data.length) caretTo(node, 0);
    else caretTo(inner, 0);
  } else if (data === "-" && before === "---" && !li && !inHeading) {
    node.deleteData(0, 3);
    const hr = document.createElement("hr");
    const next = document.createElement("div");
    next.innerHTML = "<br>";
    const holder = document.createElement("div");
    wrapLine(el, line, holder, holder);
    holder.replaceWith(hr, next);
    caretTo(next, 0);
  }
}

// Moves a line's content into `inner` and puts `wrapper` where the line was
function wrapLine(el, line, wrapper, inner) {
  if (line.block !== el) {
    while (line.block.firstChild) inner.appendChild(line.block.firstChild);
    line.block.replaceWith(wrapper);
  } else {
    let n = line.start;
    const anchor = document.createTextNode("");
    if (n) el.insertBefore(anchor, n);
    else el.appendChild(anchor);
    while (n && !isLineBreak(n)) {
      const nx = n.nextSibling;
      inner.appendChild(n);
      n = nx;
    }
    if (n && n.tagName === "BR") n.remove();
    anchor.replaceWith(wrapper);
  }
  const last = inner.lastChild;
  if (last && last.nodeType === 1 && last.tagName === "BR" && inner.textContent) last.remove();
  if (!inner.textContent && !inner.querySelector("br,.cd,.dt")) inner.appendChild(document.createElement("br"));
}

// Enter carries bold/strikethrough into the new line (as an empty <b> or
// <strike> around the caret); strip it so a new line starts plain
function clearNewLineFormat(root, sel) {
  if (!sel.rangeCount || !sel.isCollapsed) return;
  let block = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentNode;
  while (block && block !== root && !/^(DIV|P|LI|H1|H2|H3)$/.test(block.tagName)) block = block.parentNode;
  if (!block || block === root || block.textContent.length) return;
  if (block.querySelector("ul, ol")) return;
  // A new line after a heading starts as a plain line, not another heading
  if (/^H[1-3]$/.test(block.tagName)) {
    const div = document.createElement("div");
    div.innerHTML = "<br>";
    block.replaceWith(div);
    block = div;
  } else {
    block.innerHTML = "<br>";
  }
  const r = document.createRange();
  r.setStart(block, 0);
  r.collapse(true);
  sel.removeAllRanges();
  sel.addRange(r);
  // Chrome also keeps a pending "typing style"; turn it off
  ["bold", "strikeThrough", "italic", "underline"].forEach((c) => {
    if (document.queryCommandState(c)) document.execCommand(c, false, null);
  });
}

// Runs a formatting command on a rich-text box. If the selection isn't in
// the box, the box is focused and the command applies to all of it
// (wholeIfOutside) or to the end of it.
function runFormat(target, cmd, wholeIfOutside) {
  if (!target || !target.isConnected) return;
  const sel = window.getSelection();
  const inside = document.activeElement === target && sel.rangeCount > 0 && target.contains(sel.anchorNode);
  if (!inside) {
    target.focus();
    const range = document.createRange();
    range.selectNodeContents(target);
    if (!wholeIfOutside) range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  }
  if (cmd === "checklist") toggleChecklist(target, sel);
  else if (cmd === "strikeThrough" && inside && sel.isCollapsed) strikeLine(target, sel);
  else if (cmd === "insertUnorderedList") toggleList(target, sel);
  else if (cmd === "heading") toggleHeading(target, sel);
  else if (cmd === "date") document.execCommand("insertText", false, (inside && /\S$/.test(textBeforeCaret(sel)) ? " " : "") + "@");
  else document.execCommand(cmd, false, null);
}

function textBeforeCaret(sel) {
  const n = sel.anchorNode;
  return n && n.nodeType === 3 ? n.data.slice(0, sel.anchorOffset) : "";
}

function toggleHeading(target, sel) {
  const h = sel.rangeCount && (closestIn(sel.anchorNode, "H2", target) || closestIn(sel.anchorNode, "H3", target));
  if (closestIn(sel.anchorNode, "LI", target)) {
    toast("Headings go on their own line, outside a list.", true, 3000);
    return;
  }
  document.execCommand("formatBlock", false, h ? "<div>" : "<h2>");
  fire(target);
}

// Strikethrough with just a caret: strike (or unstrike) the caret's whole line
function strikeLine(target, sel) {
  const line = lineAt(target, sel.anchorNode, sel.anchorOffset);
  if (!line.firstText) {
    document.execCommand("strikeThrough", false, null);
    return;
  }
  markSelection(sel);
  const r = document.createRange();
  if (line.block !== target) {
    r.selectNodeContents(line.block);
  } else {
    let last = line.start;
    while (last.nextSibling && !isLineBreak(last.nextSibling)) last = last.nextSibling;
    r.setStartBefore(line.start);
    r.setEndAfter(last);
  }

  const texts = [];
  const walker = document.createTreeWalker(r.commonAncestorContainer, NodeFilter.SHOW_TEXT);
  for (let n; (n = walker.nextNode());) {
    if (!r.intersectsNode(n) || !n.data.replace(/[]/g, "").trim()) continue;
    const list = closestIn(n.parentNode, "UL", target);
    if (list && line.block.contains(list) && list !== line.block) continue;
    texts.push(n);
  }

  // Already struck through: take it off
  const struck = texts.map((t) => struckAncestors(t, target));
  if (texts.length && struck.every((a) => a.length)) {
    const els = new Set(struck.flat());
    const whole = [...els].every((el) => {
      const er = document.createRange();
      er.selectNode(el);
      return r.compareBoundaryPoints(Range.START_TO_START, er) <= 0 &&
        r.compareBoundaryPoints(Range.END_TO_END, er) >= 0;
    });
    if (whole) {
      els.forEach((el) => {
        if (/^(S|STRIKE|DEL)$/.test(el.tagName)) {
          el.replaceWith(...el.childNodes);
        } else {
          el.style.textDecoration = "";
          el.style.textDecorationLine = "";
          if (!el.getAttribute("style")) el.removeAttribute("style");
          if (el.tagName === "SPAN" && !el.attributes.length) el.replaceWith(...el.childNodes);
        }
      });
      restoreMarkedSelection(target);
      target.normalize();
      fire(target);
      return;
    }
  }

  sel.removeAllRanges();
  sel.addRange(r);
  document.execCommand("strikeThrough", false, null);
  restoreMarkedSelection(target);
  fire(target);
}

function struckAncestors(node, root) {
  const out = [];
  for (let n = node.parentNode; n && n !== root; n = n.parentNode) {
    if (/^(S|STRIKE|DEL)$/.test(n.tagName) ||
        /line-through/.test((n.style && (n.style.textDecorationLine || n.style.textDecoration)) || "")) out.push(n);
  }
  return out;
}

// Chrome's list command can drop the caret at the start of the line, so
// mark the selection with placeholder characters and restore it from them
function toggleList(target, sel) {
  const marked = sel.isCollapsed && markSelection(sel);
  document.execCommand("insertUnorderedList", false, null);
  if (marked) {
    restoreMarkedSelection(target);
    fire(target);
  }
}

// Checklist: plain lines become a checklist, a bullet list gains
// checkboxes, and a checklist goes back to plain lines
function toggleChecklist(target, sel) {
  const ul = sel.rangeCount ? closestIn(sel.anchorNode, "UL", target) : null;
  if (ul && ul.classList.contains("checklist")) {
    toggleList(target, sel);
    return;
  }
  if (!ul) toggleList(target, sel);
  target.querySelectorAll("ul").forEach((u) => {
    if (sel.containsNode(u, true)) u.classList.add("checklist");
  });
  fire(target);
}

// Ctrl+Enter: tick or untick the current checklist item (or make the line one)
function toggleDoneAtCaret(target) {
  const sel = window.getSelection();
  const li = sel.rangeCount && closestIn(sel.anchorNode, "LI", target);
  const ul = li && li.parentNode;
  if (li && ul && ul.classList.contains("checklist")) {
    li.classList.toggle("done");
    if (!li.className) li.removeAttribute("class");
    fire(target);
  } else {
    runFormat(target, "checklist", false);
  }
}

function closestIn(node, tag, root) {
  let n = node && (node.nodeType === 1 ? node : node.parentNode);
  while (n && n !== root) {
    if (n.tagName === tag) return n;
    n = n.parentNode;
  }
  return null;
}

// The checklist item whose checkbox (left of its text) a click landed on
function checklistItemAt(root, e) {
  const ul = e.target.closest && e.target.closest("ul.checklist");
  if (!ul || !root.contains(ul)) return null;
  const li = [...ul.children].find((c) => {
    const r = c.getBoundingClientRect();
    return c.tagName === "LI" && e.clientY >= r.top && e.clientY < r.bottom;
  });
  if (!li) return null;
  const r = li.getBoundingClientRect();
  const lineH = parseFloat(getComputedStyle(li).lineHeight) || 20;
  return e.clientX < r.left && e.clientY < r.top + lineH ? li : null;
}

// Folding. A heading with class "folded" hides everything after it up to
// the next heading of the same or higher level; a list item with class
// "folded" hides its sub-list. Ctrl+. or a click left of a heading.
function headingGutterAt(root, e) {
  const h = e.target.closest && e.target.closest("h1,h2,h3");
  if (!h || !root.contains(h)) return null;
  return e.clientX < h.getBoundingClientRect().left ? h : null;
}

function applyFolds(root) {
  let hideLevel = 0;
  for (const c of root.children) {
    const m = /^H([1-3])$/.exec(c.tagName);
    const lvl = m ? +m[1] : 0;
    if (lvl && (!hideLevel || lvl <= hideLevel)) {
      hideLevel = 0;
      if (c.hasAttribute("data-fh")) c.removeAttribute("data-fh");
      if (c.classList.contains("folded")) hideLevel = lvl;
      continue;
    }
    const hide = !!hideLevel;
    if (hide !== c.hasAttribute("data-fh")) c.toggleAttribute("data-fh", hide);
  }
}

function toggleFold(root, el) {
  el.classList.toggle("folded");
  if (!el.className) el.removeAttribute("class");
  applyFolds(root);
  fire(root);
}

function foldAtCaret(root) {
  const sel = window.getSelection();
  if (!sel.rangeCount) return;
  const li = closestIn(sel.anchorNode, "LI", root);
  if (li && (li.querySelector("ul,ol") || (li.nextElementSibling && /^(UL|OL)$/.test(li.nextElementSibling.tagName)))) {
    toggleFold(root, li);
    return;
  }
  // The heading the caret is in, or the one above it
  let n = sel.anchorNode;
  while (n && n.parentNode !== root) n = n.parentNode;
  while (n && !(n.nodeType === 1 && /^H[1-3]$/.test(n.tagName))) n = n.previousSibling;
  if (n) toggleFold(root, n);
}

const SEL_START = "";
const SEL_END = "";

function markSelection(sel) {
  if (!sel.rangeCount) return false;
  const r = sel.getRangeAt(0);
  const end = r.cloneRange();
  end.collapse(false);
  end.insertNode(document.createTextNode(SEL_END));
  r.insertNode(document.createTextNode(SEL_START));
  return true;
}

function restoreMarkedSelection(root) {
  const found = {};
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  let n;
  while ((n = walker.nextNode())) nodes.push(n);
  [SEL_START, SEL_END].forEach((m) => {
    for (const node of nodes) {
      const i = node.data.indexOf(m);
      if (i !== -1) {
        node.deleteData(i, 1);
        found[m] = [node, i];
        break;
      }
    }
  });
  const a = found[SEL_START], b = found[SEL_END] || a;
  if (!a) return;
  try { window.getSelection().setBaseAndExtent(a[0], a[1], b[0], b[1]); } catch (e) {}
}

// Format buttons, each group tied to a target box. They light up while the
// caret is in matching text or a list.
const fmtGroups = new Set();

function makeFmtButton(label, title, className, onClick) {
  const btn = document.createElement("button");
  btn.className = className;
  btn.textContent = label;
  btn.title = title;
  btn.type = "button";
  btn.addEventListener("mousedown", (e) => e.preventDefault());
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    onClick();
    updateFmtState();
  });
  return btn;
}

function makeFmtGroup(getTarget, className, wholeIfOutside, extras) {
  const mk = (label, title, cls, cmd) =>
    makeFmtButton(label, title, className + cls, () => runFormat(getTarget(), cmd, wholeIfOutside));
  const b = mk("B", "Bold (Ctrl+B)", " btn-b", "bold");
  const s = mk("S", "Strikethrough (Ctrl+S)", " btn-s", "strikeThrough");
  const ul = mk("•", "Bullet list (type - and a space, or Ctrl+Shift+8)", "", "insertUnorderedList");
  const cb = mk("☐", "Checklist (type [] and a space, or Ctrl+E)", "", "checklist");
  const all = [b, s, ul, cb];
  let h = null;
  if (extras) {
    h = mk("H", "Heading (type # and a space)", "", "heading");
    const at = mk("@", "Date (type @ then a day, like @fri or @dec 20)", "", "date");
    all.push(h, at);
  }
  const group = { getTarget, b, s, ul, cb, h, all };
  fmtGroups.add(group);
  return group;
}

function removeFmtGroup(group) {
  fmtGroups.delete(group);
}

function updateFmtState() {
  const sel = window.getSelection();
  const node = sel.rangeCount ? sel.anchorNode : null;
  fmtGroups.forEach((g) => {
    const t = g.getTarget();
    const inside = !!(t && node && document.activeElement === t && t.contains(node));
    const list = inside && closestIn(node, "UL", t);
    const checklist = !!list && list.classList.contains("checklist");
    g.b.classList.toggle("on", inside && document.queryCommandState("bold"));
    g.s.classList.toggle("on", inside && document.queryCommandState("strikeThrough"));
    g.ul.classList.toggle("on", !!list && !checklist);
    g.cb.classList.toggle("on", checklist);
    if (g.h) g.h.classList.toggle("on", inside && !!(closestIn(node, "H2", t) || closestIn(node, "H3", t)));
  });
}

document.addEventListener("selectionchange", updateFmtState);

// Shortcuts in whichever box is focused:
//   Ctrl+B bold, Ctrl+S strikethrough, Ctrl+E checklist, Ctrl+Shift+8 bullets
//   Ctrl+D toggles ✅ on the line, Ctrl+P inserts a divider
//   Ctrl+Enter ticks a checklist item, Ctrl+. folds a heading or list item
// (Ctrl+F is left to the browser's own find.)
const SHORTCUT_FORMATS = { b: "bold", e: "checklist", s: "strikeThrough" };

document.addEventListener("keydown", (e) => {
  const ed = document.activeElement;
  if (!ed || !ed.isContentEditable || !(e.ctrlKey || e.metaKey) || e.altKey) return;
  const root = ed.closest(".rt") || ed;
  if (e.shiftKey) {
    if (e.code === "Digit8") {
      e.preventDefault();
      runFormat(root, "insertUnorderedList", false);
      updateFmtState();
    }
    return;
  }
  const key = e.key.toLowerCase();
  if (key === "d") { e.preventDefault(); toggleCheckEmoji(root); }
  else if (key === "p") { e.preventDefault(); insertDivider(root); }
  else if (key === "enter") { e.preventDefault(); toggleDoneAtCaret(root); }
  else if (key === ".") { e.preventDefault(); foldAtCaret(root); }
  else if (SHORTCUT_FORMATS[key]) {
    e.preventDefault();
    runFormat(root, SHORTCUT_FORMATS[key], false);
    updateFmtState();
  }
});

// Ctrl+P: a divider line on its own line at the caret, the full width of the box
function insertDivider(root) {
  const sel = window.getSelection();
  if (!sel.rangeCount || !root.contains(sel.anchorNode)) return;
  if (closestIn(sel.anchorNode, "LI", root)) {
    toast("Put the divider on a line outside the list.", true, 3000);
    return;
  }
  document.execCommand("insertHorizontalRule", false, null);
  root.querySelectorAll('hr[id="null"]').forEach((h) => h.removeAttribute("id"));
  const hr = [...root.querySelectorAll("hr")].find((h) => sel.rangeCount && sel.getRangeAt(0).comparePoint(h, 0) <= 0 && !h.nextSibling);
  if (hr) {
    const br = document.createElement("br");
    hr.after(br);
    const r = document.createRange();
    r.setStartBefore(br);
    r.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r);
  }
  fire(root);
  root.focus();
}

function isLineBreak(node) {
  return node.nodeType === 1 && (node.tagName === "BR" || BLOCK_RE.test(node.tagName));
}

// The line around a point: its block, the node it starts at, and its first text node
function lineAt(root, node, offset) {
  let block = node.nodeType === 1 ? node : node.parentNode;
  while (block !== root && !/^(DIV|P|LI|H1|H2|H3)$/.test(block.tagName)) block = block.parentNode;
  let start;
  if (block === root) {
    let top = node;
    if (top === root) top = root.childNodes[offset] || root.lastChild;
    while (top && top.parentNode !== root) top = top.parentNode;
    while (top && top.previousSibling && !isLineBreak(top.previousSibling)) top = top.previousSibling;
    start = top;
  } else {
    start = block.firstChild;
  }
  let firstText = null;
  for (let n = start; n && !firstText; n = n.nextSibling) {
    if (isLineBreak(n)) break;
    if (n.nodeType === 3) {
      firstText = n;
    } else if (n.nodeType === 1) {
      const walker = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
      firstText = walker.nextNode();
    }
  }
  return { block, start, firstText };
}

function selectedLineStarts(root, range) {
  const starts = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    if (!n.data.trim() || !range.intersectsNode(n)) continue;
    if (n === range.endContainer && range.endOffset === 0) continue;
    if (n === range.startContainer && range.startOffset === n.length) continue;
    const t = lineAt(root, n, 0).firstText;
    if (t && !starts.includes(t)) starts.push(t);
  }
  return starts;
}

function toggleCheckEmoji(root) {
  const sel = window.getSelection();
  if (!sel.rangeCount || !root.contains(sel.anchorNode)) return;
  if (!sel.isCollapsed) {
    const starts = selectedLineStarts(root, sel.getRangeAt(0));
    if (starts.length > 1) {
      const allDone = starts.every((t) => t.data.startsWith("✅ "));
      starts.forEach((t) => {
        if (allDone) t.deleteData(0, 2);
        else if (!t.data.startsWith("✅ ")) t.insertData(0, "✅ ");
      });
      fire(root);
      root.focus();
      return;
    }
  }
  const { block, start, firstText } = lineAt(root, sel.anchorNode, sel.anchorOffset);
  if (firstText && firstText.data.startsWith("✅ ")) {
    firstText.deleteData(0, 2);
  } else if (firstText) {
    firstText.insertData(0, "✅ ");
  } else {
    const t = document.createTextNode("✅ ");
    if (block === root) root.insertBefore(t, start || null);
    else block.insertBefore(t, block.firstChild);
    const r = document.createRange();
    r.setStart(t, 2);
    r.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r);
  }
  fire(root);
  root.focus();
}

// ---------------------------------------------------------------------------
// Date chips and countdowns. Both are non-editable spans whose text is
// regenerated, so a saved copy never goes stale:
//   <span class="dt" data-dt data-date="YYYY-MM-DD">   a date: the line shows on that day
//   <span class="cd" data-cd data-date data-time?>    a live countdown
const CD_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CD_TIME_RE = /^\d{2}:\d{2}$/;

function cdTarget(date, time) {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time ? time.split(":").map(Number) : [0, 0];
  return new Date(y, m - 1, d, hh, mm, 0, 0);
}

function cdText(date, time) {
  const target = cdTarget(date, time);
  const now = new Date();
  const label = MONTH_SHORT[target.getMonth()] + " " + target.getDate() + (time ? " " + time : "");
  const diff = target - now;
  let rest;
  if (diff <= 0) {
    rest = !time && keyFor(now) === date ? "Today" : "Done";
  } else {
    const mins = Math.floor(diff / 60000);
    const days = Math.floor(mins / 1440);
    const hours = Math.floor((mins % 1440) / 60);
    if (days >= 1) rest = days + "d " + hours + "h";
    else if (hours >= 1) rest = hours + "h " + (mins % 60) + "m";
    else rest = Math.max(1, mins) + "m";
  }
  return "⏳ " + label + " · " + rest;
}

function cdHtml(date, time) {
  return '<span class="cd" data-cd="1" contenteditable="false" data-date="' + date + '"' +
    (time ? ' data-time="' + time + '"' : "") + ">" + cdText(date, time) + "</span>";
}

function dtHtml(date) {
  return '<span class="dt" data-dt="1" contenteditable="false" data-date="' + date + '">' + fmtDay(date) + "</span>";
}

function chipLabel(el) {
  const date = el.getAttribute("data-date") || "";
  if (!CD_DATE_RE.test(date)) return "";
  return el.hasAttribute("data-cd") ? cdText(date, el.getAttribute("data-time") || "") : fmtDay(date);
}

// Refresh chip text and state (every second, and when content loads)
function updateChips(scope) {
  const t = keyFor(today());
  (scope || document).querySelectorAll(".cd, .dt").forEach((el) => {
    const date = el.dataset.date;
    if (!CD_DATE_RE.test(date || "")) return;
    if (el.classList.contains("cd")) {
      const time = CD_TIME_RE.test(el.dataset.time || "") ? el.dataset.time : "";
      const txt = cdText(date, time);
      if (el.textContent !== txt) el.textContent = txt;
      el.classList.toggle("over", txt.endsWith("Done"));
      el.title = "Countdown. Click to change.";
    } else {
      const txt = fmtDay(date);
      if (el.textContent !== txt) el.textContent = txt;
      el.classList.toggle("today", date === t);
      el.classList.toggle("past", date < t);
      el.title = relDay(date) + ". Click to change; this line shows on that day in the calendar.";
    }
    if (el.contentEditable !== "false") el.contentEditable = "false";
    // Always keep text after the chip so you can type on the same line
    const nx = el.nextSibling;
    if (!nx || (nx.nodeType === 1 && (nx.tagName === "BR" || !nx.matches(".cd,.dt")))) {
      if (el.closest(".rt")) el.after(document.createTextNode(" "));
    }
  });
}
setInterval(() => updateChips(), 1000);

// Pasted clipboard HTML containing chips -> safe HTML: text, line breaks
// and rebuilt chips, nothing else
function chipPasteHtml(html) {
  const walk = (node) => {
    let out = "";
    node.childNodes.forEach((n) => {
      if (n.nodeType === 3) {
        out += escapeHtml(n.data.replace(/\s*\n\s*/g, " "));
      } else if (n.nodeType === 1) {
        const date = n.getAttribute("data-date") || "";
        if (n.hasAttribute("data-cd")) {
          const time = n.getAttribute("data-time") || "";
          if (CD_DATE_RE.test(date)) out += cdHtml(date, CD_TIME_RE.test(time) ? time : "");
        } else if (n.hasAttribute("data-dt")) {
          if (CD_DATE_RE.test(date)) out += dtHtml(date);
        } else if (n.tagName === "BR") {
          out += "<br>";
        } else {
          out += walk(n);
          if (/^(DIV|P|LI|UL|OL|H1|H2|H3)$/.test(n.tagName)) out += "<br>";
        }
      }
    });
    return out;
  };
  const doc = new DOMParser().parseFromString(html, "text/html");
  return walk(doc.body).replace(/(<br>)+$/, "");
}

// A selection touching part of a chip grows to cover all of it before text
// is deleted or replaced, so a chip never gets half-removed
document.addEventListener("beforeinput", (e) => {
  if (!/^(delete|insert)/.test(e.inputType)) return;
  const sel = window.getSelection();
  if (!sel.rangeCount || sel.isCollapsed) return;
  const range = sel.getRangeAt(0);
  const root = e.target.closest && e.target.closest(".rt");
  if (!root) return;
  root.querySelectorAll(".cd, .dt").forEach((c) => {
    if (!range.intersectsNode(c)) return;
    const around = document.createRange();
    around.selectNode(c);
    if (range.compareBoundaryPoints(Range.START_TO_START, around) > 0) range.setStartBefore(c);
    if (range.compareBoundaryPoints(Range.END_TO_END, around) < 0) range.setEndAfter(c);
  });
  sel.removeAllRanges();
  sel.addRange(range);
});

// Clicking a chip opens a small editor: date, time (countdowns), switch
// between date and countdown, open the day, remove
let chipPop = null;
function closeChipPop() {
  if (chipPop) chipPop.remove();
  chipPop = null;
}

document.addEventListener("click", (e) => {
  const chip = e.target.closest && e.target.closest(".cd, .dt");
  if (chipPop && !chipPop.contains(e.target) && chip !== chipPop._chip) closeChipPop();
  if (!chip || !chip.closest(".rt") || document.body.classList.contains("pick-mode")) return;
  e.preventDefault();
  openChipPop(chip);
});

function openChipPop(chip) {
  closeChipPop();
  const owner = chip.closest(".rt");
  const changed = () => {
    updateChips(owner);
    fire(owner);
  };
  const pop = document.createElement("div");
  pop.className = "pop";
  pop.id = "chip-pop";
  pop._chip = chip;

  const isCd = chip.classList.contains("cd");
  const date = document.createElement("input");
  date.type = "date";
  date.value = chip.dataset.date || "";
  date.addEventListener("change", () => {
    if (!CD_DATE_RE.test(date.value)) return;
    chip.dataset.date = date.value;
    changed();
  });
  pop.append(date);

  const mk = (text, title, fn) => {
    const b = document.createElement("button");
    b.className = "btn";
    b.type = "button";
    b.textContent = text;
    b.title = title;
    b.addEventListener("click", fn);
    return b;
  };

  if (isCd) {
    const time = document.createElement("input");
    time.type = "time";
    time.value = chip.dataset.time || "";
    time.title = "Time of day (empty: all day)";
    time.addEventListener("change", () => {
      if (CD_TIME_RE.test(time.value)) chip.dataset.time = time.value;
      else chip.removeAttribute("data-time");
      changed();
    });
    pop.append(time);
  }

  // Swap between a date chip and a countdown, in place
  const swap = mk(isCd ? "As date" : "⏳ Countdown", isCd ? "Turn into a plain date" : "Turn into a live countdown", () => {
    const tmp = document.createElement("span");
    tmp.innerHTML = isCd ? dtHtml(chip.dataset.date) : cdHtml(chip.dataset.date, "");
    const next = tmp.firstChild;
    chip.replaceWith(next);
    closeChipPop();
    changed();
    openChipPop(next);
  });
  const go = mk("Open day", "Show this day in the calendar", () => {
    closeChipPop();
    if (typeof Calendar !== "undefined") Calendar.goTo(chip.dataset.date, { flash: true, reveal: true });
  });
  const remove = mk("Remove", "Remove this chip", () => {
    chip.remove();
    closeChipPop();
    fire(owner);
  });
  pop.append(swap, go, remove);
  document.body.append(pop);
  chipPop = pop;
  placePop(pop, chip.getBoundingClientRect());
}

function placePop(pop, r) {
  pop.style.left = Math.max(4, Math.min(r.left, window.innerWidth - pop.offsetWidth - 4)) + "px";
  const below = r.bottom + 4;
  pop.style.top = (below + pop.offsetHeight > window.innerHeight - 4 ? Math.max(4, r.top - pop.offsetHeight - 4) : below) + "px";
}

// ---------------------------------------------------------------------------
// Natural date parsing for "@..." : today, tomorrow, fri, next fri, dec 20,
// 20 dec, 12/20, 2026-12-20, 3d, 2w, in 5 days, next week, next month, 20th
const DOW_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTH_NAMES = MONTH_LONG.map((m) => m.toLowerCase());
const DATE_WORDS = ["today", "tomorrow", "yesterday", "monday", "tuesday", "wednesday", "thursday", "friday",
  "saturday", "sunday", "next week", "next month", "weekend"];

function monthIndex(w) {
  return w.length >= 3 ? MONTH_NAMES.findIndex((n) => n.startsWith(w)) : -1;
}

function parseDateQuery(q, base) {
  base = base || today();
  q = q.trim().toLowerCase().replace(/,/g, " ").replace(/\s+/g, " ");
  if (!q) return null;
  let m;
  if (/^(today|tod|now)$/.test(q)) return base;
  if (/^(tomorrow|tom|tmr|tmrw|tomo)$/.test(q)) return addDays(base, 1);
  if (/^(yesterday|yest)$/.test(q)) return addDays(base, -1);
  if (q === "next week") return addDays(getMondayOfWeek(base), 7);
  if (q === "next month") return new Date(base.getFullYear(), base.getMonth() + 1, 1);
  if (q === "weekend" || q === "this weekend") return addDays(base, (6 - base.getDay() + 7) % 7);
  if ((m = q.match(/^(?:in )?(\d{1,3}) ?(d|days?|w|wks?|weeks?|mo|months?)$/))) {
    const n = +m[1];
    if (m[2][0] === "d") return addDays(base, n);
    if (m[2][0] === "w") return addDays(base, 7 * n);
    return new Date(base.getFullYear(), base.getMonth() + n, base.getDate());
  }
  if ((m = q.match(/^(next |this )?([a-z]+)$/))) {
    const w = m[2];
    const i = w.length >= 2 ? DOW_NAMES.findIndex((n) => n.startsWith(w)) : -1;
    if (i !== -1) {
      let delta = (i - base.getDay() + 7) % 7;
      if (m[1] === "next ") delta += 7;
      return addDays(base, delta);
    }
  }
  const build = (y, mo, d, explicitYear) => {
    let date = new Date(y, mo, d);
    if (date.getMonth() !== mo || date.getDate() !== d) return null;
    // No year given and well in the past: the next one
    if (!explicitYear && daysBetween(base, date) < -30) date = new Date(y + 1, mo, d);
    return date;
  };
  const yr = (s) => (s ? (s.length === 2 ? 2000 + +s : +s) : base.getFullYear());
  if ((m = q.match(/^([a-z]+) (\d{1,2})(?:st|nd|rd|th)?(?: (\d{2,4}))?$/)) && monthIndex(m[1]) !== -1) {
    return build(yr(m[3]), monthIndex(m[1]), +m[2], !!m[3]);
  }
  if ((m = q.match(/^(\d{1,2})(?:st|nd|rd|th)? ([a-z]+)(?: (\d{2,4}))?$/)) && monthIndex(m[2]) !== -1) {
    return build(yr(m[3]), monthIndex(m[2]), +m[1], !!m[3]);
  }
  if ((m = q.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) return build(+m[1], +m[2] - 1, +m[3], true);
  if ((m = q.match(/^(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2,4}))?$/))) {
    let a = +m[1], b = +m[2];
    if (a > 12) [a, b] = [b, a]; // 20/12 is day/month
    return build(yr(m[3]), a - 1, b, !!m[3]);
  }
  if ((m = q.match(/^(\d{1,2})(?:st|nd|rd|th)$/))) {
    const d = +m[1];
    let date = build(base.getFullYear(), base.getMonth(), d, true);
    if (date && date < base) date = build(base.getFullYear(), base.getMonth() + 1, d, true) ||
      new Date(base.getFullYear(), base.getMonth() + 1, d);
    return date;
  }
  return null;
}

function dateSuggestions(q) {
  const out = [];
  const seen = new Set();
  const add = (d, label) => {
    if (!d) return;
    const k = keyFor(d);
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ date: k, label });
  };
  const ql = q.trim().toLowerCase();
  if (!ql) {
    const t = today();
    add(t, "today");
    add(addDays(t, 1), "tomorrow");
    add(parseDateQuery("weekend"), "weekend");
    add(parseDateQuery("next week"), "next week");
  } else {
    add(parseDateQuery(ql), ql);
    if (!/\d/.test(ql)) {
      DATE_WORDS.filter((w) => w.startsWith(ql) && w !== ql).forEach((w) => add(parseDateQuery(w), w));
      const mi = monthIndex(ql.split(" ")[0]);
      if (mi !== -1 && !ql.includes(" ")) add(build1st(mi), MONTH_LONG[mi] + " 1");
    }
  }
  const list = out.slice(0, 5);
  if (list.length) list.push({ date: list[0].date, label: "countdown", cd: true });
  return list;
}

function build1st(mi) {
  const t = today();
  let d = new Date(t.getFullYear(), mi, 1);
  if (daysBetween(t, d) < -30) d = new Date(t.getFullYear() + 1, mi, 1);
  return d;
}

// "@" autocomplete: type @ then a day; Enter or Tab turns it into a chip
const DateAC = (() => {
  let pop = null;
  let state = null; // { el, node, start, end, items, idx }

  function close() {
    if (pop) pop.remove();
    pop = null;
    state = null;
  }

  function check(el) {
    const sel = window.getSelection();
    if (!sel.rangeCount || !sel.isCollapsed) return close();
    const node = sel.anchorNode;
    if (!node || node.nodeType !== 3 || !el.contains(node)) return close();
    const off = sel.anchorOffset;
    const before = node.data.slice(0, off);
    const m = before.match(/(^|[\s (\[])@([^@\n]{0,24})$/);
    if (!m) return close();
    const q = m[2].replace(/ /g, " ");
    if (/^ /.test(q) || / {2}$/.test(q)) return close();
    const items = dateSuggestions(q);
    if (!items.length) {
      // Keep the hint open while it could still become a date ("@dec", "@1")
      if (q.length > 12) return close();
    }
    state = { el, node, start: off - q.length - 1, end: off, items, idx: 0, q };
    render(sel);
  }

  function render(sel) {
    if (!pop) {
      pop = document.createElement("div");
      pop.id = "date-ac";
      pop.className = "pop menu";
      pop.addEventListener("mousedown", (e) => e.preventDefault());
      document.body.appendChild(pop);
    }
    pop.innerHTML = "";
    if (!state.items.length) {
      const hint = document.createElement("div");
      hint.className = "ac-hint";
      hint.textContent = "Keep typing a day: fri, tomorrow, dec 20, 12/20, 3d";
      pop.appendChild(hint);
    }
    state.items.forEach((it, i) => {
      const row = document.createElement("div");
      row.className = "menu-item" + (i === state.idx ? " sel" : "");
      const main = document.createElement("span");
      main.textContent = it.cd ? "⏳ Countdown to " + fmtDay(it.date) : fmtDay(it.date);
      const sub = document.createElement("span");
      sub.className = "sub";
      sub.textContent = it.cd ? "" : relDay(it.date);
      row.append(main, sub);
      row.addEventListener("click", () => accept(i));
      row.addEventListener("mouseenter", () => { state.idx = i; highlight(); });
      pop.appendChild(row);
    });
    if (state.items.length) {
      const hint = document.createElement("div");
      hint.className = "ac-hint";
      hint.textContent = "Enter to add · Esc to keep as text";
      pop.appendChild(hint);
    }
    const r = sel.getRangeAt(0).cloneRange();
    let rect = r.getClientRects()[0];
    if (!rect) rect = state.el.getBoundingClientRect();
    placePop(pop, rect);
  }

  function highlight() {
    [...pop.querySelectorAll(".menu-item")].forEach((r, i) => r.classList.toggle("sel", i === state.idx));
  }

  function accept(i) {
    if (!state) return;
    const it = state.items[i];
    const { el, node, start, end } = state;
    if (!it || !node.isConnected || node.data[start] !== "@") return close();
    close();
    // Replace "@query" with the chip and a space, directly in the DOM
    // (the browser's insertHTML can split the line around a chip)
    const tail = node.splitText(start);
    tail.deleteData(0, Math.min(end, node.data.length + tail.data.length) - start);
    const tmp = document.createElement("span");
    tmp.innerHTML = it.cd ? cdHtml(it.date, "") : dtHtml(it.date);
    const chip = tmp.firstChild;
    tail.insertData(0, " ");
    node.after(chip);
    const sel = window.getSelection();
    const r = document.createRange();
    r.setStart(tail, 1);
    r.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r);
    updateChips(el);
    fire(el);
  }

  function handleKey(e) {
    if (!state) return false;
    const n = state.items.length;
    if (e.key === "ArrowDown" && n) { state.idx = (state.idx + 1) % n; highlight(); }
    else if (e.key === "ArrowUp" && n) { state.idx = (state.idx - 1 + n) % n; highlight(); }
    else if ((e.key === "Enter" || e.key === "Tab") && n && !e.shiftKey && !e.ctrlKey) accept(state.idx);
    else if (e.key === "Escape") close();
    else return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  }

  window.addEventListener("resize", close);
  return { check, close, handleKey };
})();

// ---------------------------------------------------------------------------
// #tags and links are coloured with the CSS Custom Highlight API (no extra
// markup in the saved text). Ctrl/Cmd+click opens them.
const HL = typeof CSS !== "undefined" && CSS.highlights && typeof Highlight === "function";

function refreshHighlights() {
  if (!HL) return;
  const tags = [], links = [];
  document.querySelectorAll(".rt").forEach((root) => {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) {
      const s = n.data;
      if (s.indexOf("#") !== -1) {
        for (const m of s.matchAll(TAG_RE)) {
          const st = m.index + m[1].length;
          const r = new Range();
          r.setStart(n, st);
          r.setEnd(n, st + 1 + m[2].length);
          tags.push(r);
        }
      }
      if (s.indexOf("http") !== -1) {
        for (const m of s.matchAll(URL_RE)) {
          const r = new Range();
          r.setStart(n, m.index);
          r.setEnd(n, m.index + m[0].length);
          links.push(r);
        }
      }
    }
  });
  CSS.highlights.set("tc-tag", new Highlight(...tags));
  CSS.highlights.set("tc-link", new Highlight(...links));
}
const scheduleHighlights = debounce(refreshHighlights, 120);

function hitAtPoint(x, y) {
  let node, off;
  if (document.caretPositionFromPoint) {
    const p = document.caretPositionFromPoint(x, y);
    if (p) { node = p.offsetNode; off = p.offset; }
  } else if (document.caretRangeFromPoint) {
    const r = document.caretRangeFromPoint(x, y);
    if (r) { node = r.startContainer; off = r.startOffset; }
  }
  if (!node || node.nodeType !== 3) return null;
  for (const m of node.data.matchAll(TAG_RE)) {
    const st = m.index + m[1].length;
    if (off >= st && off <= st + 1 + m[2].length) return { type: "tag", value: m[2].toLowerCase() };
  }
  for (const m of node.data.matchAll(URL_RE)) {
    if (off >= m.index && off <= m.index + m[0].length) return { type: "link", value: m[0] };
  }
  return null;
}
