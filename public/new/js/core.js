"use strict";
// Shared helpers: keys, per-device settings, toasts, undo, confirm dialog,
// dates. Loaded first; everything else builds on these globals.

const V2 = "v2:";
const MAIN_NOTES_KEY = V2 + "main-notes";
const CALENDAR_KEY_PREFIX = V2 + "cal-";
const TABS_KEY = V2 + "tabs-list";

// Per-device settings (sidebar state, divider width, last open page), kept
// apart from the old version's "todocal:" settings
const Local = {
  get(k) {
    try { return localStorage.getItem("todocal2:" + k); } catch (e) { return null; }
  },
  set(k, v) {
    try { localStorage.setItem("todocal2:" + k, v); } catch (e) {}
  },
  remove(k) {
    try { localStorage.removeItem("todocal2:" + k); } catch (e) {}
  }
};

const syncEl = document.getElementById("sync");
const toastEl = document.getElementById("toast");
const toastMsg = document.getElementById("toast-msg");
const toastAct = document.getElementById("toast-act");
let toastTimer;

// toast(message, isError, ms (0 = stays), action {label, fn})
function toast(msg, isError, ms, action) {
  clearTimeout(toastTimer);
  toastMsg.textContent = msg;
  toastEl.classList.toggle("error", !!isError);
  toastAct.hidden = !action;
  if (action) {
    toastAct.textContent = action.label;
    toastAct.onclick = () => {
      toastEl.hidden = true;
      action.fn();
    };
  }
  toastEl.hidden = false;
  if (ms !== 0) toastTimer = setTimeout(() => { toastEl.hidden = true; }, ms || 6000);
}

// Deletes and bulk moves push a restore function here instead of asking
// first; the toast offers Undo, and Ctrl+Z (outside a text box) works too.
const Undo = (() => {
  const stack = [];
  return {
    push(label, restore) {
      stack.push(restore);
      if (stack.length > 30) stack.shift();
      toast(label, false, 8000, { label: "Undo", fn: () => Undo.pop() });
    },
    pop() {
      const f = stack.pop();
      if (!f) return false;
      f();
      toast("Restored.", false, 2500);
      return true;
    }
  };
})();

// In-page confirmation (the hosted page can't show browser dialogs)
function askConfirm(message, okLabel) {
  const wrap = document.getElementById("confirm");
  const ok = document.getElementById("confirm-ok");
  const cancel = document.getElementById("confirm-cancel");
  document.getElementById("confirm-msg").textContent = message;
  ok.textContent = okLabel || "Delete";
  wrap.hidden = false;
  cancel.focus();
  return new Promise((resolve) => {
    const done = (v) => {
      wrap.hidden = true;
      ok.onclick = cancel.onclick = wrap.onclick = null;
      document.removeEventListener("keydown", onKey, true);
      resolve(v);
    };
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(false); }
    };
    ok.onclick = () => done(true);
    cancel.onclick = () => done(false);
    wrap.onclick = (e) => { if (e.target === wrap) done(false); };
    document.addEventListener("keydown", onKey, true);
  });
}

function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// Plain text (from v1 textareas) -> one <div> per line
function textToHtml(text) {
  if (!text) return "";
  return text.split("\n")
    .map((line) => "<div>" + (line ? escapeHtml(line) : "<br>") + "</div>")
    .join("");
}

// A backup from the original todocal (plain-text keys, no "v2:" prefix)
// converted to v2 keys. Returns a new {key: value} object.
function convertV1Backup(data) {
  const out = {};
  Object.entries(data).forEach(([k, v]) => {
    if (typeof v !== "string") return;
    if (k === "main-notes" || k.startsWith("cal-")) out[V2 + k] = textToHtml(v);
    else if (k === "tabs-list" || k === "active-tab" || k === "layout-width") out[V2 + k] = v;
  });
  let tabs;
  try { tabs = JSON.parse(data["tabs-list"]); } catch (e) {}
  if (!Array.isArray(tabs) || !tabs.length) tabs = [{ type: "vision", storageKey: "vision-board" }];
  tabs.filter((t) => t.type === "vision").forEach((t) => {
    const key = t.storageKey || t.id;
    let items;
    try { items = JSON.parse(data[key]); } catch (e) {}
    if (!Array.isArray(items)) return;
    items.forEach((it) => {
      if (it.type === "text" && it.html === undefined) {
        it.html = textToHtml(it.text || "");
        delete it.text;
      }
    });
    out[V2 + key] = JSON.stringify(items);
  });
  return out;
}

// Dates. Day keys are local "YYYY-MM-DD".
const DOW_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function keyFor(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseKey(k) {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function today() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function addDays(date, n) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

function getMondayOfWeek(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

function daysBetween(a, b) {
  return Math.round((b - a) / 86400000);
}

// "Fri Dec 18" (with the year when it isn't this year)
function fmtDay(k) {
  const d = parseKey(k);
  return DOW_SHORT[d.getDay()] + " " + MONTH_SHORT[d.getMonth()] + " " + d.getDate() +
    (d.getFullYear() !== new Date().getFullYear() ? " " + d.getFullYear() : "");
}

// "today", "tomorrow", "in 5 days", "3 days ago"
function relDay(k) {
  const n = daysBetween(today(), parseKey(k));
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  return n > 0 ? "in " + n + " days" : -n + " days ago";
}

// True while the user is typing somewhere (a rich-text box or an input)
function isEditing(el) {
  return !!el && (el.isContentEditable || el.tagName === "INPUT" || el.tagName === "TEXTAREA");
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function debounce(fn, ms) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

const IS_TOUCH = matchMedia("(pointer: coarse)").matches;
