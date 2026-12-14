"use strict";
// Storage for the new version. Notes, days, pages and boards are saved in
// Firestore under users/<uid>/kv2/<key> (body {v: string, t}), apart from the
// old version's users/<uid>/kv/<key>, so trying the new version never changes
// the old one. The first time the new version opens it starts from a copy of
// the old version's data. Firebase is set up by the module script at the end
// of index.html, which resolves window.fbReady once signed in.

const KV = "kv2";     // this version's collection
const OLD_KV = "kv";  // the old version's (only ever read here)

let fbResolve;
window.fbReady = new Promise((r) => { fbResolve = r; });
window.fbResolve = (v) => fbResolve(v);

const Store = (() => {
  const mem = new Map();             // key -> string value
  const timers = new Map();          // key -> pending write timer
  const inflight = new Set();        // keys being written right now
  const dirty = new Set();           // keys changed again while being written
  const failed = new Set();          // keys whose last write failed (retried)
  const remoteListeners = new Set(); // fn(key): change from another tab or device
  const changeListeners = new Set(); // fn(key): any change, local or remote
  const WRITE_DELAY = 1000;
  let fb = null;                     // {db, uid, auth, api} from the module script
  let lastError = "";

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
      const { setDoc, deleteDoc, serverTimestamp } = fb.api;
      if (mem.has(k)) await setDoc(ref(k), { v: mem.get(k), t: serverTimestamp() });
      else await deleteDoc(ref(k));
      failed.delete(k);
      if (lastError && !failed.size) {
        lastError = "";
        toastEl.hidden = true;
      }
    } catch (e) {
      failed.add(k);
      lastError = explain(e, k);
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

  // Write many keys at once (null value = delete), in batches that stay
  // under Firestore's 500-write and 10 MB request limits
  async function writeMany(entries) {
    const { writeBatch, serverTimestamp } = fb.api;
    let batch = writeBatch(fb.db), n = 0, bytes = 0;
    const commits = [];
    for (const [k, v] of entries) {
      const size = v == null ? 0 : v.length * 2;
      if (n && (n >= 400 || bytes + size > 8e6)) {
        commits.push(batch.commit());
        batch = writeBatch(fb.db);
        n = bytes = 0;
      }
      if (v == null) batch.delete(ref(k));
      else batch.set(ref(k), { v, t: serverTimestamp() });
      n++;
      bytes += size;
    }
    if (n) commits.push(batch.commit());
    await Promise.all(commits);
  }

  // The old version's saved data, as [key, value] pairs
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

  // First open of the new version: start from a copy of the old one's data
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

  // Replace everything in the new version with a fresh copy of the old one
  async function recopyFromOld() {
    await flushAll();
    const old = await readOld();
    const oldKeys = new Set(old.map(([k]) => k));
    const entries = old.slice();
    [...mem.keys()].forEach((k) => { if (!oldKeys.has(k)) entries.push([k, null]); });
    await writeMany(entries);
  }

  // Resolves once signed in and the saved data has loaded
  async function init() {
    fb = await window.fbReady;
    const { collection, onSnapshot } = fb.api;
    const loadingEl = document.getElementById("loading");
    await new Promise((resolve) => {
      let started = false;
      let cached = null; // this browser's saved copy, used only when offline
      const start = (snap, offline) => {
        started = true;
        clearTimeout(slow);
        snap.docs.forEach((d) => {
          const v = d.data().v;
          if (typeof v === "string") mem.set(d.id, v);
        });
        if (offline) resolve();
        else copyFromOldIfEmpty().then(resolve);
      };
      // Wait for the server's copy, so a new device never opens (and gets
      // typed into) an empty or stale page. Offline after 10 s: open this
      // browser's copy if it has one.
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
        // Later deliveries: edits from another tab or device (our own
        // writes echo back here too, with the value we already hold)
        snap.docChanges().forEach((ch) => {
          const k = ch.doc.id;
          if (isBusy(k)) return; // our own newer edit wins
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
          // Signed in, but the account isn't allowed in (e.g. an unverified email)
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
    // Save straight away when the page is hidden or closed
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flushAll();
    });
    window.addEventListener("pagehide", flushAll);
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
    recopyFromOld,
    isIdle() { return !timers.size && !inflight.size && !failed.size; },
    get(k) { return mem.has(k) ? mem.get(k) : null; },
    set(k, v) {
      if (mem.get(k) === v) return;
      mem.set(k, v);
      schedule(k);
      notify(changeListeners, k);
    },
    remove(k) {
      if (!mem.has(k)) return;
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

// Images on boards are their own Firestore documents (users/<uid>/img/<id>,
// body {type, data: base64}); a board item's src is "fbimg:<id>". Both
// versions share these: images are only ever added, never changed or
// deleted, so a board copied from the old version keeps its pictures.
const IMG_PREFIX = "fbimg:";
const MAX_IMAGE_BYTES = 700 * 1024; // base64 grows it by a third; docs cap at 1 MB
const imgUrls = new Map();          // id -> Promise<blob URL | null>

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

// Displayable URL for a board image's src (plain URLs pass through)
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

// Data URL for a board image's src (for Export)
async function imageDataUrl(src) {
  if (!src || !src.startsWith(IMG_PREFIX)) return src;
  const d = await readImageDoc(src.slice(IMG_PREFIX.length)).catch(() => null);
  return d ? "data:" + d.type + ";base64," + d.data : src;
}

// Save an image; resolves its src ("fbimg:<id>"), or null (with a message)
async function uploadImage(blob) {
  if (blob.size > MAX_IMAGE_BYTES) {
    toast("That image is too big to save (over 700 KB after shrinking).", true);
    return null;
  }
  try {
    const fb = Store.fb();
    const ref = fb.api.doc(fb.api.collection(fb.db, "users", fb.uid, "img"));
    await fb.api.setDoc(ref, { type: blob.type || "image/webp", data: await blobToBase64(blob), t: fb.api.serverTimestamp() });
    imgUrls.set(ref.id, Promise.resolve(URL.createObjectURL(blob)));
    return IMG_PREFIX + ref.id;
  } catch (e) {
    toast("Couldn't save the image (" + ((e && e.code) || "error") + "). Try again.", true);
    return null;
  }
}

async function signOutNow() {
  if (!Store.isIdle()) await Store.flushAll();
  const fb = Store.fb();
  if (fb) await fb.api.signOut(fb.auth);
  location.reload();
}

// Switching versions: todocal.ca opens whichever version you used last
const VERSION_KEY = "todocal:version";

async function switchToOldVersion() {
  if (!Store.isIdle()) await Store.flushAll();
  try { localStorage.setItem(VERSION_KEY, "old"); } catch (e) {}
  location.href = "/";
}

async function recopyFromOldVersion() {
  const ok = await askConfirm(
    "Replace everything in the new version with a fresh copy of the old version? Changes you made in the new version are lost. The old version isn't changed.",
    "Replace");
  if (!ok) return;
  toast("Copying from the old version...", false, 0);
  try {
    await Store.recopyFromOld();
    location.reload();
  } catch (e) {
    toast("Couldn't finish copying from the old version (" + ((e && e.code) || "error") + "). Try again; the old version isn't changed.", true, 0);
  }
}
