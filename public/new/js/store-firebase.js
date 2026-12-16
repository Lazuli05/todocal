"use strict";

const KV = "kv2";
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
  const remoteListeners = new Set();
  const changeListeners = new Set();
  const WRITE_DELAY = 1000;
  let fb = null;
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
        snap.docs.forEach((d) => {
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

const IMG_PREFIX = "fbimg:";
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

async function switchToOldVersion() {
  if (!Store.isIdle()) await Store.flushAll();
  location.href = "/old/";
}
