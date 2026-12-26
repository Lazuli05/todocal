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

  return (was, mine, theirs, unsure) => {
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
    const t = document.createElement("template");
    t.innerHTML = out.join("");
    return t.innerHTML;
  };
})();
