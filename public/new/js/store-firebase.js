"use strict";

const KV = "kv2";
const NOTE_CAP = 1000; // per user; must match KV_CAP() in firestore.rules
const OLD_KV = "kv";

let fbResolve;
window.fbReady = new Promise((r) => { fbResolve = r; });
window.fbResolve = (v) => fbResolve(v);

const Store = (() => {
  const mem = new Map();
  const timers = new Map();
  const inflight = new Set();
  const dirty = new Set();
  const failed = new Set();
  const remote = new Set(); // keys the server has, so a save knows create from update
  const remoteListeners = new Set();
  const changeListeners = new Set();
  const WRITE_DELAY = 1000;
  let fb = null;
  let lastError = "";
  let synced = false; // loaded from the server, not just this browser's copy

  function notify(set, k) { set.forEach((fn) => fn(k)); }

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

  function countRef() {
    return fb.api.doc(fb.db, "users", fb.uid, "meta", KV);
  }

  function isBusy(k) {
    return timers.has(k) || inflight.has(k) || failed.has(k);
  }

  function ref(k, coll) {
    return fb.api.doc(fb.db, "users", fb.uid, coll || KV, k);
  }

  function explain(e, k) {
    const code = e && e.code;
    if (code === "invalid-argument") {
      return k.startsWith(V2 + "vision")
        ? "This board is too big to save (over 1 MB). Delete some text boxes."
        : "This page is too big to save (over 1 MB). Split it up.";
    }
    if (code === "permission-denied" || code === "unauthenticated") {
      return "You're signed out, so changes aren't saving. Reload the page to sign in (unsaved edits stay in this tab until then).";
    }
    if (code === "resource-exhausted") return "Today's free save limit is used up. Changes will save again tomorrow; keep this tab open.";
    return "Changes couldn't be saved (" + (code || "error") + "). Retrying on your next edit.";
  }

  // Saving a note the server already has is a plain write. Creating or
  // deleting one goes in one batch with a +1/-1 to the user's note count:
  // the rules (firestore.rules) refuse either alone, and refuse a count over
  // NOTE_CAP
  async function write(k, v) {
    const { setDoc, writeBatch, increment, serverTimestamp } = fb.api;
    const had = remote.has(k);
    if (v != null && had) return setDoc(ref(k), { v, t: serverTimestamp() });
    if (v == null && !had) return;
    const batch = writeBatch(fb.db);
    if (v == null) batch.delete(ref(k));
    else batch.set(ref(k), { v, t: serverTimestamp() });
    batch.set(countRef(), { n: increment(v == null ? -1 : 1), last: k }, { merge: true });
    await batch.commit();
    if (v == null) remote.delete(k);
    else remote.add(k);
  }

  // After a refusal: ask the server whether it has the note (another tab or
  // device may have created or deleted it). True if that changed our belief.
  async function recheck(k) {
    try {
      const has = (await fb.api.getDoc(ref(k))).exists();
      if (has === remote.has(k)) return false;
      if (has) remote.add(k);
      else remote.delete(k);
      return true;
    } catch (e) {
      return false;
    }
  }

  async function atNoteCap(k) {
    if (!mem.has(k) || remote.has(k)) return false;
    try {
      const snap = await fb.api.getDoc(countRef());
      return snap.exists() && snap.data().n >= NOTE_CAP;
    } catch (e) {
      return false;
    }
  }

  async function flush(k) {
    clearTimeout(timers.get(k));
    timers.delete(k);
    if (inflight.has(k)) {
      dirty.add(k);
      return;
    }
    inflight.add(k);
    setStatus();
    try {
      const v = mem.has(k) ? mem.get(k) : null;
      try {
        await write(k, v);
      } catch (e) {
        if (!(e && e.code === "permission-denied" && await recheck(k))) throw e;
        await write(k, v);
      }
      failed.delete(k);
      if (lastError && !failed.size) {
        lastError = "";
        toastEl.hidden = true;
      }
    } catch (e) {
      failed.add(k);
      lastError = e && e.code === "permission-denied" && await atNoteCap(k)
        ? "You've reached the limit of " + NOTE_CAP + " notes, so new ones aren't saving. Delete some to make room."
        : explain(e, k);
      toast(lastError, true, 0);
    } finally {
      inflight.delete(k);
      if (dirty.delete(k)) flush(k);
      setStatus();
    }
  }

  function schedule(k) {
    clearTimeout(timers.get(k));
    timers.set(k, setTimeout(() => flush(k), WRITE_DELAY));
    setStatus();
  }

  function flushAll() {
    return Promise.all([...new Set([...timers.keys(), ...failed])].map(flush));
  }

  function writeMany(entries) {
    return Promise.all(entries.map(([k, v]) => write(k, v)));
  }

  async function readOld() {
    const { getDocs, collection } = fb.api;
    const snap = await getDocs(collection(fb.db, "users", fb.uid, OLD_KV));
    const out = [];
    snap.forEach((d) => {
      const v = d.data().v;
      if (typeof v === "string") out.push([d.id, v]);
    });
    return out;
  }

  async function copyFromOldIfEmpty() {
    if (mem.size) return;
    let old;
    try {
      old = await readOld();
    } catch (e) {
      return;
    }
    if (!old.length) return;
    old.forEach(([k, v]) => mem.set(k, v));
    try {
      await writeMany(old);
      toast("Started from a copy of your notes in the old version. Changes here don't touch the old version.", false, 12000);
    } catch (e) {
      lastError = explain(e, "");
      toast("Copied your notes from the old version, but couldn't save the copy yet (" + ((e && e.code) || "error") + "). Reload to try again.", true, 0);
    }
  }

  async function init() {
    fb = await window.fbReady;
    const { collection, onSnapshot } = fb.api;
    const loadingEl = document.getElementById("loading");
    await new Promise((resolve) => {
      let started = false;
      let cached = null;
      const start = (snap, offline) => {
        started = true;
        clearTimeout(slow);
        synced = !offline;
        snap.docs.forEach((d) => {
          remote.add(d.id);
          const v = d.data().v;
          if (typeof v === "string") mem.set(d.id, v);
        });
        if (offline) resolve();
        else copyFromOldIfEmpty().then(resolve);
      };
      const slow = setTimeout(() => {
        if (cached && cached.size) {
          start(cached, true);
          toast("Offline: showing the copy saved in this browser. Edits save when you reconnect.", false, 8000);
        } else {
          loadingEl.textContent = "Can't reach your saved notes yet. Still trying...";
        }
      }, 10000);
      onSnapshot(collection(fb.db, "users", fb.uid, KV), { includeMetadataChanges: true }, (snap) => {
        if (!started) {
          if (snap.metadata.fromCache) cached = snap;
          else start(snap);
          return;
        }
        snap.docChanges().forEach((ch) => {
          const k = ch.doc.id;
          if (!ch.doc.metadata.hasPendingWrites) {
            if (ch.type === "removed") remote.delete(k);
            else remote.add(k);
          }
          if (!synced && !snap.metadata.fromCache) synced = true;
          if (isBusy(k)) return;
          if (ch.type === "removed") {
            if (!mem.has(k)) return;
            mem.delete(k);
          } else {
            const v = ch.doc.data().v;
            if (typeof v !== "string" || mem.get(k) === v) return;
            mem.set(k, v);
          }
          notify(remoteListeners, k);
          notify(changeListeners, k);
        });
      }, (e) => {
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
      });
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
    get(k) { return mem.has(k) ? mem.get(k) : null; },
    set(k, v) {
      if (mem.get(k) === v) return;
      noteDroppedImages(mem.get(k), v);
      mem.set(k, v);
      schedule(k);
      notify(changeListeners, k);
    },
    remove(k) {
      if (!mem.has(k)) return;
      noteDroppedImages(mem.get(k), null);
      mem.delete(k);
      schedule(k);
      notify(changeListeners, k);
    },
    keys() { return [...mem.keys()]; },
    onRemoteChange(fn) { remoteListeners.add(fn); },
    onChange(fn) { changeListeners.add(fn); },
    fb() { return fb; }
  };
})();

const IMG_PREFIX = "fbimg:";
const IMG_CAP = 250 * 1000 * 1000; // per user; must match IMG_CAP() in firestore.rules
const MAX_IMAGE_BYTES = 700 * 1024;
const imgUrls = new Map();

function dataUrlToBlob(url) {
  const [head, body] = url.split(",");
  const type = (head.match(/data:([^;]+)/) || [])[1] || "application/octet-stream";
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
  if (!src || !src.startsWith(IMG_PREFIX)) return Promise.resolve(src);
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
    // The image and its line in the user's image-space count go in one batch:
    // the rules (firestore.rules) refuse either alone, and refuse a count over IMG_CAP
    const batch = api.writeBatch(fb.db);
    batch.set(ref, { type: blob.type || "image/webp", data, t: api.serverTimestamp() });
    batch.set(usageRef(), { bytes: api.increment(data.length), last: ref.id }, { merge: true });
    await batch.commit();
    imgUrls.set(ref.id, Promise.resolve(URL.createObjectURL(blob)));
    return IMG_PREFIX + ref.id;
  } catch (e) {
    if (e && e.code === "permission-denied" && data && await overImageCap(data.length)) {
      toast("You've used all " + IMG_CAP / 1e6 + " MB of image space, so this image wasn't saved.", true, 0);
    } else {
      toast("Couldn't save the image (" + ((e && e.code) || "error") + "). Try again.", true);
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
  } catch (e) {
    return false;
  }
}

// Deleting images. An image whose last reference leaves a note (deleted,
// cut, a page removed) is remembered in this browser, and deleted at the next
// start if no note uses it then: waiting keeps Undo working for this visit.
const ORPHANS_KEY = "todocal:img-orphans";
const IMG_REF = /fbimg:([A-Za-z0-9]+)/g;

function imageIds(v, into) {
  if (typeof v === "string" && v.includes(IMG_PREFIX)) for (const m of v.matchAll(IMG_REF)) into.add(m[1]);
  return into;
}

function loadOrphans() {
  try { return new Set(JSON.parse(localStorage.getItem(ORPHANS_KEY)) || []); } catch (e) { return new Set(); }
}

function saveOrphans(ids) {
  try {
    if (ids.size) localStorage.setItem(ORPHANS_KEY, JSON.stringify([...ids]));
    else localStorage.removeItem(ORPHANS_KEY);
  } catch (e) {}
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

function forgetOrphan(id) {
  const orphans = loadOrphans();
  orphans.delete(id);
  saveOrphans(orphans);
}

async function sweepImages() {
  const orphans = loadOrphans();
  // Only against the server's copy of the notes, never a stale offline one
  if (!orphans.size || !Store.synced() || !navigator.onLine) return;
  const used = new Set();
  Store.keys().forEach((k) => imageIds(Store.get(k), used));
  const fb = Store.fb(), api = fb.api;
  try {
    // The old version (/old/) keeps its own copy of the notes, sharing images
    if ([...orphans].some((id) => !used.has(id))) {
      const old = await api.getDocs(api.collection(fb.db, "users", fb.uid, "kv"));
      old.forEach((d) => imageIds(d.data().v, used));
    }
    for (const id of orphans) {
      if (!used.has(id)) {
        const ref = api.doc(fb.db, "users", fb.uid, "img", id);
        const snap = await api.getDoc(ref);
        if (snap.exists()) {
          // With its line in the image-space count, as the rules require
          const batch = api.writeBatch(fb.db);
          batch.delete(ref);
          batch.set(usageRef(), { bytes: api.increment(-snap.data().data.length), last: id }, { merge: true });
          await batch.commit();
        }
        imgUrls.delete(id);
      }
      forgetOrphan(id);
    }
  } catch (e) {
    // Whatever is left is tried again at the next start
  }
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
