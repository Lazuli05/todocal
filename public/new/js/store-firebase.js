"use strict";

const LEGACY_KV2 = "kv2";
const LEGACY_KV = "kv";

window.fbReady = new Promise((r) => { window.fbResolve = r; });

const Store = (() => {
  let overview = { pages: [], prefs: {} };
  const pagesMap = new Map(); // pageId -> { doc: string, board: array }
  const calMap = new Map();   // YYYY-MM -> { [YYYY-MM-DD]: string }

  const timers = new Map();
  const inflight = new Set();
  const dirty = new Set();
  const failed = new Set();
  let remoteOverview = false;
  const remotePages = new Set();
  const remoteCal = new Set();

  const remoteListeners = new Set();
  const changeListeners = new Set();
  const WRITE_DELAY = 1000;
  let fb = null;
  let lastError = "";
  let synced = false;

  function notify(set, ev) { set.forEach((fn) => fn(ev)); }

  function setStatus() {
    if (lastError) {
      syncEl.className = "error";
      syncEl.title = lastError;
    } else if (timers.size || inflight.size) {
      syncEl.className = "saving";
      syncEl.title = navigator.onLine ? "Saving..." : "Offline: changes will save when you reconnect";
    } else {
      syncEl.className = "";
      syncEl.title = "All changes saved";
    }
  }

  function overviewRef() {
    return fb.api.doc(fb.db, "users", fb.uid, "meta", "overview");
  }
  function pageRef(id) {
    return fb.api.doc(fb.db, "users", fb.uid, "pages", id);
  }
  function calRef(month) {
    return fb.api.doc(fb.db, "users", fb.uid, "cal", month);
  }

  function explain(e, target) {
    const code = e?.code;
    if (code === "invalid-argument") {
      if (target.startsWith("cal:")) return "This month's calendar notes are too big to save (over 1 MB).";
      return "This page is too big to save (over 1 MB). Split it up.";
    }
    if (code === "permission-denied" || code === "unauthenticated") {
      return "You're signed out, so changes aren't saving. Reload the page to sign in (unsaved edits stay in this tab until then).";
    }
    if (code === "resource-exhausted") return "Today's free save limit is used up. Changes will save again tomorrow; keep this tab open.";
    return "Changes couldn't be saved (" + (code || "error") + "). Retrying on your next edit.";
  }

  function syncPrefsToLocal(prefs) {
    if (!prefs || typeof prefs !== "object") return;
    for (const [k, v] of Object.entries(prefs)) {
      if (v != null) Local.set(k, String(v));
    }
  }

  function cleanPageMeta(p) {
    const out = { id: p.id, name: p.name, modes: p.modes };
    if (p.split != null) out.split = p.split;
    return out;
  }

  function cleanPrefs(prefs) {
    const out = {};
    if (!prefs || typeof prefs !== "object") return out;
    for (const [k, v] of Object.entries(prefs)) {
      if (v !== undefined) out[k] = v;
    }
    return out;
  }

  function stableJson(v) {
    if (v === null || typeof v !== "object") return JSON.stringify(v);
    if (Array.isArray(v)) return "[" + v.map(stableJson).join(",") + "]";
    return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + stableJson(v[k])).join(",") + "}";
  }

  function cleanHtml(html) {
    if (!html || html === "<p></p>") return "";
    return html;
  }

  async function writeTarget(target) {
    const { setDoc, deleteDoc, serverTimestamp } = fb.api;
    if (target === "overview") {
      await setDoc(overviewRef(), {
        pages: overview.pages.map(cleanPageMeta),
        prefs: cleanPrefs(overview.prefs),
        t: serverTimestamp()
      });
      remoteOverview = true;
      return;
    }
    if (target.startsWith("page:")) {
      const id = target.slice(5);
      const entry = pagesMap.get(id);
      if (!entry || (!entry.doc && (!entry.board || !entry.board.length))) {
        if (remotePages.has(id)) {
          await deleteDoc(pageRef(id));
          remotePages.delete(id);
        }
        return;
      }
      await setDoc(pageRef(id), {
        doc: entry.doc || "",
        board: Array.isArray(entry.board) ? entry.board : [],
        t: serverTimestamp()
      });
      remotePages.add(id);
      return;
    }
    if (target.startsWith("cal:")) {
      const month = target.slice(4);
      const days = calMap.get(month);
      if (!days || !Object.keys(days).length) {
        if (remoteCal.has(month)) {
          await deleteDoc(calRef(month));
          remoteCal.delete(month);
        }
        return;
      }
      await setDoc(calRef(month), {
        days,
        t: serverTimestamp()
      });
      remoteCal.add(month);
    }
  }

  async function flush(target) {
    clearTimeout(timers.get(target));
    timers.delete(target);
    if (inflight.has(target)) {
      dirty.add(target);
      return;
    }
    inflight.add(target);
    setStatus();
    try {
      await writeTarget(target);
      failed.delete(target);
      if (lastError && !failed.size) {
        lastError = "";
        toastEl.hidden = true;
      }
    } catch (e) {
      failed.add(target);
      lastError = explain(e, target);
      toast(lastError, true, 0);
    } finally {
      inflight.delete(target);
      if (dirty.delete(target)) flush(target);
      setStatus();
    }
  }

  function schedule(target) {
    clearTimeout(timers.get(target));
    timers.set(target, setTimeout(() => flush(target), WRITE_DELAY));
    setStatus();
  }

  function flushAll() {
    return Promise.all([...new Set([...timers.keys(), ...failed])].map(flush));
  }

  function parseJson(s, fallback) {
    try { return JSON.parse(s) ?? fallback; } catch { return fallback; }
  }

  function readLocalPrefs() {
    const prefs = {};
    const active = Local.get("active");
    if (active) prefs.active = active;
    const theme = Local.get("theme");
    if (theme) prefs.theme = theme;
    const accent = Local.get("accent");
    if (accent) prefs.accent = accent;
    const scale = Local.get("scale");
    if (scale) prefs.scale = Number(scale) || 100;
    const zoom = Local.get("calendarZoom");
    if (zoom != null) prefs.calendarZoom = Number(zoom) || 0;
    const collapsed = Local.get("collapsed");
    if (collapsed != null) prefs.collapsed = collapsed === "true";
    return prefs;
  }

  async function migrateFromLegacy() {
    if (remoteOverview || pagesMap.size || calMap.size) return;
    const { getDocs, collection, writeBatch, serverTimestamp } = fb.api;
    const legacy = new Map();
    for (const coll of [LEGACY_KV2, LEGACY_KV]) {
      try {
        const snap = await getDocs(collection(fb.db, "users", fb.uid, coll));
        snap.forEach((d) => {
          const v = d.data()?.v;
          if (typeof v === "string") legacy.set(d.id, v);
        });
      } catch {}
      if (legacy.size) break;
    }
    if (!legacy.size) return;

    let rawPages = parseJson(legacy.get(TABS_KEY), []);
    if (!Array.isArray(rawPages) || !rawPages.length) {
      rawPages = [
        { id: "planner", name: "Notes", type: "planner" },
        { id: "vision-default", name: "Vision Board", type: "vision", storageKey: "vision-board" }
      ];
    }

    const migratedPages = [];
    for (const p of rawPages) {
      const modes = p.modes || (p.type === "vision" ? ["Whiteboard"] : p.type === "planner" ? ["Doc", "Calendar"] : ["Doc"]);
      const meta = { id: p.id, name: p.name, modes };
      if (p.split != null) meta.split = p.split;
      migratedPages.push(meta);

      const base = p.type === "planner" ? MAIN_NOTES_KEY : V2 + (p.storageKey || p.id);
      const docKey = p.type === "vision" ? base + ":extra" : base;
      const boardKey = p.type === "vision" ? base : base + ":extra";
      const docHtml = legacy.get(docKey) || "";
      const boardRaw = legacy.get(boardKey);
      const boardItems = boardRaw ? parseJson(boardRaw, []) : [];
      if (docHtml || (Array.isArray(boardItems) && boardItems.length)) {
        pagesMap.set(p.id, { doc: docHtml, board: Array.isArray(boardItems) ? boardItems : [] });
      }
    }

    for (const [k, v] of legacy.entries()) {
      if (!k.startsWith(CALENDAR_KEY_PREFIX) || !v) continue;
      const iso = k.slice(CALENDAR_KEY_PREFIX.length);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) continue;
      const month = iso.slice(0, 7);
      if (!calMap.has(month)) calMap.set(month, {});
      calMap.get(month)[iso] = v;
    }

    overview = { pages: migratedPages, prefs: readLocalPrefs() };
    syncPrefsToLocal(overview.prefs);

    try {
      const ops = [
        [overviewRef(), { pages: overview.pages, prefs: overview.prefs, t: serverTimestamp() }]
      ];
      for (const [id, data] of pagesMap.entries()) {
        ops.push([pageRef(id), { doc: data.doc, board: data.board, t: serverTimestamp() }]);
      }
      for (const [month, days] of calMap.entries()) {
        ops.push([calRef(month), { days, t: serverTimestamp() }]);
      }
      for (let i = 0; i < ops.length; i += 400) {
        const batch = writeBatch(fb.db);
        for (const [r, data] of ops.slice(i, i + 400)) batch.set(r, data);
        await batch.commit();
      }
      remoteOverview = true;
      for (const id of pagesMap.keys()) remotePages.add(id);
      for (const month of calMap.keys()) remoteCal.add(month);
    } catch (e) {
      lastError = explain(e, "overview");
      toast("Migrated your notes locally, but couldn't save yet (" + (e?.code || "error") + "). Reload to try again.", true, 0);
    }
  }

  function applyOverviewSnap(snap, initial) {
    const exists = snap.exists();
    if (!snap.metadata?.hasPendingWrites) remoteOverview = exists;
    if (!initial && (timers.has("overview") || inflight.has("overview") || failed.has("overview"))) return;
    if (!exists) return;
    const data = snap.data() || {};
    const next = {
      pages: Array.isArray(data.pages) ? data.pages : [],
      prefs: data.prefs && typeof data.prefs === "object" ? { ...data.prefs } : {}
    };
    const changed = stableJson(overview) !== stableJson(next);
    overview = next;
    syncPrefsToLocal(overview.prefs);
    if (!initial && changed) {
      notify(remoteListeners, { type: "overview" });
      notify(changeListeners, { type: "overview" });
    }
  }

  function applyPagesSnap(snap, initial) {
    if (initial) {
      snap.docs.forEach((d) => {
        remotePages.add(d.id);
        const data = d.data() || {};
        pagesMap.set(d.id, {
          doc: typeof data.doc === "string" ? data.doc : "",
          board: Array.isArray(data.board) ? data.board : []
        });
      });
      return;
    }
    snap.docChanges().forEach((ch) => {
      const id = ch.doc.id;
      if (!ch.doc.metadata?.hasPendingWrites) {
        if (ch.type === "removed") remotePages.delete(id);
        else remotePages.add(id);
      }
      const target = "page:" + id;
      if (timers.has(target) || inflight.has(target) || failed.has(target)) return;
      if (ch.type === "removed") {
        if (!pagesMap.has(id)) return;
        pagesMap.delete(id);
      } else {
        const data = ch.doc.data() || {};
        const next = {
          doc: typeof data.doc === "string" ? data.doc : "",
          board: Array.isArray(data.board) ? data.board : []
        };
        const prev = pagesMap.get(id);
        if (prev && prev.doc === next.doc && JSON.stringify(prev.board) === JSON.stringify(next.board)) return;
        pagesMap.set(id, next);
      }
      notify(remoteListeners, { type: "page", id });
      notify(changeListeners, { type: "page", id });
    });
  }

  function applyCalSnap(snap, initial) {
    if (initial) {
      snap.docs.forEach((d) => {
        remoteCal.add(d.id);
        const days = d.data()?.days;
        if (days && typeof days === "object") calMap.set(d.id, { ...days });
      });
      return;
    }
    snap.docChanges().forEach((ch) => {
      const month = ch.doc.id;
      if (!ch.doc.metadata?.hasPendingWrites) {
        if (ch.type === "removed") remoteCal.delete(month);
        else remoteCal.add(month);
      }
      const target = "cal:" + month;
      if (timers.has(target) || inflight.has(target) || failed.has(target)) return;
      if (ch.type === "removed") {
        if (!calMap.has(month)) return;
        calMap.delete(month);
      } else {
        const days = ch.doc.data()?.days;
        const next = days && typeof days === "object" ? { ...days } : {};
        if (stableJson(calMap.get(month) || {}) === stableJson(next)) return;
        calMap.set(month, next);
      }
      notify(remoteListeners, { type: "cal", month });
      notify(changeListeners, { type: "cal", month });
    });
  }

  async function init() {
    fb = await window.fbReady;
    const { collection, onSnapshot } = fb.api;
    const loadingEl = document.getElementById("loading");
    await new Promise((resolve) => {
      let started = false;
      const serverSnaps = { overview: null, pages: null, cal: null };
      const cachedSnaps = { overview: null, pages: null, cal: null };

      const finish = (snaps, offline) => {
        if (started) return;
        started = true;
        clearTimeout(slow);
        synced = !offline;
        if (snaps.overview) applyOverviewSnap(snaps.overview, true);
        if (snaps.pages) applyPagesSnap(snaps.pages, true);
        if (snaps.cal) applyCalSnap(snaps.cal, true);
        if (offline) resolve();
        else migrateFromLegacy().then(resolve);
      };

      const checkReady = () => {
        if (serverSnaps.overview && serverSnaps.pages && serverSnaps.cal) {
          finish(serverSnaps, false);
        }
      };

      const slow = setTimeout(() => {
        if (cachedSnaps.overview || cachedSnaps.pages || cachedSnaps.cal) {
          finish({
            overview: serverSnaps.overview || cachedSnaps.overview,
            pages: serverSnaps.pages || cachedSnaps.pages,
            cal: serverSnaps.cal || cachedSnaps.cal
          }, true);
          toast("Offline: showing the copy saved in this browser. Edits save when you reconnect.", false, 8000);
        } else {
          loadingEl.textContent = "Can't reach your saved notes yet. Still trying...";
        }
      }, 10000);

      const onError = (e) => {
        clearTimeout(slow);
        if (!started && e.code === "permission-denied") {
          loadingEl.innerHTML = "";
          const box = document.createElement("div");
          box.className = "signin-box";
          box.textContent = "This account can't open Todocal.";
          const out = document.createElement("button");
          out.className = "btn";
          out.type = "button";
          out.textContent = "Use a different account";
          out.onclick = signOutNow;
          box.appendChild(out);
          loadingEl.appendChild(box);
          return;
        }
        lastError = explain(e, "");
        toast(lastError, true, 0);
        if (!started) loadingEl.textContent = lastError;
        setStatus();
      };

      const handle = (name, apply) => (snap) => {
        if (!started) {
          if (snap.metadata?.fromCache) cachedSnaps[name] = snap;
          else {
            serverSnaps[name] = snap;
            checkReady();
          }
          return;
        }
        if (!synced && !snap.metadata?.fromCache) synced = true;
        apply(snap, false);
      };

      onSnapshot(overviewRef(), { includeMetadataChanges: true }, handle("overview", applyOverviewSnap), onError);
      onSnapshot(collection(fb.db, "users", fb.uid, "pages"), { includeMetadataChanges: true }, handle("pages", applyPagesSnap), onError);
      onSnapshot(collection(fb.db, "users", fb.uid, "cal"), { includeMetadataChanges: true }, handle("cal", applyCalSnap), onError);
    });

    setStatus();
    window.addEventListener("online", () => { setStatus(); if (failed.size) flushAll(); });
    window.addEventListener("offline", setStatus);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flushAll();
    });
    window.addEventListener("pagehide", flushAll);
    setTimeout(sweepImages, 5000);
    window.addEventListener("beforeunload", (e) => {
      if (timers.size || inflight.size || failed.size) {
        flushAll();
        e.preventDefault();
        e.returnValue = "";
      }
    });
  }

  return {
    init,
    flushAll,
    synced() { return synced; },
    isIdle() { return !timers.size && !inflight.size && !failed.size; },

    // Overview & preferences
    getOverview() { return overview; },
    getPages() { return overview.pages; },
    seedPages(pages) {
      if (!overview.pages.length) overview.pages = pages.map(cleanPageMeta);
    },
    setPages(pages) {
      overview.pages = pages.map(cleanPageMeta);
      schedule("overview");
      notify(changeListeners, { type: "overview" });
    },
    getPref(name, fallback) {
      const v = overview.prefs?.[name];
      return v !== undefined ? v : fallback;
    },
    setPref(name, value) {
      if (!overview.prefs) overview.prefs = {};
      if (overview.prefs[name] === value) return;
      overview.prefs[name] = value;
      if (value != null) Local.set(name, String(value));
      schedule("overview");
    },

    // Pages (doc + board together in users/{uid}/pages/{pageId})
    getDoc(pageId) {
      return pagesMap.get(pageId)?.doc || "";
    },
    setDoc(pageId, html) {
      const entry = pagesMap.get(pageId) || { doc: "", board: [] };
      const next = cleanHtml(html);
      if (entry.doc === next) return;
      noteDroppedImages(entry.doc, next);
      entry.doc = next;
      pagesMap.set(pageId, entry);
      schedule("page:" + pageId);
      notify(changeListeners, { type: "page", id: pageId });
    },
    getBoard(pageId) {
      return pagesMap.get(pageId)?.board || [];
    },
    setBoard(pageId, items) {
      const entry = pagesMap.get(pageId) || { doc: "", board: [] };
      const prevStr = JSON.stringify(entry.board);
      const nextStr = JSON.stringify(items);
      if (prevStr === nextStr) return;
      noteDroppedImages(prevStr, nextStr);
      entry.board = JSON.parse(nextStr);
      pagesMap.set(pageId, entry);
      schedule("page:" + pageId);
      notify(changeListeners, { type: "page", id: pageId });
    },
    deletePage(pageId) {
      const entry = pagesMap.get(pageId);
      if (!entry) return;
      noteDroppedImages(entry.doc, null);
      noteDroppedImages(JSON.stringify(entry.board), null);
      pagesMap.delete(pageId);
      schedule("page:" + pageId);
      notify(changeListeners, { type: "page", id: pageId });
    },

    // Calendar (bucketed by month in users/{uid}/cal/{YYYY-MM})
    getDay(iso) {
      const month = iso.slice(0, 7);
      return calMap.get(month)?.[iso] || "";
    },
    setDay(iso, html) {
      const month = iso.slice(0, 7);
      const days = calMap.get(month) || {};
      const prev = days[iso] || "";
      const next = cleanHtml(html);
      if (prev === next) return;
      noteDroppedImages(prev, next);
      if (next) {
        days[iso] = next;
        calMap.set(month, days);
      } else {
        delete days[iso];
        if (!Object.keys(days).length) calMap.delete(month);
      }
      schedule("cal:" + month);
      notify(changeListeners, { type: "cal", month, iso });
    },
    dayKeys() {
      const keys = [];
      for (const days of calMap.values()) {
        for (const iso of Object.keys(days)) {
          if (days[iso]) keys.push(iso);
        }
      }
      return keys;
    },

    // Structured export
    exportAll() {
      return {
        version: 3,
        overview,
        pages: Object.fromEntries(pagesMap.entries()),
        cal: Object.fromEntries(calMap.entries())
      };
    },

    onRemoteChange(fn) { remoteListeners.add(fn); },
    onChange(fn) { changeListeners.add(fn); },
    fb() { return fb; }
  };
})();

