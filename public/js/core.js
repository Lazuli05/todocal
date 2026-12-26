"use strict";

const V2 = "v2:";
const MAIN_NOTES_KEY = V2 + "main-notes";
const CALENDAR_KEY_PREFIX = V2 + "cal-";
const TABS_KEY = V2 + "tabs-list";

const Local = {
  get(k) {
    try { return localStorage.getItem("todocal2:" + k); } catch (e) { return null; }
  },
  set(k, v) {
    try { localStorage.setItem("todocal2:" + k, v); } catch (e) {}
  },
  remove(k) {
    try { localStorage.removeItem("todocal2:" + k); } catch (e) {}
  },
  keys(start) {
    try { return Object.keys(localStorage).filter((k) => k.startsWith("todocal2:" + start)).map((k) => k.slice(9)); } catch (e) { return []; }
  }
};

const syncEl = document.getElementById("sync");
const toastEl = document.getElementById("toast");
const toastMsg = document.getElementById("toast-msg");
const toastBtn = document.getElementById("toast-btn");
const toasts = [];
let toastTimer;
document.getElementById("toast-x").onclick = () => closeToast();

function showToast() {
  const [top] = toasts;
  clearTimeout(toastTimer);
  toastEl.hidden = !top;
  if (!top) return;
  toastMsg.textContent = top.msg;
  toastBtn.hidden = !top.act;
  toastBtn.textContent = top.label || "";
  toastBtn.onclick = () => { closeToast(top); top.act(); };
  toastEl.classList.toggle("error", !!top.isError);
  if (top.until) toastTimer = setTimeout(closeToast, top.until - Date.now(), top);
}

function closeToast(top = toasts[0]) {
  const now = Date.now();
  toasts.splice(0, toasts.length, ...toasts.filter((t) => t !== top && (!t.until || t.until > now)));
  showToast();
}

function toast(msg, isError, ms = 6000, label, act) {
  const at = Date.now(), [last] = toasts, next = { msg, isError, label, act, at, until: ms && !isError && at + ms };
  if (last?.act) last.until &&= last.at + 20000;
  else toasts.shift();
  toasts.unshift(next);
  showToast();
  return next;
}

function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function textToHtml(text) {
  if (!text) return "";
  return text.split("\n")
    .map((line) => "<div>" + (line ? escapeHtml(line) : "<br>") + "</div>")
    .join("");
}

const DOW_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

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

function isDay(k) {
  return /^\d{4}-\d\d-\d\d$/.test(k) && keyFor(parseKey(k)) === k;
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

function getWeekStart(date) {
  const first = Store.getPref("weekStart") === "sun" ? 0 : 1;
  return addDays(date, -((date.getDay() - first + 7) % 7));
}

function daysBetween(a, b) {
  return Math.round((b - a) / 86400000);
}

function fmtDay(k) {
  const d = parseKey(k);
  return DOW_SHORT[d.getDay()] + " " + MONTH_SHORT[d.getMonth()] + " " + d.getDate() +
    (d.getFullYear() !== new Date().getFullYear() ? " " + d.getFullYear() : "");
}

function relDay(k) {
  const n = daysBetween(today(), parseKey(k));
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  return n > 0 ? "in " + n + " days" : -n + " days ago";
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
