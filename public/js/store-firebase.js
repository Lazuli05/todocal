"use strict";

const LEGACY_COLLS = ["kv2", "kv"];
const BASE_VIEWS = ["Doc", "Calendar", "Whiteboard"];
const VIEWS = [...BASE_VIEWS, "Tracker"];

const joinLink = new URLSearchParams(location.search).get("share");
if (joinLink) {
  Local.set("join", joinLink);
  history.replaceState(null, "", location.pathname);
}

window.fbReady = new Promise((r) => { window.fbResolve = r; });

const Store = (() => {
  let overview = { pages: [], prefs: {} };
  const pagesMap = new Map();
  const calMap = new Map();
  const kinds = {
    page: {
      map: pagesMap,
      read: (d) => ({
        doc: typeof d.doc === "string" ? d.doc : "",
        board: Array.isArray(d.board) ? d.board : [],
        ...(d.share && { share: d.share })
      })
    },
    cal: { map: calMap, read: (d) => ({ ...d.days }), wrap: (days) => ({ days }) },
    overview: { read: (d) => ({ pages: Array.isArray(d.pages) ? d.pages : [], prefs: { ...d.prefs } }) }
  };

  const edits = new Map();
  const timers = new Map();
  const inflight = new Map();
  const again = new Set();
  const held = new Map();
  const seen = new Map();
  const unsure = new Set();
  const failed = new Set();
  const live = new Set();
  const listeners = new Set();
  const guestWatches = new Map();
  const WRITE_DELAY = 1000;
  const RETRY_DELAY = 5000;
  const PASSING = ["unavailable", "aborted", "failed-precondition", "deadline-exceeded", "cancelled", "internal", "unknown"];
  const HTML_KEY = /^(doc|html|\d{4}-\d\d-\d\d)$/;
  const tab = crypto.randomUUID();
  let fb = null;
  let lastError = "";
  let hasOverview = false;

  const emit = (ev) => listeners.forEach((fn) => fn(ev));
  const isIdle = () => !edits.size && !inflight.size;
  const ref = (...path) => fb.api.doc(fb.db, "users", fb.uid, ...path);
  const isGuest = (id) => id.includes("/");
  const pageRef = (id) => {
    const [page, owner = fb.uid] = id.split("/").reverse();
    return fb.api.doc(fb.db, "users", owner, "pages", page);
  };
  const tagImages = (s) => s.replace(/fbimg:[A-Za-z0-9]+(?!\w)/g, "$&_" + fb.uid);
  const forPage = (id, s) => (pagesMap.get(id)?.share ? tagImages(s) : s);

  function setStatus() {
    const saving = !isIdle();
    const state = lastError ? "error" : !navigator.onLine ? "offline" : saving ? "saving" : "";
    syncEl.className = state;
    syncEl.textContent = { error: "Not saved", offline: "Offline", saving: "Saving" }[state] || "Saved";
    syncEl.title = lastError || (!navigator.onLine ? "Offline: changes will save when you reconnect" : saving ? "Saving..." : "All changes saved");
  }

  function explain(e, target) {
    const code = e?.code;
    if (code === "invalid-argument") {
      if (target.startsWith("cal:")) return "This month's calendar notes are too big to save (over 1 MB).";
      return "This page is too big to save (over 1 MB). Split it up.";
    }
    if (code === "permission-denied" && target.includes("/")) return "This shared page is no longer available, so your last changes to it weren't saved.";
    if (code === "permission-denied" || code === "unauthenticated") {
      return "You're signed out, so changes aren't saving. Reload the page to sign in (unsaved edits stay in this tab until then).";
    }
    if (code === "resource-exhausted") return "Today's free save limit is used up. Changes will save again tomorrow; keep this tab open.";
    return "Changes couldn't be saved (" + (code || "error") + "). Retrying on your next edit.";
  }

  function cleanPageMeta({ id, name, modes, split, split2 }) {
    const base = modes.filter((m) => BASE_VIEWS.includes(m));
    return {
      id, name, modes: base.length ? base : ["Doc"],
      views: [...modes],
      ...(split != null && { split }),
      ...(split2 != null && { split2 })
    };
  }

  function stableJson(v) {
    if (v === null || typeof v !== "object") return JSON.stringify(v);
    if (Array.isArray(v)) return "[" + v.map(stableJson).join(",") + "]";
    return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + stableJson(v[k])).join(",") + "}";
  }

  const same = (a, b) => stableJson(a) === stableJson(b);
  const plain = (v) => v && typeof v === "object" && !Array.isArray(v);

  function merge(was, mine, theirs, key, unsure) {
    if (same(mine, was)) return theirs;
    if (same(theirs, was) || same(mine, theirs)) return mine;
    if (plain(mine) && plain(theirs)) {
      const keys = new Set([...Object.keys(theirs), ...Object.keys(mine)]);
      return Object.fromEntries([...keys].map((k) => [k, merge(was?.[k], mine[k], theirs[k], k, unsure)]).filter(([, v]) => v !== undefined));
    }
    if ([mine, theirs].every((l) => Array.isArray(l) && l.every((i) => i?.id))) {
      const find = (list, id) => list?.find((i) => i.id === id);
      return [...new Set([...mine, ...theirs].map((i) => i.id))].map((id) => merge(find(was, id), find(mine, id), find(theirs, id), "", unsure)).filter(Boolean);
    }
    if (/^\d{4}-\d\d$/.test(key)) {
      const [a, b, c] = [was, mine, theirs].map((s) => (s || "").split(","));
      return Array.from({ length: Math.max(b.length, c.length) }, (_, i) => ((b[i] || "") === (a[i] || "") ? c : b)[i]).join(",").replace(/,+$/, "");
    }
    if (HTML_KEY.test(key) && [was ?? "", mine, theirs].every((s) => typeof s === "string")) return mergeHtml(was ?? "", mine, theirs, unsure);
    return mine ?? theirs;
  }

  const split = (target) => target.split(/:(.*)/s);

  function state(target) {
    const [kind, id] = split(target);
    return kind === "overview" ? overview : kinds[kind].map.get(id);
  }

  function touch(target, key, was) {
    if (!edits.has(target)) edits.set(target, new Map());
    if (!edits.get(target).has(key)) edits.get(target).set(key, was);
    schedule(target);
  }

  function put(target, next) {
    const [type, id] = split(target), prev = state(target);
    if (prev?.share) noteDroppedImages(JSON.stringify(prev), JSON.stringify(next));
    if (type !== "overview") {
      kinds[type].map.set(id, next);
      return emit({ type, id, remote: true });
    }
    overview = next;
    watchGuestPages();
    for (const [k, v] of Object.entries(next.prefs)) if (v != null) Local.set(k, String(v));
    emit({ type, pagesChanged: !same(prev.pages, next.pages), remote: true });
  }

  function rebase(target, theirs, was) {
    const prev = state(target) || kinds[split(target)[0]].read({}), mine = new Map(), next = {};
    for (const k of new Set([...Object.keys(prev), ...Object.keys(theirs)])) {
      const v = merge(was(k, prev), prev[k], theirs[k], k, unsure.has(target));
      if (v === undefined) continue;
      next[k] = v;
      if (!same(v, theirs[k])) mine.set(k, theirs[k]);
    }
    if (mine.size) edits.set(target, mine);
    else edits.delete(target);
    if (!same(prev, next)) put(target, next);
  }

  function accept(target, data) {
    const [type, id] = split(target), mine = edits.get(target), prev = state(target);
    if (mine && (!prev || !data)) return;
    if (data?.t && seen.get(target) && data.t <= seen.get(target)) return;
    if (data) return rebase(target, kinds[type].read(data), (k, own) => (mine?.has(k) ? mine.get(k) : own[k]));
    if (!prev) return;
    if (prev.share) noteDroppedImages(JSON.stringify(prev), "");
    kinds[type].map.delete(id);
    emit({ type, id, remote: true });
  }

  function receive(target, data) {
    if (inflight.has(target)) held.set(target, data);
    else accept(target, data);
  }

  const cleanHtml = (html) => (!html || html === "<p></p>" ? "" : html);

  async function writeTarget(target) {
    const { runTransaction, deleteDoc, serverTimestamp } = fb.api;
    const [kind, id] = split(target), sent = state(target), { read, wrap = (v) => v } = kinds[kind];
    const at = kind === "page" ? pageRef(id) : kind === "cal" ? ref("cal", id) : ref("meta", "overview");
    if (!sent) return isGuest(id) ? null : deleteDoc(at);
    const base = new Map(edits.get(target) || Object.keys(sent).map((k) => [k]));
    return runTransaction(fb.db, async (tx) => {
      const snap = await tx.get(at), data = snap.exists() ? snap.data() : null;
      const theirs = data ? read(data) : {}, out = {};
      for (const k of data ? base.keys() : Object.keys(sent)) {
        const v = data ? merge(base.get(k), sent[k], theirs[k], k, unsure.has(target)) ?? "" : sent[k];
        if (!same(v, theirs[k])) out[k] = v;
      }
      if (!data || Object.keys(out).length) tx.set(at, { ...wrap(out), t: serverTimestamp() }, { merge: true });
      return { sent, theirs: { ...theirs, ...out }, t: data?.t, created: !data };
    });
  }

  async function send(target) {
    let done;
    try {
      const write = writeTarget(target);
      done = await (state(target) ? Promise.race([write, new Promise((_, no) => setTimeout(no, 30000, { code: "deadline-exceeded" }))]) : write);
      failed.delete(target);
      unsure.delete(target);
      if (lastError && !failed.size) {
        lastError = "";
        if (toastEl.matches(".error")) closeToast();
      }
      if (done && state(target)) {
        seen.set(target, done.t);
        rebase(target, done.theirs, (k) => done.sent[k]);
      } else if (!state(target) && (!done || isGuest(target))) edits.delete(target);
    } catch (e) {
      unsure.add(target);
      if (PASSING.includes(e?.code)) {
        if (!timers.has(target)) timers.set(target, setTimeout(flush, RETRY_DELAY, target));
      } else {
        failed.add(target);
        lastError = explain(e, target);
        toast(lastError, true, 0);
      }
    }
    if (held.has(target)) {
      const data = held.get(target);
      held.delete(target);
      if (data || !done?.created) accept(target, data);
    }
    if (edits.has(target) && !timers.has(target) && !failed.has(target)) schedule(target);
    stash(target);
  }

  function flush(target) {
    clearTimeout(timers.get(target));
    timers.delete(target);
    stash(target);
    if (inflight.has(target)) return void again.add(target);
    if (!navigator.onLine && state(target)) return setStatus();
    const run = async () => {
      do {
        again.delete(target);
        await send(target);
      } while (again.has(target) && edits.has(target));
      inflight.delete(target);
      setStatus();
    };
    inflight.set(target, null);
    inflight.set(target, run());
    setStatus();
  }

  function schedule(target) {
    const shared = target.startsWith("page:") && state(target)?.share;
    if (shared && timers.has(target)) return;
    clearTimeout(timers.get(target));
    timers.set(target, setTimeout(flush, WRITE_DELAY, target));
    setStatus();
  }

  function flushAll() {
    [...edits.keys()].forEach(flush);
    return Promise.all(inflight.values());
  }

  const outbox = () => "outbox:" + fb.uid + ":";

  function stash(target) {
    const mine = edits.get(target), own = state(target), key = outbox() + tab + ":" + target;
    if (mine && own) Local.set(key, JSON.stringify({ was: Object.fromEntries(mine), now: Object.fromEntries([...mine.keys()].map((k) => [k, own[k]])) }));
    else Local.remove(key);
  }

  function restore(key, target) {
    const saved = Local.get(key);
    Local.remove(key);
    if (!saved) return;
    const { was, now } = JSON.parse(saved), own = state(target), next = { ...(own || kinds[split(target)[0]].read({})) };
    for (const k in now) {
      next[k] = own ? merge(was[k], now[k], own[k], k, true) : now[k];
      if (!same(next[k], own?.[k])) touch(target, k, own ? own[k] : was[k]);
    }
    if (!edits.has(target)) return;
    unsure.add(target);
    put(target, next);
    stash(target);
  }

  function reopen() {
    const { locks } = navigator;
    locks?.request("todocal:" + tab, () => new Promise(() => {}));
    for (const key of Local.keys(outbox())) {
      const [, , owner, target] = key.split(/^(outbox:[^:]*:)([^:]*):/);
      const run = () => restore(key, target);
      if (locks) locks.request("todocal:" + owner, run);
      else run();
    }
  }

  function parseList(s) {
    try {
      const v = JSON.parse(s);
      return Array.isArray(v) ? v : [];
    } catch { return []; }
  }

  async function migrateFromLegacy() {
    const { getDocs, collection } = fb.api;
    const legacy = new Map();
    for (const coll of LEGACY_COLLS) {
      const snap = await getDocs(collection(fb.db, "users", fb.uid, coll));
      if (snap.metadata?.fromCache) throw { code: "unavailable" };
      snap.forEach((d) => {
        const v = d.data()?.v;
        if (typeof v === "string") legacy.set(d.id, v);
      });
      if (legacy.size) break;
    }
    if (!legacy.size) return;

    let rawPages = parseList(legacy.get(TABS_KEY));
    if (!rawPages.length) {
      rawPages = [
        { id: "planner", name: "Notes", type: "planner" },
        { id: "vision-default", name: "Vision Board", type: "vision", storageKey: "vision-board" }
      ];
    }
    const targets = [];
    for (const p of rawPages) {
      const vision = p.type === "vision", planner = p.type === "planner";
      overview.pages.push(cleanPageMeta({ ...p, modes: p.modes || (vision ? ["Whiteboard"] : planner ? ["Doc", "Calendar"] : ["Doc"]) }));
      const base = planner ? MAIN_NOTES_KEY : V2 + (p.storageKey || p.id);
      const doc = legacy.get(vision ? base + ":extra" : base) || "";
      const board = parseList(legacy.get(vision ? base : base + ":extra"));
      if (pagesMap.has(p.id) || (!doc && !board.length)) continue;
      pagesMap.set(p.id, { doc, board });
      targets.push("page:" + p.id);
    }
    for (const [k, v] of legacy) {
      const iso = k.startsWith(CALENDAR_KEY_PREFIX) && k.slice(CALENDAR_KEY_PREFIX.length);
      if (!v || !iso || !isDay(iso)) continue;
      const month = iso.slice(0, 7);
      calMap.set(month, { [iso]: v, ...calMap.get(month) });
      targets.push("cal:" + month);
    }
    for (const k of ["active", "theme", "accent", "scale", "calendarZoom", "collapsed"]) {
      const v = Local.get(k);
      if (v != null) overview.prefs[k] = v;
    }
    await Promise.all([...new Set(targets)].map(writeTarget));
    await writeTarget("overview");
  }

  function applyOverview(snap) {
    if (!snap.exists()) return;
    hasOverview = true;
    receive("overview", snap.data());
  }

  function applyDocs(type, snap, initial) {
    const changes = initial ? snap.docs.map((doc) => ({ doc })) : snap.docChanges();
    for (const { type: change, doc } of changes) receive(type + ":" + doc.id, change === "removed" ? null : doc.data());
  }

  function dropGuestPage(id) {
    guestWatches.get(id)?.();
    guestWatches.delete(id);
    if (edits.has("page:" + id)) flush("page:" + id);
    pagesMap.delete(id);
  }

  function watchGuestPages() {
    const ids = overview.pages.map((p) => p.id).filter(isGuest);
    for (const id of guestWatches.keys()) if (!ids.includes(id)) dropGuestPage(id);
    for (const id of ids) {
      if (guestWatches.has(id)) continue;
      const gone = () => {
        pagesMap.delete(id);
        dropGuestPage(id);
        emit({ type: "page", id, remote: true });
      };
      guestWatches.set(id, () => {});
      const stop = fb.api.onSnapshot(pageRef(id), { includeMetadataChanges: true }, (snap) => {
        if (snap.exists()) receive("page:" + id, snap.data());
        else if (!snap.metadata.fromCache) gone();
      }, gone);
      if (guestWatches.has(id)) guestWatches.set(id, stop);
      else stop();
    }
  }

  async function init() {
    fb = await window.fbReady;
    const { collection, onSnapshot } = fb.api;
    const loadingEl = document.getElementById("loading");
    await new Promise((resolve) => {
      let started = false, waited = false;
      const server = {}, cached = {};
      const apply = {
        overview: applyOverview,
        pages: (snap, initial) => applyDocs("page", snap, initial),
        cal: (snap, initial) => applyDocs("cal", snap, initial)
      };

      const check = () => {
        const online = server.overview && server.pages && server.cal;
        if (!online && !waited) return;
        const snaps = { ...cached, ...server };
        if (!online && !(snaps.overview?.exists() && snaps.pages && snaps.cal)) {
          loadingEl.textContent = "Can't reach your saved notes yet. Still trying...";
          return;
        }
        started = true;
        clearTimeout(slow);
        for (const name in apply) apply[name](snaps[name], true);
        if (!online) toast("Offline: showing the copy saved in this browser. Edits save when you reconnect.", false, 8000);
        if (hasOverview) return resolve();
        migrateFromLegacy().then(resolve, (e) => {
          loadingEl.textContent = "Couldn't bring over your notes (" + (e?.code || "error") + "). Nothing was lost. Reload to try again.";
        });
      };

      const slow = setTimeout(() => { waited = true; check(); }, 10000);

      const onError = (e) => {
        clearTimeout(slow);
        if (!started && e.code === "permission-denied") {
          loadingEl.innerHTML = '<div class="signin-box">This account can\'t open Todocal.<button class="btn" type="button">Use a different account</button></div>';
          loadingEl.querySelector("button").onclick = signOutNow;
          return;
        }
        lastError = explain(e, "");
        toast(lastError, true, 0);
        if (!started) loadingEl.textContent = lastError;
        setStatus();
      };

      const watch = (name, target) => onSnapshot(target, { includeMetadataChanges: true }, (snap) => {
        const { fromCache } = snap.metadata;
        if (!fromCache) live.add(name);
        if (started) return apply[name](snap);
        (fromCache ? cached : server)[name] = snap;
        check();
      }, onError);
      watch("overview", ref("meta", "overview"));
      watch("pages", collection(fb.db, "users", fb.uid, "pages"));
      watch("cal", collection(fb.db, "users", fb.uid, "cal"));
    });

    setStatus();
    reopen();
    window.addEventListener("online", () => { setStatus(); flushAll(); });
    window.addEventListener("offline", setStatus);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flushAll();
    });
    window.addEventListener("pagehide", flushAll);
    const orphans = loadOrphans();
    setTimeout(() => sweepImages(orphans), 5000);
    window.addEventListener("beforeunload", (e) => {
      if (isIdle()) return;
      flushAll();
      e.preventDefault();
      e.returnValue = "";
    });
  }

  function editPage(id, change) {
    const prev = { doc: "", board: [], ...pagesMap.get(id) };
    pagesMap.set(id, { ...prev, ...change });
    for (const k in change) if (!same(prev[k], change[k])) touch("page:" + id, k, prev[k]);
    emit({ type: "page", id });
  }

  return {
    init,
    flushAll,
    isIdle,
    synced: () => live.size === 3,
    merge,
    getPages() {
      return overview.pages.map(({ views, modes = ["Doc"], ...p }) => {
        const known = (views || [...modes, Store.getItems(p.id, "Tracker").length && "Tracker"]).filter((v) => VIEWS.includes(v));
        return { ...p, modes: known.length ? known : ["Doc"] };
      });
    },
    lost: () => [...pagesMap].filter(([id, p]) => !isGuest(id) && (p.doc || p.board.length) && !overview.pages.some((o) => o.id === id)).map(([id]) => id),
    seedPages(pages) { overview.pages = pages.map(cleanPageMeta); },
    setPages(pages) {
      const was = overview.pages;
      overview = { ...overview, pages: pages.map(cleanPageMeta) };
      watchGuestPages();
      touch("overview", "pages", was);
      emit({ type: "overview" });
    },
    isGuest,
    isShared: (id) => isGuest(id) || !!pagesMap.get(id)?.share,
    pageState: (id) => (!isGuest(id) || pagesMap.has(id) ? "ready" : guestWatches.has(id) ? "loading" : "gone"),
    share({ id, name, modes }) {
      if (!isGuest(id)) {
        const page = { doc: "", board: [], ...pagesMap.get(id) };
        const token = page.share?.token || crypto.randomUUID();
        editPage(id, { ...JSON.parse(tagImages(JSON.stringify(page))), share: { token, name, modes: [...modes] } });
        if (edits.has("page:" + id)) flush("page:" + id);
      }
      const path = (isGuest(id) ? id : fb.uid + "/" + id) + "/" + pagesMap.get(id).share.token;
      return location.origin + "/?share=" + encodeURIComponent(path);
    },
    async join() {
      const link = Local.get("join");
      if (!link) return null;
      const [owner, page, token] = link.split("/");
      try {
        if (owner === fb.uid) {
          Local.set("join", "");
          return overview.pages.find((p) => p.id === page);
        }
        const id = owner + "/" + page;
        await fb.api.setDoc(pageRef(id), { members: { [fb.uid]: token } }, { merge: true });
        const { name, modes } = (await fb.api.getDoc(pageRef(id))).data().share;
        Local.set("join", "");
        watchGuestPages();
        const known = VIEWS.filter((m) => modes?.includes(m)).slice(0, 2);
        return { id, name: String(name || "Shared page").slice(0, 80), modes: known.length ? known : ["Doc"] };
      } catch (e) {
        if (e?.code === "unavailable") {
          toast("Couldn't open the shared page. Reload to try again.", true);
          return null;
        }
        Local.set("join", "");
        toast("That share link doesn't work. The page may have been deleted.", true);
        return null;
      }
    },
    getPref: (name) => overview.prefs[name] ?? Local.get(name),
    setPref(name, value) {
      const was = overview.prefs;
      if (was[name] === value) return;
      overview = { ...overview, prefs: { ...was, [name]: value } };
      Local.set(name, String(value));
      touch("overview", "prefs", was);
    },
    getDoc: (id) => pagesMap.get(id)?.doc || "",
    setDoc(id, html) {
      const prev = this.getDoc(id), doc = forPage(id, cleanHtml(html));
      if (prev === doc) return;
      noteDroppedImages(prev, doc);
      editPage(id, { doc });
    },
    getItems: (id, view = "Whiteboard") => (pagesMap.get(id)?.board || []).filter((i) => (i.view || "Whiteboard") === view),
    setItems(id, items, view = "Whiteboard") {
      const own = this.getItems(id, view), prev = JSON.stringify(own), next = forPage(id, JSON.stringify(items));
      if (prev === next) return;
      const all = pagesMap.get(id)?.board || [], board = [...all.filter((i) => !own.includes(i)), ...JSON.parse(next)];
      if (board.length > Math.max(500, all.length)) {
        toast("This page is full (500 items over all its views).", true);
        return setTimeout(() => emit({ type: "page", id, remote: true }));
      }
      noteDroppedImages(prev, next);
      editPage(id, { board });
    },
    deletePage(id) {
      if (isGuest(id) || !pagesMap.has(id)) return;
      const page = pagesMap.get(id);
      noteDroppedImages(JSON.stringify(page), null);
      pagesMap.delete(id);
      touch("page:" + id, "doc", page.doc);
      emit({ type: "page", id });
    },
    getDay: (iso) => calMap.get(iso.slice(0, 7))?.[iso] || "",
    setDay(iso, html) {
      const month = iso.slice(0, 7), days = calMap.get(month) || {};
      const prev = days[iso] || "", next = cleanHtml(html);
      if (prev === next) return;
      noteDroppedImages(prev, next);
      calMap.set(month, { ...days, [iso]: next });
      touch("cal:" + month, iso, days[iso]);
      emit({ type: "cal", id: month });
    },
    dayKeys: () => [...calMap.values()].flatMap((days) => Object.keys(days).filter((k) => days[k])),
    exportAll: () => ({ version: 3, overview, pages: Object.fromEntries(pagesMap), cal: Object.fromEntries(calMap) }),
    onChange(fn) { listeners.add(fn); },
    fb: () => fb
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
  const [image, owner = fb.uid] = id.split("_");
  const snap = await fb.api.getDoc(fb.api.doc(fb.db, "users", owner, "img", image));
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
  if (!navigator.onLine) {
    toast("You're offline. Add the image again when you reconnect.", true);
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

async function sweepImages(orphans) {
  if (!orphans.size || !Store.synced() || !navigator.onLine) return;
  if (Store.getPages().some((p) => Store.pageState(p.id) !== "ready")) return;
  const used = new Set();
  imageIds(JSON.stringify(Store.exportAll()), used);
  const fb = Store.fb(), api = fb.api;
  try {
    if ([...orphans].some((id) => !used.has(id))) {
      for (const coll of LEGACY_COLLS) {
        const old = await api.getDocs(api.collection(fb.db, "users", fb.uid, coll));
        if (old.metadata?.fromCache) return;
        old.forEach((d) => imageIds(d.data()?.v, used));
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

function settle() {
  return Promise.race([Store.flushAll(), new Promise((r) => setTimeout(r, 3000))]);
}

async function signOutNow() {
  const fb = Store.fb(), leave = async () => {
    await fb?.api.signOut(fb.auth);
    location.reload();
  };
  if (fb) await settle();
  if (Store.isIdle()) return leave();
  toast("Some changes aren't saved yet, so you're still signed in.", true, 0, "Sign out anyway", leave);
}