const IMG_PREFIX = "fbimg:";
const IMG_CAP = 250 * 1000 * 1000;
const MAX_IMAGE_BYTES = 700 * 1024;
const imgUrls = new Map();

function dataUrlToBlob(url) {
  const [head, body] = url.split(",");
  const type = head.match(/data:([^;]+)/)?.[1] || "application/octet-stream";
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

async function readImageDoc(id) {
  const fb = Store.fb();
  const snap = await fb.api.getDoc(fb.api.doc(fb.db, "users", fb.uid, "img", id));
  return snap.exists() ? snap.data() : null;
}

function imageUrl(src) {
  if (!src || typeof src !== "string") return Promise.resolve(null);
  if (!src.startsWith(IMG_PREFIX)) {
    return Promise.resolve(/^(blob:|data:image\/)/.test(src) ? src : null);
  }
  const id = src.slice(IMG_PREFIX.length);
  if (!imgUrls.has(id)) {
    imgUrls.set(id, readImageDoc(id).then((d) => (
      d ? URL.createObjectURL(dataUrlToBlob("data:" + d.type + ";base64," + d.data)) : null
    )).catch(() => { imgUrls.delete(id); return null; }));
  }
  return imgUrls.get(id);
}

async function imageDataUrl(src) {
  if (!src || !src.startsWith(IMG_PREFIX)) return src;
  const d = await readImageDoc(src.slice(IMG_PREFIX.length)).catch(() => null);
  return d ? "data:" + d.type + ";base64," + d.data : src;
}

async function uploadImage(blob) {
  if (blob.size > MAX_IMAGE_BYTES) {
    toast("That image is too big to save (over 700 KB after shrinking).", true);
    return null;
  }
  let data = null;
  try {
    const fb = Store.fb(), api = fb.api;
    data = await blobToBase64(blob);
    const ref = api.doc(api.collection(fb.db, "users", fb.uid, "img"));
    const batch = api.writeBatch(fb.db);
    batch.set(ref, { type: blob.type || "image/webp", data, t: api.serverTimestamp() });
    batch.set(usageRef(), { bytes: api.increment(data.length), last: ref.id }, { merge: true });
    await batch.commit();
    imgUrls.set(ref.id, Promise.resolve(URL.createObjectURL(blob)));
    return IMG_PREFIX + ref.id;
  } catch (e) {
    if (e?.code === "permission-denied" && data && await overImageCap(data.length)) {
      toast("You've used all " + IMG_CAP / 1e6 + " MB of image space, so this image wasn't saved.", true, 0);
    } else {
      toast("Couldn't save the image (" + (e?.code || "error") + "). Try again.", true);
    }
    return null;
  }
}

function usageRef() {
  const fb = Store.fb();
  return fb.api.doc(fb.db, "users", fb.uid, "meta", "usage");
}

async function overImageCap(adding) {
  try {
    const snap = await Store.fb().api.getDoc(usageRef());
    return snap.exists() && snap.data().bytes + adding > IMG_CAP;
  } catch {
    return false;
  }
}

const ORPHANS_KEY = "todocal:img-orphans";
const IMG_REF = /fbimg:([A-Za-z0-9]+)/g;

function imageIds(v, into) {
  if (typeof v === "string" && v.includes(IMG_PREFIX)) for (const m of v.matchAll(IMG_REF)) into.add(m[1]);
  return into;
}

function loadOrphans() {
  try { return new Set(JSON.parse(localStorage.getItem(ORPHANS_KEY)) || []); } catch { return new Set(); }
}

function saveOrphans(ids) {
  try {
    if (ids.size) localStorage.setItem(ORPHANS_KEY, JSON.stringify([...ids]));
    else localStorage.removeItem(ORPHANS_KEY);
  } catch {}
}

function noteDroppedImages(before, after) {
  if (typeof before !== "string" || !before.includes(IMG_PREFIX)) return;
  const gone = imageIds(before, new Set());
  imageIds(after, new Set()).forEach((id) => gone.delete(id));
  if (!gone.size) return;
  const orphans = loadOrphans();
  gone.forEach((id) => orphans.add(id));
  saveOrphans(orphans);
}

async function sweepImages() {
  const orphans = loadOrphans();
  if (!orphans.size || !Store.synced() || !navigator.onLine) return;
  const used = new Set();
  const snapshot = Store.exportAll();
  imageIds(JSON.stringify(snapshot.pages), used);
  imageIds(JSON.stringify(snapshot.cal), used);
  const fb = Store.fb(), api = fb.api;
  try {
    if ([...orphans].some((id) => !used.has(id))) {
      for (const coll of [LEGACY_KV, LEGACY_KV2]) {
        try {
          const old = await api.getDocs(api.collection(fb.db, "users", fb.uid, coll));
          old.forEach((d) => imageIds(d.data()?.v, used));
        } catch {}
      }
    }
    for (const id of orphans) {
      if (!used.has(id)) {
        const ref = api.doc(fb.db, "users", fb.uid, "img", id);
        const snap = await api.getDoc(ref);
        if (snap.exists()) {
          const batch = api.writeBatch(fb.db);
          batch.delete(ref);
          batch.set(usageRef(), { bytes: api.increment(-snap.data().data.length), last: id }, { merge: true });
          await batch.commit();
        }
        imgUrls.delete(id);
      }
      const left = loadOrphans();
      left.delete(id);
      saveOrphans(left);
    }
  } catch {}
}

async function signOutNow() {
  if (!Store.isIdle()) await Store.flushAll();
  const fb = Store.fb();
  if (fb) await fb.api.signOut(fb.auth);
  location.reload();
}

async function switchToOldVersion() {
  if (!Store.isIdle()) await Store.flushAll();
  location.href = "/old/";
}
