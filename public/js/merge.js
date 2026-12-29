"use strict";

const mergeHtml = (() => {
  const LETTERS = /<span data-(?:kind|dt|cd)(?:"[^"]*"|[^">])*>[^<]*<\/span>|<(?:"[^"]*"|[^">])*>|&#?\w+;|[^]/gu;
  const WORDS = new RegExp(LETTERS.source.replace(/\[\^\]$/, "[\\p{L}\\p{N}_'’]+|[^]"), "gu");
  const FAMILY = { h1: "p", h2: "p", h3: "p", h4: "p", h5: "p", h6: "p", ol: "ul", th: "td" };
  const VOID = /^<(img|br|hr|input|col)\b/;
  const BLOCK = /^<(p|pre|ul|li|td|tr|table|tbody|blockquote|div)>$/;
  const LIMIT = 1500;
  const isTag = (s) => s[0] === "<" && s.length > 1;
  const isOpen = (s) => isTag(s) && s[1] !== "/" && !VOID.test(s) && !s.endsWith("</span>");
  const isClose = (s) => s.startsWith("</");

  function keyOf(token) {
    if (!isTag(token)) return token;
    if (token.endsWith("</span>") && token.length > 7) return token.replace(/>[^<]*<\/span>$/, "");
    const [, slash, name] = token.match(/^<(\/?)([\w-]*)/);
    const source = !slash && token.match(/ (?:source|src)="[^"]*"/);
    return "<" + slash + (FAMILY[name] || name) + (source || "") + ">";
  }

  function read(html, tokens) {
    const text = html.match(tokens) || [];
    return { text, keys: text.map(keyOf) };
  }

  function match(a, b, hit) {
    let s = 0, m = a.length, n = b.length;
    for (; s < m && s < n && a[s] === b[s]; s++) hit(s, s);
    while (m > s && n > s && a[m - 1] === b[n - 1]) hit(--m, --n);
    m -= s;
    n -= s;
    if (!m || !n) return;
    const max = Math.min(m + n, LIMIT), mid = max + 1, v = new Int32Array(2 * max + 3), trace = [];
    const from = (v, k, d) => (k === -d || (k !== d && v[mid + k - 1] < v[mid + k + 1]) ? k + 1 : k - 1);
    for (let d = 0; d <= max; d++) {
      trace.push(v.slice());
      for (let k = -d; k <= d; k += 2) {
        const p = from(v, k, d);
        let x = d && v[mid + p] + (p < k), y = x - k;
        while (x < m && y < n && a[s + x] === b[s + y]) { x++; y++; }
        v[mid + k] = x;
        if (x < m || y < n) continue;
        for (; d >= 0; d--) {
          const k = x - y, p = from(trace[d], k, d), px = d && trace[d][mid + p], py = d && px - p;
          while (x > px && y > py) hit(s + --x, s + --y);
          x = px;
          y = py;
        }
        return;
      }
    }
  }

  function chunks(keys) {
    const out = [];
    let at = 0;
    keys.forEach((k, i) => {
      if (k !== "</p>" && k !== "</pre>" && i < keys.length - 1) return;
      out.push({ at, key: keys.slice(at, i + 1).join("\0") });
      at = i + 1;
    });
    return out;
  }

  function balanced(keys, from, to) {
    if (!isOpen(keys[from]) || !isClose(keys[to - 1])) return false;
    let depth = 0;
    for (let i = from; i < to; i++) {
      depth += isOpen(keys[i]) - isClose(keys[i]);
      if (depth < 0) return false;
    }
    return !depth;
  }

  function slide(keys, to, back) {
    for (let p = 0, q; p < keys.length; p = q + 1) {
      for (q = p; q < keys.length && to[q] < 0; q++);
      const r = p ? to[p - 1] : -1;
      if (q === p || (q < keys.length ? to[q] : back.length) !== r + 1 || balanced(keys, p, q)) continue;
      for (const way of [-1, 1]) {
        let n = 1;
        for (; n < 500; n++) {
          const i = way < 0 ? p - n : q + n - 1, j = way < 0 ? q - n : p + n - 1;
          if (i < 0 || i >= keys.length || to[i] !== (way < 0 ? r + 1 - n : r + n) || keys[i] !== keys[j]) n = 500;
          else if (balanced(keys, p + way * n, q + way * n)) break;
        }
        if (n >= 500) continue;
        for (let k = 1; k <= n; k++) {
          const i = way < 0 ? p - k : q + k - 1, j = way < 0 ? q - k : p + k - 1;
          to[j] = to[i];
          back[to[j]] = j;
          to[i] = -1;
        }
        if (way > 0) q += n;
        break;
      }
    }
  }

  function align(a, b, letters) {
    const to = new Int32Array(a.length).fill(-1), back = new Int32Array(b.length).fill(-1);
    const hit = (i, j) => { to[i] = j; back[j] = i; };
    const [x, y] = [chunks(a), chunks(b)];
    match(x.map((c) => c.key), y.map((c) => c.key), (i, j) => {
      const end = x[i + 1]?.at ?? a.length;
      for (let n = 0; x[i].at + n < end; n++) hit(x[i].at + n, y[j].at + n);
    });
    for (let i = 0, j = 0; i < a.length || j < b.length;) {
      if (i < a.length && to[i] >= 0 && to[i] === j) { i++; j++; continue; }
      let p = i, q = j;
      while (p < a.length && to[p] < 0) p++;
      while (q < b.length && back[q] < 0) q++;
      const [s, t] = [i, j];
      match(a.slice(i, p), b.slice(j, q), (m, n) => hit(s + m, t + n));
      i = p;
      j = q;
      for (; i < a.length && to[i] === j; i++) j++;
    }
    for (let i = 0, j; i < a.length && !letters; i = j) {
      for (j = i + 1; j < a.length && to[i] >= 0 && to[j] === to[j - 1] + 1; j++);
      const split = to[i] > 0 && i > 0 && j < a.length && to[j - 1] < b.length - 1;
      if (split && a.slice(i, j).every((k) => !isTag(k) && !/[\p{L}\p{N}]/u.test(k))) for (let k = i; k < j; k++) {
        back[to[k]] = -1;
        to[k] = -1;
      }
    }
    slide(a, to, back);
    slide(b, back, to);
    return to;
  }

  function side(base, { text, keys }, letters) {
    const to = align(base.keys, keys, letters), adds = new Map(), n = to.length;
    const cut = new Int32Array(n + 1), put = new Int32Array(n + 2);
    for (let i = 0, j = 0, gap = 0; i <= n; i++) {
      if (i < n && to[i] < 0) continue;
      const end = i < n ? to[i] : text.length;
      if (end > j) adds.set(gap, text.slice(j, end).join(""));
      j = end + 1;
      gap = i + 1;
    }
    for (let i = 0; i <= n; i++) {
      if (i < n) cut[i + 1] = cut[i] + (to[i] < 0);
      put[i + 1] = put[i] + adds.has(i);
    }
    return { text, to, adds, cut, put };
  }

  function rescue(keys, sides) {
    const saved = new Uint8Array(keys.length), stack = [];
    keys.forEach((k, j) => {
      if (isOpen(k)) stack.push(j);
      if (!isClose(k)) return;
      const i = stack.pop();
      if (i == null || !BLOCK.test(keys[i])) return;
      for (const [one, other] of [sides, [...sides].reverse()]) {
        const erased = one.cut[j + 1] - one.cut[i] === j + 1 - i;
        if (!erased || other.to[i] < 0 || other.to[j] < 0 || other.put[j + 1] === other.put[i + 1]) continue;
        if (keys[i] === "<p>" || keys[i] === "<pre>") saved.fill(1, i, j + 1);
        else saved[i] = saved[j] = 1;
      }
    });
    return saved;
  }

  function attributes(tag) {
    return Object.fromEntries([...tag.matchAll(/ ([\w:-]+)(?:="([^"]*)")?/g)].map(([, k, v = ""]) => [k, v]));
  }

  function resolve(was, mine, theirs) {
    if (mine === was) return theirs;
    if (theirs === was || theirs === mine || !isTag(mine) || mine.endsWith("</span>")) return mine;
    const name = (s) => s.match(/^<\/?[\w-]+/)[0], [a, b, c] = [was, mine, theirs].map(attributes);
    let out = name(mine) === name(was) ? name(theirs) : name(mine);
    for (const k in { ...c, ...b }) {
      const v = b[k] === a[k] ? c[k] : b[k];
      if (v != null) out += " " + k + '="' + v + '"';
    }
    return out + ">";
  }

  function weave(base, mine, theirs) {
    const fine = [base, mine, theirs].map((s) => read(s, LETTERS)), was = fine.shift(), sides = fine.map((s) => side(was, s, true)), out = [];
    if (sides.some(({ adds, cut }) => adds.size && cut[was.text.length])) return null;
    for (let i = 0; i <= was.text.length; i++) {
      out.push(...sides.map(({ adds }) => adds.get(i)));
      if (sides.every(({ to }) => to[i] >= 0)) out.push(resolve(was.text[i], ...sides.map(({ to, text }) => text[to[i]])));
    }
    return out.join("");
  }

  function both(mine, theirs, unsure) {
    if (!mine || !theirs || mine === theirs) return mine || theirs || "";
    if (!unsure) return null;
    const [a, b] = [mine, theirs].map((s) => s.replace(/(<\/\w+>)+$/, ""));
    return mine.startsWith(b) ? mine : theirs.startsWith(a) ? theirs : null;
  }

  function prose(was, mine, theirs, unsure) {
    const base = read(was, WORDS), n = base.text.length, sides = [mine, theirs].map((s) => side(base, read(s, WORDS)));
    const saved = rescue(base.keys, sides), out = [];
    for (let i = 0; i <= n; i++) {
      let end = i, rescued = 0;
      for (; end < n && sides.some(({ to }) => to[end] < 0); end++) rescued ||= saved[end];
      const old = base.text.slice(i, end).join("");
      const now = sides.map(({ to, text }) => text.slice(i ? to[i - 1] + 1 : 0, end < n ? to[end] : text.length).join(""));
      let part = rescued ? null : now[0] === old ? now[1] : now[1] === old ? now[0] : (old && now.includes("") ? null : both(...now, unsure)) ?? weave(old, ...now);
      if (part == null) {
        part = "";
        for (let k = i; k <= end; k++) {
          const [x, y] = sides.map(({ adds }) => adds.get(k));
          part += both(x, y, unsure) ?? x + (old && /[^\s>]$/.test(x) && /^[^\s<]/.test(y) ? " " : "") + y;
          const [a, b] = sides.map(({ to, text }) => (k < end && to[k] >= 0 ? text[to[k]] : null));
          if (saved[k] ? a ?? b : a && b) part += resolve(base.text[k], a ?? base.text[k], b ?? base.text[k]);
        }
      }
      out.push(part);
      i = end;
      if (i < n) out.push(resolve(base.text[i], ...sides.map(({ to, text }) => text[to[i]])));
    }
    return parse(out.join("")).innerHTML;
  }

  const EMPTY = "<p></p>";
  const isBlank = (html) => html === "" || html === EMPTY;
  const id = (r, c) => r + "|" + c;

  function parse(html) {
    const t = document.createElement("template");
    t.innerHTML = html;
    return t;
  }

  function grid(table) {
    const slots = [], cells = [], widths = [];
    [...table.rows].forEach((tr, r) => {
      let c = 0;
      slots[r] ||= [];
      for (const el of tr.cells) {
        while (slots[r][c]) c++;
        const cell = { r, c, html: el.innerHTML || EMPTY, tag: el.cloneNode().outerHTML.replace(/<\/\w+>$/, "") };
        cells.push(cell);
        const own = (el.getAttribute("colwidth") || "").split(",");
        for (let x = 0; x < el.colSpan; x++) {
          widths[c + x] ||= +own[x] || 0;
          for (let y = 0; y < el.rowSpan && r + y < table.rows.length; y++) (slots[r + y] ||= [])[c + x] ||= cell;
        }
        c += el.colSpan;
      }
    });
    const width = Math.max(0, ...slots.map((row) => row.length));
    slots.forEach((row, r) => {
      for (let c = 0; c < width; c++) if (!row[c]) cells.push((row[c] = { r, c, html: EMPTY, tag: "<td>" }));
    });
    return { slots, cells, widths: Array.from({ length: width }, (_, c) => widths[c] || 0) };
  }

  const wordsOf = (html) => html.replace(/<[^>]*>/g, " ").match(/[\p{L}\p{N}]+/gu) || [];

  function alike(a, b) {
    if (!a.key || !b.key) return a.key ? 0.4 : 0.5;
    if (a.key === b.key) return 1;
    const count = new Map();
    let same = 0;
    for (const w of a.words) count.set(w, (count.get(w) || 0) + 1);
    for (const w of b.words) if (count.get(w)) { same++; count.set(w, count.get(w) - 1); }
    return same ? 0.5 + same / (a.words.length + b.words.length) : 0.3;
  }

  function pair(a, b, score) {
    const to = Array(a.length).fill(-1), fixed = new Map(), taken = new Set();
    const once = (list) => {
      const at = new Map();
      list.forEach(({ key }, i) => key && at.set(key, at.has(key) ? -1 : i));
      return at;
    };
    const right = once(b);
    for (const [key, i] of once(a)) if (i >= 0 && right.get(key) >= 0) { fixed.set(i, right.get(key)); taken.add(right.get(key)); }
    let s = 0, m = a.length, n = b.length;
    for (; s < m && s < n && a[s].key && a[s].key === b[s].key; s++) to[s] = s;
    while (m > s && n > s && a[m - 1].key && a[m - 1].key === b[n - 1].key) to[--m] = --n;
    const best = Array.from({ length: m - s + 1 }, () => new Float64Array(n - s + 1));
    const value = (i, j) => (fixed.has(i) || taken.has(j) ? (fixed.get(i) === j ? 1 : -1e9) : score(a[i], b[j]));
    const gain = best.map(() => []);
    for (let i = m - 1; i >= s; i--) for (let j = n - 1; j >= s; j--) {
      const both = (gain[i - s][j - s] = value(i, j) + best[i - s + 1][j - s + 1]);
      best[i - s][j - s] = Math.max(both, best[i - s + 1][j - s], best[i - s][j - s + 1]);
    }
    for (let i = s, j = s; i < m && j < n;) {
      const top = best[i - s][j - s];
      if (gain[i - s][j - s] >= top - 1e-9) to[i++] = j++;
      else if (best[i - s][j - s + 1] >= top - 1e-9) j++;
      else i++;
    }
    for (const [i, j] of fixed) if (to[i] < 0 && !to.includes(j)) to[i] = j;
    return to;
  }

  function rowsOf({ slots, cells }) {
    const own = slots.map(() => []);
    for (const c of cells) if (!isBlank(c.html)) own[c.r].push(c.html);
    return own.map((list) => ({ key: list.sort().join("\0"), words: list.flatMap(wordsOf) }));
  }

  function columnsOf({ slots, widths }, rows) {
    return widths.map((_, c) => {
      const own = rows.map((r) => (slots[r][c].c === c && slots[r][c].r === r ? slots[r][c].html : null));
      const list = own.map((html) => (html == null || isBlank(html) ? "" : html));
      return { own: own.map((html, i) => (html == null ? null : { key: list[i], words: wordsOf(list[i]) })), key: list.some(Boolean) ? list.join("\0") : "" };
    });
  }

  function alikeColumns(a, b) {
    const sum = a.own.reduce((sum, x, i) => sum + (x && b.own[i] ? alike(x, b.own[i]) : x || b.own[i] ? 0.2 : 0.5), 0);
    return sum / (a.own.length || 1) || 0.1;
  }

  function name(count, to, mark) {
    const names = Array.from({ length: count }, (_, i) => mark + i);
    to.forEach((j, i) => { if (j >= 0) names[j] = "b" + i; });
    return names;
  }

  function locate(g, rows, cols) {
    const r = new Map(rows.map((k, i) => [k, i])), c = new Map(cols.map((k, i) => [k, i]));
    const at = (row, col) => g.slots[r.get(row)]?.[c.get(col)];
    const label = (cell) => cell && id(rows[cell.r], cols[cell.c]);
    return { ...g, rows, cols, at, label, width: (col) => g.widths[c.get(col)] };
  }

  function unify(mine, theirs, a, b, unsure) {
    const gaps = (names) => {
      const out = new Map();
      let last = "";
      names.forEach((k, i) => {
        if (k[0] === "b") last = k;
        else out.set(last, [...(out.get(last) || []), i]);
      });
      return out;
    };
    const other = gaps(theirs);
    for (const [gap, list] of gaps(mine)) {
      const near = other.get(gap) || [];
      if (unsure) pair(list.map((i) => a[i]), near.map((j) => b[j]), (x, y) => (x.own ? 0.5 : alike(x, y))).forEach((j, i) => { if (j >= 0) theirs[near[j]] = mine[list[i]]; });
      else for (const i of list) {
        const j = near.find((j) => a[i].key && a[i].key === b[j].key && theirs[j][0] === "t");
        if (j != null) theirs[j] = mine[i];
      }
    }
  }

  function order(base, mine, theirs, keep) {
    const known = (list, other) => list.filter((k) => other.includes(k)).join();
    const moved = known(mine, base) !== known(base, mine), out = [...(moved ? mine : theirs)];
    let last = -1;
    for (const k of moved ? theirs : mine) {
      const at = out.indexOf(k);
      if (at >= 0) { last = at; continue; }
      last++;
      while (moved && k[0] === "t" && out[last]?.[0] === "m") last++;
      out.splice(last, 0, k);
    }
    return out.filter(keep);
  }

  function styles(tag) {
    return Object.fromEntries((attributes(tag).style || "").split(";").map((s) => s.split(/:(.*)/s).map((v) => v?.trim())).filter(([k, v]) => k && v));
  }

  function cellTag(was, mine, theirs, extra) {
    const tag = resolve(was, mine, theirs), attrs = attributes(tag), [a, b, c] = [was, mine, theirs].map(styles);
    const style = Object.keys({ ...c, ...b }).map((k) => [k, b[k] === a[k] ? c[k] : b[k]]).filter(([, v]) => v != null).map(([k, v]) => k + ": " + v + ";").join(" ");
    delete attrs.colwidth;
    delete attrs.style;
    const all = { ...attrs, ...extra, style };
    return tag.match(/^<\w+/)[0] + Object.entries(all).filter(([k, v]) => v != null && v !== "" && !(/^(col|row)span$/.test(k) && v < 2)).map(([k, v]) => " " + k + '="' + v + '"').join("") + ">";
  }

  function mergeTable(was, mine, theirs, unsure) {
    const [b, m, t] = [was, mine, theirs].map(grid), br = rowsOf(b);
    const [mr, tr] = [m, t].map(rowsOf), [rm, rt] = [mr, tr].map((rows) => pair(br, rows, alike));
    const columns = (g, to) => {
      const used = to.map((j, i) => [i, j]).filter(([, j]) => j >= 0);
      const own = columnsOf(g, used.map(([, j]) => j));
      return [own, pair(columnsOf(b, used.map(([i]) => i)), own, alikeColumns)];
    };
    const [[mc, cm], [tc, ct]] = [columns(m, rm), columns(t, rt)];
    const names = [name(m.slots.length, rm, "m"), name(t.slots.length, rt, "t"), name(m.widths.length, cm, "m"), name(t.widths.length, ct, "t")];
    unify(names[0], names[1], mr, tr, unsure);
    unify(names[2], names[3], mc, tc, unsure);
    const B = locate(b, br.map((_, i) => "b" + i), b.widths.map((_, i) => "b" + i));
    const M = locate(m, names[0], names[2]), T = locate(t, names[1], names[3]);
    const saved = { rows: new Set(), cols: new Set() };
    for (const [one, other] of [[M, T], [T, M]]) for (const cell of one.cells) {
      const row = one.rows[cell.r], col = one.cols[cell.c];
      if (isBlank(cell.html) || cell.html === B.at(row, col)?.html) continue;
      if (row[0] === "b" && !other.rows.includes(row)) saved.rows.add(row);
      if (col[0] === "b" && !other.cols.includes(col)) saved.cols.add(col);
    }
    const lines = (axis) => order(B[axis], M[axis], T[axis], (k) => k[0] !== "b" || (M[axis].includes(k) && T[axis].includes(k)) || saved[axis].has(k));
    const rows = lines("rows"), cols = lines("cols");
    if (!rows.length || !cols.length) return "";
    const alive = (label) => { const [r, c] = label.split("|"); return rows.includes(r) && cols.includes(c); };
    const mostly = (list, test) => list.filter(test).length * 2 > list.length;
    const joinedCols = new Set(), joinedRows = new Set();
    for (const s of [M, T]) {
      s.cols.forEach((k, c) => { if (k[0] !== "b" && c && mostly(s.slots, (row) => row[c].c < c)) joinedCols.add(k); });
      s.rows.forEach((k, r) => { if (k[0] !== "b" && r && mostly(s.slots[r], (cell) => cell.r < r)) joinedRows.add(k); });
    }
    const labels = [];
    rows.forEach((r, y) => {
      labels[y] = [];
      cols.forEach((c, x) => {
        const [bl, ml, tl] = [B, M, T].map((s) => s.label(s.at(r, c)));
        const joined = joinedCols.has(c) && x ? labels[y][x - 1] : joinedRows.has(r) && y ? labels[y - 1][x] : id(r, c);
        labels[y][x] = ml && tl ? (ml === bl ? tl : ml) : ml || tl || joined;
      });
    });
    const find = (s, label) => {
      const cell = s.at(...label.split("|")), own = s.label(cell);
      return cell && (own === label || !alive(own)) ? cell : null;
    };
    const parts = (label) => [B, M, T].map((s) => find(s, label));
    const content = (label) => {
      const [x, y, z] = parts(label).map((cell) => cell?.html);
      if (y == null || z == null) return y ?? z ?? EMPTY;
      if (y === x || y === z) return z;
      if (z === x || isBlank(z)) return y;
      if (isBlank(y)) return z;
      return merge(x == null || isBlank(x) ? "" : x, y, z, unsure) || EMPTY;
    };
    const group = () => {
      const out = new Map();
      labels.forEach((line, y) => line.forEach((label, x) => {
        const g = out.get(label);
        if (!g) return out.set(label, { label, x, y, right: x + 1, bottom: y + 1, size: 1 });
        g.x = Math.min(g.x, x);
        g.right = Math.max(g.right, x + 1);
        g.bottom = y + 1;
        g.size++;
      }));
      return out;
    };
    let groups;
    for (let changed = true; changed;) {
      changed = false;
      groups = group();
      for (const g of groups.values()) {
        if ((g.right - g.x) * (g.bottom - g.y) === g.size) continue;
        const inside = [], own = [];
        for (let y = g.y; y < g.bottom; y++) for (let x = g.x; x < g.right; x++) (labels[y][x] === g.label ? own : inside).push([y, x]);
        if (inside.every(([y, x]) => groups.get(labels[y][x]).size === 1 && isBlank(content(labels[y][x])))) for (const [y, x] of inside) labels[y][x] = g.label;
        else {
          const spare = own.filter(([y, x]) => id(rows[y], cols[x]) !== g.label);
          for (const [y, x] of spare.length < own.length ? spare : own.slice(1)) labels[y][x] = id(rows[y], cols[x]);
        }
        changed = true;
        break;
      }
    }
    for (const g of groups.values()) g.html = content(g.label);
    for (const s of [M, T]) for (const cell of s.cells) {
      const label = s.label(cell), old = find(B, label)?.html;
      if (groups.has(label) || !alive(label) || isBlank(cell.html) || cell.html === old) continue;
      const [r, c] = label.split("|"), g = groups.get(labels[rows.indexOf(r)][cols.indexOf(c)]);
      if (parts(g.label).some((p, i) => i && p === cell)) continue;
      g.html = isBlank(g.html) ? cell.html : old == null || isBlank(old) ? g.html + cell.html : merge(old, g.html, cell.html, unsure);
    }
    const widths = cols.map((c) => {
      const [x, y, z] = [B, M, T].map((s) => s.width(c));
      return (y == null ? z : z == null || y !== x ? y : z) || 0;
    });
    const total = widths.reduce((sum, w) => sum + (w || 25), 0);
    let out = '<table style="' + (widths.every(Boolean) ? "width: " : "min-width: ") + total + 'px;"><colgroup>';
    for (const w of widths) out += '<col style="' + (w ? "width: " + w : "min-width: 25") + 'px;">';
    out += "</colgroup><tbody>";
    rows.forEach((_, y) => {
      out += "<tr>";
      for (const g of [...groups.values()].filter((g) => g.y === y).sort((a, b) => a.x - b.x)) {
        const [x, m, t] = parts(g.label).map((cell) => cell?.tag), own = widths.slice(g.x, g.right), any = m ?? t ?? x ?? "<td>";
        const tag = cellTag(x ?? "<td>", m ?? (x && t ? x : any), t ?? (x && m ? x : any), { colspan: g.right - g.x, rowspan: g.bottom - g.y, colwidth: own.some(Boolean) ? own.join() : null });
        out += tag + g.html + "</" + tag.match(/^<(\w+)/)[1] + ">";
      }
      out += "</tr>";
    });
    return out + "</tbody></table>";
  }

  function matchTables(from, to) {
    const list = [from, to].map((tables) => tables.map((t) => {
      const cells = [...t.querySelectorAll("td,th")].map((c) => c.innerHTML);
      return { html: t.outerHTML, cells, words: cells.flatMap(wordsOf), shape: t.rows.length + "x" + (t.rows[0]?.cells.length || 0) };
    }));
    const out = Array(from.length).fill(-1), scores = [];
    list[0].forEach((a, i) => list[1].forEach((b, j) => {
      const near = 1 / (2 + Math.abs(i - j)), text = alike({ key: a.words.join(" "), words: a.words }, { key: b.words.join(" "), words: b.words });
      const plain = !a.words.length || !b.words.length;
      if (a.html === b.html) scores.push([9 + near, i, j]);
      else if (plain || text > 0.5 || a.shape === b.shape) scores.push([(plain ? 0 : text * 2) + (a.shape === b.shape) + near, i, j]);
    }));
    for (const [, i, j] of scores.sort((a, b) => b[0] - a[0])) if (out[i] < 0 && !out.includes(j)) out[i] = j;
    return out;
  }

  function merge(was, mine, theirs, unsure) {
    if (![was, mine, theirs].some((s) => s.includes("<table"))) return prose(was, mine, theirs, unsure);
    const docs = [was, mine, theirs].map(parse), result = [];
    const [b, m, t] = docs.map((d) => [...d.content.querySelectorAll("table")].filter((n) => !n.parentElement?.closest("table")));
    const put = (html, ...nodes) => {
      const mark = document.createElement("img");
      mark.setAttribute("source", "table:" + (result.push(html) - 1));
      for (const n of nodes) n.replaceWith(mark.cloneNode());
    };
    const [toMine, toTheirs] = [m, t].map((list) => matchTables(b, list));
    const used = new Set();
    b.forEach((table, i) => {
      const x = m[toMine[i]], y = t[toTheirs[i]], [old, one, two] = [table, x, y].map((n) => n?.outerHTML);
      for (const n of [x, y]) if (n) used.add(n);
      if (x && y) return put(one === old || one === two ? two : two === old ? one : mergeTable(table, x, y, unsure), table, x, y);
      const left = x || y;
      if (left && left.outerHTML !== old) {
        put(left.outerHTML, left);
        return put("", table);
      }
      put(old, table, ...(left ? [left] : []));
    });
    const [newMine, newTheirs] = [m, t].map((list) => list.filter((n) => !used.has(n)));
    const same = unsure ? matchTables(newMine, newTheirs) : newMine.map((n) => newTheirs.findIndex((o) => o.outerHTML === n.outerHTML && !isBlank(n.textContent)));
    newMine.forEach((n, i) => {
      const o = newTheirs[same[i]];
      if (!o || !o.parentNode) return put(n.outerHTML, n);
      const base = n.cloneNode(true), cells = [...o.querySelectorAll("td,th")].map((c) => c.innerHTML);
      for (const c of base.querySelectorAll("td,th")) if (!cells.includes(c.innerHTML)) c.innerHTML = EMPTY;
      put(n.outerHTML === o.outerHTML ? n.outerHTML : mergeTable(base, n, o, unsure), n, o);
    });
    for (const n of newTheirs) if (n.parentNode) put(n.outerHTML, n);
    return prose(...docs.map((d) => d.innerHTML), unsure).replace(/<img source="table:(\d+)">/g, (_, i) => {
      const html = result[i];
      result[i] = "";
      return html;
    });
  }
  return merge;
})();
