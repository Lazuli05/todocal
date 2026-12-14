"use strict";
// Board: a freeform canvas of text boxes and images. Drag empty space to
// pan, Ctrl+scroll to zoom, the canvas grows as items move outward.
// T adds a text box at the mouse, D duplicates, Delete removes (with Undo).

function createVisionBoard(refs, storageKey) {
  const { view, addTextBtn, addImageBtn, zoomOut, zoomIn, zoomLabel, hint, stage, board, sizer, canvas, emptyEl } = refs;

  const MAX_IMAGE_SIDE = 1200;
  const DEFAULT_IMAGE_W = 320;
  const HINT_DEFAULT = IS_TOUCH ? "" : "T text box · D duplicate · Ctrl+V paste image · drag empty space to pan · Ctrl+scroll to zoom";
  const DEFAULT_FONT_SIZE = 13;
  const MIN_FONT_SIZE = 8;
  const MAX_FONT_SIZE = 72;
  const MIN_Z = 0.25, MAX_Z = 2;

  let items = [];
  let dragging = false;
  let selectedId = null;
  let zTop = 1;
  let cascade = 0;
  let zoom = 1;
  let W = 3000, H = 2000;
  const els = new Map();
  const boxFmt = new Map();

  const isActive = () => view.classList.contains("active");

  function setHint(msg, isError) {
    hint.textContent = msg || HINT_DEFAULT;
    hint.classList.toggle("error", !!isError);
  }

  // Canvas size follows the items, with room to grow, and the zoom level
  function resize() {
    const maxX = items.reduce((m, i) => Math.max(m, i.x + i.w), 0);
    const maxY = items.reduce((m, i) => Math.max(m, i.y + i.h), 0);
    W = Math.max(maxX + 1600, Math.ceil(board.clientWidth / zoom) + 400, 2400);
    H = Math.max(maxY + 1200, Math.ceil(board.clientHeight / zoom) + 400, 1600);
    sizer.style.width = W * zoom + "px";
    sizer.style.height = H * zoom + "px";
    canvas.style.width = W + "px";
    canvas.style.height = H + "px";
    canvas.style.transform = zoom === 1 ? "" : "scale(" + zoom + ")";
    zoomLabel.textContent = Math.round(zoom * 100) + "%";
  }

  function setZoom(z, cx, cy) {
    z = clamp(Math.round(z * 100) / 100, MIN_Z, MAX_Z);
    if (z === zoom) return;
    const rect = board.getBoundingClientRect();
    const px = cx === undefined ? board.clientWidth / 2 : cx - rect.left;
    const py = cy === undefined ? board.clientHeight / 2 : cy - rect.top;
    const bx = (board.scrollLeft + px) / zoom;
    const by = (board.scrollTop + py) / zoom;
    zoom = z;
    resize();
    board.scrollLeft = bx * zoom - px;
    board.scrollTop = by * zoom - py;
  }

  board.addEventListener("wheel", (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e.clientX, e.clientY);
  }, { passive: false });
  zoomIn.addEventListener("click", () => setZoom(zoom * 1.25));
  zoomOut.addEventListener("click", () => setZoom(zoom / 1.25));
  zoomLabel.addEventListener("click", () => setZoom(1));

  // Board coordinates of a point on screen
  function toBoard(clientX, clientY) {
    const rect = board.getBoundingClientRect();
    return {
      x: (clientX - rect.left + board.scrollLeft) / zoom,
      y: (clientY - rect.top + board.scrollTop) / zoom
    };
  }

  // Persistence
  function load() {
    try {
      const raw = Store.get(storageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      items = Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      items = [];
    }
    zTop = items.reduce((m, i) => Math.max(m, i.z || 0), 0) + 1;
  }

  let saveTimer;
  function save() {
    clearTimeout(saveTimer);
    Store.set(storageKey, JSON.stringify(items));
  }

  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 400);
  }

  function place(el, item) {
    el.style.left = item.x + "px";
    el.style.top = item.y + "px";
    el.style.width = item.w + "px";
    el.style.height = item.h + "px";
    el.style.zIndex = item.z || 1;
  }

  function buildEl(item) {
    const el = document.createElement("div");
    el.className = "item " + item.type;
    el.dataset.id = item.id;
    place(el, item);

    if (item.type === "image") {
      const img = document.createElement("img");
      imageUrl(item.src).then((url) => { if (url) img.src = url; });
      img.alt = "";
      img.draggable = false;
      el.appendChild(img);
    } else {
      const grip = document.createElement("div");
      grip.className = "grip";
      const box = document.createElement("div");
      box.dataset.placeholder = "Text...";
      box.style.fontSize = (item.fontSize || DEFAULT_FONT_SIZE) + "px";
      wireRichText(box, (html) => {
        item.html = html;
        saveSoon();
      });
      setRt(box, item.html !== undefined ? item.html : textToHtml(item.text || ""));
      box.addEventListener("focus", () => select(item.id));
      grip.appendChild(buildFmtBar(item, box));
      el.append(grip, box);
    }

    const del = document.createElement("button");
    del.className = "del";
    del.textContent = "✕";
    del.title = "Delete (Undo available)";
    del.addEventListener("click", (e) => {
      e.stopPropagation();
      removeItem(item.id);
    });
    el.append(del);
    ["n", "s", "e", "w", "nw", "ne", "sw", "se"].forEach((dir) => {
      const handle = document.createElement("div");
      handle.className = "handle";
      handle.dataset.dir = dir;
      el.appendChild(handle);
    });
    el.addEventListener("pointerdown", (e) => onDown(e, item, el));
    canvas.appendChild(el);
    els.set(item.id, el);
    return el;
  }

  function buildFmtBar(item, box) {
    const bar = document.createElement("div");
    bar.className = "fmt";
    const group = makeFmtGroup(() => box, "fmt-btn", true);
    boxFmt.set(item.id, group);
    const size = document.createElement("span");
    size.className = "fmt-size";
    const showSize = () => { size.textContent = item.fontSize || DEFAULT_FONT_SIZE; };
    const step = (dir) => {
      const cur = item.fontSize || DEFAULT_FONT_SIZE;
      const inc = (dir > 0 ? cur >= 24 : cur > 24) ? 2 : 1;
      item.fontSize = clamp(cur + dir * inc, MIN_FONT_SIZE, MAX_FONT_SIZE);
      box.style.fontSize = item.fontSize + "px";
      showSize();
      save();
    };
    const minus = makeFmtButton("−", "Smaller text", "fmt-btn", () => step(-1));
    const plus = makeFmtButton("+", "Larger text", "fmt-btn", () => step(1));
    const sep = document.createElement("span");
    sep.className = "fmt-sep";
    showSize();
    bar.append(...group.all, sep, minus, size, plus);
    return bar;
  }

  function render() {
    boxFmt.forEach(removeFmtGroup);
    boxFmt.clear();
    canvas.innerHTML = "";
    els.clear();
    items.forEach(buildEl);
    selectedId = null;
    updateEmpty();
    resize();
  }

  function updateEmpty() {
    emptyEl.classList.toggle("hidden", items.length > 0);
  }

  function select(id) {
    const active = document.activeElement;
    const el = els.get(id);
    if (isEditing(active) && el && !el.contains(active)) active.blur();
    selectedId = id;
    els.forEach((e, i) => e.classList.toggle("selected", i === id));
    const item = items.find((i) => i.id === id);
    if (item && item.z !== zTop - 1) {
      item.z = zTop++;
      el.style.zIndex = item.z;
      saveSoon();
    }
  }

  function deselect() {
    selectedId = null;
    els.forEach((e) => e.classList.remove("selected"));
  }

  function removeItem(id) {
    const idx = items.findIndex((i) => i.id === id);
    if (idx === -1) return;
    const item = items[idx];
    items.splice(idx, 1);
    const el = els.get(id);
    if (el) el.remove();
    els.delete(id);
    if (boxFmt.has(id)) {
      removeFmtGroup(boxFmt.get(id));
      boxFmt.delete(id);
    }
    if (selectedId === id) selectedId = null;
    updateEmpty();
    save();
    Undo.push(item.type === "image" ? "Image deleted." : "Text box deleted.", () => {
      if (items.some((i) => i.id === item.id)) return;
      items.splice(Math.min(idx, items.length), 0, item);
      buildEl(item);
      updateEmpty();
      save();
    });
  }

  function duplicate(id) {
    const src = items.find((i) => i.id === id);
    if (!src) return;
    const item = JSON.parse(JSON.stringify(src));
    item.id = uid();
    item.x += 24;
    item.y += 24;
    item.z = zTop++;
    items.push(item);
    buildEl(item);
    select(item.id);
    resize();
    save();
  }

  // Move and resize
  function onDown(e, item, el) {
    if (e.button !== undefined && e.button !== 0) return;
    if (e.target.closest(".del")) return;
    select(item.id);
    const dir = e.target.classList.contains("handle") ? e.target.dataset.dir : "";
    const isText = item.type === "text";
    const onGrip = !!e.target.closest(".grip") && !e.target.closest("button");
    if (!dir && isText && !onGrip) return;

    e.preventDefault();
    e.stopPropagation();
    const target = e.target;
    target.setPointerCapture(e.pointerId);
    dragging = true;

    const sx = e.clientX, sy = e.clientY;
    const ox = item.x, oy = item.y, ow = item.w, oh = item.h;
    const aspect = ow / oh;
    const minW = isText ? 60 : 20;
    const minH = isText ? 36 : 20;

    const move = (ev) => {
      const dx = (ev.clientX - sx) / zoom;
      const dy = (ev.clientY - sy) / zoom;
      if (dir) {
        let x = ox, y = oy, w = ow, h = oh;
        if (dir.includes("e")) w = Math.max(minW, ow + dx);
        if (dir.includes("s")) h = Math.max(minH, oh + dy);
        if (dir.includes("w")) {
          x = clamp(ox + dx, 0, ox + ow - minW);
          w = ow + ox - x;
        }
        if (dir.includes("n")) {
          y = clamp(oy + dy, 0, oy + oh - minH);
          h = oh + oy - y;
        }
        // Image corners keep the aspect ratio; edges stretch freely
        if (!isText && dir.length === 2) {
          h = w / aspect;
          if (dir.includes("n")) y = oy + oh - h;
          if (y < 0) {
            y = 0;
            h = oy + oh;
            w = h * aspect;
            if (dir.includes("w")) x = ox + ow - w;
          }
        }
        Object.assign(item, { x, y, w, h });
      } else {
        item.x = Math.max(0, ox + dx);
        item.y = Math.max(0, oy + dy);
      }
      place(el, item);
    };

    const up = () => {
      dragging = false;
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      resize();
      save();
    };

    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  }

  // Empty space: deselect, and drag to pan (middle button pans anywhere)
  board.addEventListener("pointerdown", (e) => {
    const onEmpty = e.target === board || e.target === sizer || e.target === canvas;
    if (!onEmpty && e.button !== 1) return;
    // Clicks on the scrollbars stay scrollbar clicks
    const rect = board.getBoundingClientRect();
    if (e.clientX - rect.left > board.clientWidth || e.clientY - rect.top > board.clientHeight) return;
    if (onEmpty) {
      deselect();
      if (document.activeElement && isEditing(document.activeElement)) document.activeElement.blur();
    }
    if (e.pointerType === "touch") return; // touch scrolls natively
    e.preventDefault();
    window.getSelection().removeAllRanges();
    const sx = e.clientX, sy = e.clientY, sl = board.scrollLeft, st = board.scrollTop;
    board.setPointerCapture(e.pointerId);
    board.classList.add("panning");
    const move = (ev) => {
      board.scrollLeft = sl - (ev.clientX - sx);
      board.scrollTop = st - (ev.clientY - sy);
    };
    const up = () => {
      board.classList.remove("panning");
      board.removeEventListener("pointermove", move);
      board.removeEventListener("pointerup", up);
      board.removeEventListener("pointercancel", up);
    };
    board.addEventListener("pointermove", move);
    board.addEventListener("pointerup", up);
    board.addEventListener("pointercancel", up);
  });

  // Adding items
  function startPosition(w, h, pos) {
    let x, y;
    if (pos) {
      x = pos.x - w / 2;
      y = pos.y - h / 2;
    } else {
      const off = (cascade++ % 6) * 24;
      x = (board.scrollLeft + board.clientWidth / 2) / zoom - w / 2 + off;
      y = (board.scrollTop + board.clientHeight / 2) / zoom - h / 2 + off;
    }
    return { x: Math.max(0, x), y: Math.max(0, y) };
  }

  function addImage(src, nw, nh, pos) {
    const w = Math.min(nw, DEFAULT_IMAGE_W);
    const h = w * nh / nw;
    const { x, y } = startPosition(w, h, pos);
    const item = { id: uid(), type: "image", x, y, w, h, z: zTop++, src };
    items.push(item);
    buildEl(item);
    select(item.id);
    updateEmpty();
    resize();
    save();
  }

  function addText(pos) {
    const w = 220, h = 120;
    const { x, y } = pos ? { x: Math.max(0, pos.x), y: Math.max(0, pos.y) } : startPosition(w, h);
    const item = { id: uid(), type: "text", x, y, w, h, z: zTop++, html: "", fontSize: DEFAULT_FONT_SIZE };
    items.push(item);
    const el = buildEl(item);
    select(item.id);
    updateEmpty();
    resize();
    save();
    el.querySelector(".rt").focus();
  }

  function readImage(file) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
          const w = Math.max(1, Math.round(img.naturalWidth * scale));
          const h = Math.max(1, Math.round(img.naturalHeight * scale));
          const c = document.createElement("canvas");
          c.width = w;
          c.height = h;
          c.getContext("2d").drawImage(img, 0, 0, w, h);
          c.toBlob((blob) => resolve(blob ? { blob, w, h } : null), "image/webp", 0.85);
        };
        img.onerror = () => resolve(null);
        img.src = reader.result;
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });
  }

  async function addFiles(files, pos) {
    for (const file of files) {
      const data = await readImage(file);
      if (!data) {
        setHint("That file couldn't be read as an image.", true);
        continue;
      }
      setHint("Uploading image...");
      const url = await uploadImage(data.blob);
      setHint();
      if (url) addImage(url, data.w, data.h, pos);
    }
  }

  addTextBtn.addEventListener("click", () => addText());
  addImageBtn.addEventListener("click", () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.multiple = true;
    input.onchange = () => {
      const files = [...input.files].filter((f) => f.type.startsWith("image/"));
      if (files.length) addFiles(files);
    };
    input.click();
  });

  let mouse = null;
  board.addEventListener("mousemove", (e) => { mouse = { cx: e.clientX, cy: e.clientY }; });
  board.addEventListener("mouseleave", () => { mouse = null; });

  document.addEventListener("paste", (e) => {
    if (!isActive()) return;
    const files = [...(e.clipboardData ? e.clipboardData.items : [])]
      .filter((i) => i.type.startsWith("image/"))
      .map((i) => i.getAsFile())
      .filter(Boolean);
    if (!files.length) return;
    e.preventDefault();
    addFiles(files);
  });

  stage.addEventListener("dragover", (e) => {
    if (![...e.dataTransfer.types].includes("Files")) return;
    e.preventDefault();
    stage.classList.add("dropping");
  });
  stage.addEventListener("dragleave", (e) => {
    if (!stage.contains(e.relatedTarget)) stage.classList.remove("dropping");
  });
  stage.addEventListener("drop", (e) => {
    e.preventDefault();
    stage.classList.remove("dropping");
    const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith("image/"));
    if (files.length) addFiles(files, toBoard(e.clientX, e.clientY));
  });

  document.addEventListener("keydown", (e) => {
    if (!isActive()) return;
    const active = document.activeElement;
    const typing = isEditing(active);
    const plain = !e.ctrlKey && !e.altKey && !e.metaKey;
    if (e.key === "Escape") {
      if (typing) active.blur();
      deselect();
    } else if ((e.key === "t" || e.key === "T") && !typing && plain) {
      e.preventDefault();
      addText(mouse ? toBoard(mouse.cx, mouse.cy) : null);
    } else if ((e.key === "d" || e.key === "D") && !typing && plain && selectedId) {
      e.preventDefault();
      duplicate(selectedId);
    } else if ((e.key === "Delete" || e.key === "Backspace") && selectedId && !typing) {
      e.preventDefault();
      removeItem(selectedId);
    }
  });

  window.addEventListener("resize", () => { if (isActive()) resize(); });

  load();
  render();
  setHint();

  // Reload from storage (an import, Undo, or another device's edit).
  // Skipped mid-drag or while typing on this board; the local edit wins.
  function reload() {
    if (dragging || (document.activeElement && canvas.contains(document.activeElement))) return;
    load();
    render();
  }

  function focusItem(id) {
    const el = els.get(id);
    if (!el) return;
    select(id);
    resize();
    const item = items.find((i) => i.id === id);
    board.scrollLeft = item.x * zoom - board.clientWidth / 2 + item.w * zoom / 2;
    board.scrollTop = item.y * zoom - board.clientHeight / 2 + item.h * zoom / 2;
    setTimeout(() => flashEl(el), 50);
  }

  return { reload, resize, focusItem };
}
