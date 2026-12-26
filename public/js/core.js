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
  }
};

const syncEl = document.getElementById("sync");
const toastEl = document.getElementById("toast");
const toastMsg = document.getElementById("toast-msg");
const toastBtn = document.getElementById("toast-btn");
let toastTimer;

function toast(msg, isError, ms, label, act) {
  clearTimeout(toastTimer);
  toastMsg.textContent = msg;
  toastBtn.hidden = !label;
  toastBtn.textContent = label || "";
  toastBtn.onclick = () => { toastEl.hidden = true; act(); };
  toastEl.classList.toggle("error", !!isError);
  toastEl.hidden = false;
  if (ms !== 0) toastTimer = setTimeout(() => { toastEl.hidden = true; }, ms || 6000);
}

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

function getWeekStart(date) {
  return Store.getPref("weekStart") === "sun" ? addDays(getMondayOfWeek(addDays(date, 1)), -1) : getMondayOfWeek(date);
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
