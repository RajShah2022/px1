(() => {
  // web/src/state.js
  var $ = (s, r = document) => r.querySelector(s);
  var $$ = (s, r = document) => [...r.querySelectorAll(s)];
  var esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  var request = async (method, path, params, opts = {}) => {
    const u = new URL(path, location.origin);
    const fetchOpts = { method, ...opts };
    const isPost = method === "POST" || method === "PUT" || method === "PATCH";
    if (params) {
      const hasComplex = typeof params === "object" && params !== null && (Array.isArray(params) || Object.values(params).some((v) => typeof v === "object" && v !== null));
      if (isPost && (opts.json || hasComplex)) {
        fetchOpts.headers = { "Content-Type": "application/json", ...opts.headers || {} };
        fetchOpts.body = JSON.stringify(params);
      } else {
        for (const [k, v] of Object.entries(params)) {
          if (v !== undefined && v !== "")
            u.searchParams.set(k, v);
        }
      }
    }
    const r = await fetch(u, fetchOpts);
    const j = await r.json();
    if (j.error)
      throw Object.assign(new Error(j.error), { body: j });
    return j;
  };
  var api = (path, params, opts) => request("GET", path, params, opts);
  var apiPost = (path, params, opts) => request("POST", path, params, opts);
  var apiPostJson = (path, params, opts) => request("POST", path, params, { json: true, ...opts });
  var debounce = (fn, ms) => {
    let t;
    return (...a) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...a), ms);
    };
  };
  var isMac = /mac|iphone|ipad/i.test(navigator.userAgentData?.platform || navigator.platform || "");
  var MOD = isMac ? "metaKey" : "ctrlKey";
  var MAC_KEYS = { Mod: "⌘", Ctrl: "⌃", Alt: "⌥", Shift: "⇧", Enter: "↩", Left: "←", Right: "→", Up: "↑", Down: "↓" };
  var PC_KEYS = { Mod: "Ctrl", Left: "←", Right: "→", Up: "↑", Down: "↓" };
  var keyParts = (combo) => {
    const c = combo.includes("|") ? combo.split("|")[isMac ? 1 : 0] : combo;
    return c ? c.split("+").map((k) => (isMac ? MAC_KEYS : PC_KEYS)[k] || k) : [];
  };
  var keyLabel = (combo) => {
    const parts = keyParts(combo);
    if (!isMac)
      return parts.join("+");
    const key = parts.pop() || "";
    return parts.join("") + (parts.length && /^[a-z]{2,}$/i.test(key) ? " " : "") + key;
  };
  var keyCaps = (combo) => keyParts(combo).map((k) => "<kbd>" + esc(k) + "</kbd>").join("");
  var withKeys = (text) => text.replace(/\{([^}]+)\}/g, (_, combo) => keyLabel(combo));
  function applyKeyLabels(root = document) {
    for (const el of $$("[data-keys]", root))
      el.textContent = keyLabel(el.dataset.keys);
    for (const el of $$("[data-caps]", root))
      el.innerHTML = keyCaps(el.dataset.caps);
    for (const el of $$('[title*="{"]', root))
      el.title = withKeys(el.title);
  }
  var LH = 20;
  var CHUNK = 1000;
  var OVERSCAN = 24;
  var S = {
    meta: null,
    tabs: [],
    active: -1,
    hist: [],
    histIdx: -1,
    find: null,
    occ: null,
    selAll: null,
    lastWord: "",
    at: null,
    gen: 0,
    chW: 7.8,
    wrap: true,
    lineNumbers: true
  };
  var doc_ = () => S.active >= 0 ? S.tabs[S.active] : null;

  // web/src/ui.js
  var vp = $("#viewport");
  var sizer = $("#sizer");
  var rowsEl = $("#rows");
  var editor = $("#editor");
  var toastEl = $("#toast");
  var toastTimer = 0;
  var toastLeaveTimer = 0;
  function showToast(accentText, text, duration = 2200) {
    if (!toastEl)
      return;
    clearTimeout(toastTimer);
    clearTimeout(toastLeaveTimer);
    toastEl.classList.remove("toast-hide");
    let iconHtml = "";
    if (accentText) {
      if (accentText === "✓") {
        iconHtml = '<span class="toast-icon toast-icon-ok"><svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-6"/></svg></span>';
      } else if (accentText === "!") {
        iconHtml = '<span class="toast-icon toast-icon-warn"><svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="8" y1="4" x2="8" y2="9"/><circle cx="8" cy="12.5" r="0.6" fill="currentColor"/></svg></span>';
      } else {
        iconHtml = '<span class="toast-chip">' + esc(accentText) + "</span>";
      }
    }
    toastEl.innerHTML = iconHtml + '<span class="toast-msg">' + esc(text) + "</span>";
    toastEl.hidden = false;
    toastTimer = setTimeout(() => {
      toastEl.classList.add("toast-hide");
      toastLeaveTimer = setTimeout(() => {
        toastEl.hidden = true;
        toastEl.classList.remove("toast-hide");
      }, 180);
    }, duration);
  }
  async function copyToClipboard(text, notify = "Copied") {
    try {
      await navigator.clipboard.writeText(text);
      showToast("✓", notify);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        showToast("✓", notify);
      } catch (err) {
        showToast("!", "Failed to copy to clipboard");
      }
      document.body.removeChild(ta);
    }
  }

  // web/src/status.js
  function updateStatus() {
    const d = doc_();
    const sizeEl = $("#st-size");
    if (sizeEl)
      sizeEl.textContent = d ? fmtBytes(d.size) : "";
    const hasDiff = !!(d && d.diffAvailable);
    const isDiffOn = !!(d && d.diffMode);
    const dsw = $("#diff-switch");
    if (dsw) {
      dsw.hidden = !hasDiff;
      document.body.classList.toggle("diff-tab", hasDiff);
      const btn = $("#diff-btn");
      if (btn) {
        btn.classList.toggle("on", hasDiff && isDiffOn);
        btn.title = withKeys("Show changes against HEAD ({Mod+D})");
      }
      $("#diff-source")?.classList.toggle("on", hasDiff && !isDiffOn);
    }
    const verEl = $("#st-ver");
    if (verEl && S.meta?.version) {
      verEl.textContent = "v" + S.meta.version;
      verEl.title = `px1 v${S.meta.version} (Click for shortcuts & help)`;
    }
  }
  var noteTimer = null;
  function setStatusNote(msg, timeoutMs = 0) {
    if (noteTimer) {
      clearTimeout(noteTimer);
      noteTimer = null;
    }
    const el = $("#st-pos");
    if (el)
      el.textContent = msg || "";
    if (msg && timeoutMs > 0) {
      noteTimer = setTimeout(() => {
        if (el && el.textContent === msg)
          el.textContent = "";
        noteTimer = null;
      }, timeoutMs);
    }
  }
  function fmtBytes(n) {
    if (n < 1024)
      return n + " B";
    if (n < 1048576)
      return (n / 1024).toFixed(1) + " KB";
    return (n / 1048576).toFixed(1) + " MB";
  }
  var FIT_STEPS = 6;
  var statusEl = $("#status");
  function fitStatus() {
    for (let i = 1;i <= FIT_STEPS; i++)
      statusEl.classList.remove("fit-" + i);
    for (let i = 1;i <= FIT_STEPS && statusEl.scrollWidth > statusEl.clientWidth; i++) {
      statusEl.classList.add("fit-" + i);
    }
  }
  function initStatusFit() {
    new ResizeObserver(fitStatus).observe(statusEl);
    new MutationObserver(fitStatus).observe(statusEl, { childList: true, subtree: true, characterData: true });
    document.fonts?.ready.then(fitStatus);
  }

  // web/src/cursor.js
  var WORD = /[A-Za-z0-9_$]/;
  function lineText(d, n) {
    if (d.buf)
      return d.buf.lines[n - 1] ?? "";
    const row = rowFor(n);
    return row ? $(".c", row).textContent : "";
  }
  function wordAtPoint(x, y) {
    let node, off;
    if (document.caretPositionFromPoint) {
      const p = document.caretPositionFromPoint(x, y);
      if (!p)
        return null;
      node = p.offsetNode;
      off = p.offset;
    } else if (document.caretRangeFromPoint) {
      const r = document.caretRangeFromPoint(x, y);
      if (!r)
        return null;
      node = r.startContainer;
      off = r.startOffset;
    } else
      return null;
    if (!node || node.nodeType !== 3)
      return null;
    const code = node.parentElement && node.parentElement.closest(".c");
    const row = code && code.closest(".row");
    if (!code || !row)
      return null;
    let col = 0;
    const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode();n; n = walker.nextNode()) {
      if (n === node) {
        col += off;
        break;
      }
      col += n.nodeValue.length;
    }
    const full = code.textContent;
    let a = Math.min(col, full.length), b = a;
    while (a > 0 && WORD.test(full[a - 1]))
      a--;
    while (b < full.length && WORD.test(full[b]))
      b++;
    if (a === b)
      return null;
    const d = doc_();
    return { word: full.slice(a, b), line: +row.dataset.l, col: a, path: d && d.path };
  }
  function colAtPoint(x, y) {
    let node, off;
    if (document.caretPositionFromPoint) {
      const p = document.caretPositionFromPoint(x, y);
      if (!p)
        return null;
      node = p.offsetNode;
      off = p.offset;
    } else if (document.caretRangeFromPoint) {
      const r = document.caretRangeFromPoint(x, y);
      if (!r)
        return null;
      node = r.startContainer;
      off = r.startOffset;
    } else
      return null;
    const el = node && (node.nodeType === 1 ? node : node.parentElement);
    const row = el && el.closest(".row");
    if (!row)
      return null;
    const code = $(".c", row);
    const line = +row.dataset.l;
    if (!code.contains(node))
      return { line, col: el.closest(".g") ? 0 : code.textContent.length };
    const r = document.createRange();
    r.setStart(code, 0);
    r.setEnd(node, off);
    return { line, col: r.toString().length };
  }
  function revealCaretX(x) {
    const d = doc_();
    if (x == null || S.wrap || !d)
      return;
    const g = rowFor(d.cur)?.querySelector(".g");
    const gw = g ? g.offsetWidth : 0;
    if (x < vp.scrollLeft + gw + 8)
      vp.scrollLeft = Math.max(0, x - gw - 40);
    else if (x > vp.scrollLeft + vp.clientWidth - 24)
      vp.scrollLeft = x - vp.clientWidth + 60;
  }
  function updateDomSelection() {
    const d = doc_();
    if (!d)
      return;
    const sel = window.getSelection();
    if (!sel)
      return;
    if (!d.selAnchor) {
      if (sel.rangeCount && !sel.isCollapsed && vp.contains(sel.getRangeAt(0).commonAncestorContainer)) {
        sel.removeAllRanges();
      }
      return;
    }
    const pa = toPoint(d.selAnchor);
    const headCol = d.col === Infinity ? lineText(d, d.cur).length : d.col || 0;
    const pf = toPoint({ line: d.cur, col: headCol });
    if (pa && pf) {
      sel.setBaseAndExtent(pa[0], pa[1], pf[0], pf[1]);
    }
  }
  function ensureAnchor(d) {
    if (!d.selAnchor) {
      const col = d.col === Infinity ? lineText(d, d.cur).length : d.col || 0;
      d.selAnchor = { line: d.cur, col };
    }
  }
  function moveCol(delta, shift = false) {
    const d = doc_();
    if (!d)
      return;
    if (shift)
      ensureAnchor(d);
    else
      d.selAnchor = null;
    const len = lineText(d, d.cur).length;
    const col = Math.min(d.col || 0, len) + delta;
    if (col < 0) {
      if (d.cur > 1) {
        d.col = Infinity;
        moveCursor(-1, shift);
      } else
        updateDomSelection();
      return;
    }
    if (col > len) {
      if (d.cur < d.total) {
        d.col = 0;
        moveCursor(1, shift);
      } else
        updateDomSelection();
      return;
    }
    d.col = col;
    revealCaretX(placeCaret());
    updateDomSelection();
  }
  function moveWord(delta, shift = false) {
    const d = doc_();
    if (!d)
      return;
    if (shift)
      ensureAnchor(d);
    else
      d.selAnchor = null;
    const text = lineText(d, d.cur);
    const len = text.length;
    let col = Math.min(d.col === Infinity ? len : d.col || 0, len);
    if (delta < 0) {
      if (col === 0) {
        if (d.cur > 1) {
          d.col = Infinity;
          moveCursor(-1, shift);
        }
        return;
      }
      col--;
      while (col > 0 && /\s/.test(text[col]))
        col--;
      if (WORD.test(text[col])) {
        while (col > 0 && WORD.test(text[col - 1]))
          col--;
      } else {
        while (col > 0 && !WORD.test(text[col - 1]) && !/\s/.test(text[col - 1]))
          col--;
      }
    } else {
      if (col >= len) {
        if (d.cur < d.total) {
          d.col = 0;
          moveCursor(1, shift);
        }
        return;
      }
      if (WORD.test(text[col])) {
        while (col < len && WORD.test(text[col]))
          col++;
      } else if (!/\s/.test(text[col])) {
        while (col < len && !WORD.test(text[col]) && !/\s/.test(text[col]))
          col++;
      }
      while (col < len && /\s/.test(text[col]))
        col++;
    }
    d.col = col;
    revealCaretX(placeCaret());
    updateDomSelection();
  }
  function caretToEdge(end, shift = false) {
    const d = doc_();
    if (!d)
      return;
    if (shift)
      ensureAnchor(d);
    else
      d.selAnchor = null;
    d.col = end ? Infinity : 0;
    revealCaretX(placeCaret());
    updateDomSelection();
  }
  function moveCursor(delta, shift = false) {
    const d = doc_();
    if (!d)
      return;
    if (shift)
      ensureAnchor(d);
    else
      d.selAnchor = null;
    d.cur = Math.max(1, Math.min(d.total, d.cur + delta));
    const y = (d.cur - 1) * LH;
    if (y < vp.scrollTop)
      vp.scrollTop = y - LH;
    else if (y > vp.scrollTop + vp.clientHeight - LH * 2)
      vp.scrollTop = y - vp.clientHeight + LH * 3;
    render();
    updateStatus();
    updateDomSelection();
  }
  function initCursor() {
    vp.addEventListener("mousedown", (e) => {
      if (e.button !== 0)
        return;
      const row = e.target.closest(".row");
      if (!row)
        return;
      const d = doc_();
      if (!d)
        return;
      const targetLine = +row.dataset.l;
      const p = colAtPoint(e.clientX, e.clientY);
      const targetCol = p && p.line === targetLine ? p.col : 0;
      if (e.shiftKey) {
        ensureAnchor(d);
        d.cur = targetLine;
        d.col = targetCol;
        placeCaret();
        updateStatus();
        updateDomSelection();
        for (const r of rowsEl.children)
          r.classList.toggle("cur", +r.dataset.l === d.cur);
        return;
      }
      d.selAnchor = null;
      d.cur = targetLine;
      d.col = targetCol;
      placeCaret();
      updateStatus();
      const w = wordAtPoint(e.clientX, e.clientY);
      S.at = w;
      if (w)
        S.lastWord = w.word;
      for (const r of rowsEl.children)
        r.classList.toggle("cur", +r.dataset.l === d.cur);
    });
    vp.addEventListener("dblclick", (e) => {
      const w = wordAtPoint(e.clientX, e.clientY);
      if (w) {
        S.at = w;
        S.lastWord = w.word;
      }
      S.occ = w && w.word.length > 1 ? w.word : null;
      paint();
    });
  }

  // web/src/renderer.js
  function measure() {
    const m = $("#measure");
    m.textContent = "x".repeat(100);
    S.chW = m.getBoundingClientRect().width / 100 || 7.8;
  }
  function layout() {
    const d = doc_();
    if (!d)
      return;
    const digits = String(d.total).length;
    editor.style.setProperty("--gw", digits);
    const gutter = digits * S.chW + 30;
    const w = S.wrap ? vp.clientWidth : Math.max(vp.clientWidth, gutter + (d.maxCols + 4) * S.chW);
    sizer.style.height = d.total * LH + Math.max(120, vp.clientHeight * 0.5) + "px";
    sizer.style.width = w + "px";
    rowsEl.style.width = w + "px";
  }
  function toggleWordWrap(forced) {
    S.wrap = typeof forced === "boolean" ? forced : !S.wrap;
    document.body.classList.toggle("word-wrap", S.wrap);
    try {
      localStorage.setItem("px1.wrap", S.wrap ? "true" : "false");
    } catch {}
    updateEditorOptionControls();
    layout();
    render();
  }
  function updateEditorOptionControls() {
    const wrapBtn = $('[data-action="wrap"]');
    if (wrapBtn)
      wrapBtn.classList.toggle("active", !!S.wrap);
  }
  var raf = 0;
  function render() {
    if (raf)
      return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      paint();
    });
  }
  function paint() {
    const d = doc_();
    if (!d) {
      const c = $("#caret");
      if (c)
        c.hidden = true;
      return;
    }
    const top = vp.scrollTop;
    const first = Math.max(0, Math.floor(top / LH) - OVERSCAN);
    const count = Math.ceil(vp.clientHeight / LH) + OVERSCAN * 2;
    const last = Math.min(d.total, first + count);
    ensureChunks(d, first, last);
    let html = "";
    const gut = d.gutter || null;
    for (let i = first;i < last; i++) {
      const n = i + 1;
      const body = d.buf ? d.buf.highlighted[i] ?? esc(d.buf.lines[i] ?? "") : d.lines[i];
      let rc = "row", gc = "g";
      if (n === d.cur)
        rc += " cur";
      if (gut) {
        const m = gut.marks.get(n);
        if (m)
          gc += m === "add" ? " gut-add" : " gut-mod";
        if (gut.dels.has(n))
          rc += " gut-del";
      }
      html += '<div class="' + rc + '" data-l="' + n + '">' + '<div class="' + gc + '">' + n + '</div><div class="c">' + (body === undefined ? "" : body) + "</div></div>";
    }
    const sel = saveSelection();
    rowsEl.style.transform = "translateY(" + first * LH + "px)";
    rowsEl.innerHTML = html;
    rowsEl.classList.toggle("all", S.selAll === d);
    decorate(first, last);
    if (sel)
      restoreSelection(sel);
    const x = placeCaret();
    if (d.buf && d.buf.revealPending) {
      d.buf.revealPending = false;
      revealCaretX(x);
    }
  }
  var caretKey = "";
  function placeCaret() {
    const el = $("#caret");
    if (!el)
      return null;
    const d = doc_();
    const row = d && rowFor(d.cur);
    if (!row) {
      el.hidden = true;
      return null;
    }
    const code = $(".c", row);
    const col = Math.max(0, Math.min(d.col || 0, lineText(d, d.cur).length));
    const [node, off] = toPoint({ line: d.cur, col });
    const base = sizer.getBoundingClientRect();
    let x, y;
    if (node.nodeType === 3) {
      const r = document.createRange();
      r.setStart(node, off);
      r.collapse(true);
      const rect = r.getClientRects()[0] || r.getBoundingClientRect();
      x = rect.left;
      y = S.wrap ? rect.top - (LH - rect.height) / 2 : row.getBoundingClientRect().top;
    } else {
      const cr = code.getBoundingClientRect();
      x = cr.left + parseFloat(getComputedStyle(code).paddingLeft || "0");
      y = cr.top;
    }
    const g = $(".g", row);
    if (g && x < g.getBoundingClientRect().right - 1) {
      el.hidden = true;
      return null;
    }
    el.style.transform = "translate(" + (x - base.left) + "px," + (y - base.top) + "px)";
    el.hidden = false;
    const key = d.path + ":" + d.cur + ":" + col;
    if (key !== caretKey) {
      caretKey = key;
      el.classList.remove("blink");
      el.offsetWidth;
      el.classList.add("blink");
    }
    return x - base.left;
  }
  function saveSelection() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount)
      return null;
    if (!rowsEl.contains(sel.getRangeAt(0).commonAncestorContainer))
      return null;
    const a = toPos(sel.anchorNode, sel.anchorOffset);
    const f = toPos(sel.focusNode, sel.focusOffset);
    return a && f ? { a, f } : null;
  }
  function restoreSelection({ a, f }) {
    const pa = toPoint(a), pf = toPoint(f);
    if (pa && pf)
      window.getSelection().setBaseAndExtent(pa[0], pa[1], pf[0], pf[1]);
  }
  function toPos(node, off) {
    if (node === rowsEl) {
      const row = rowsEl.children[off] || rowsEl.lastElementChild;
      if (!row)
        return null;
      const atEnd = !rowsEl.children[off];
      return { line: +row.dataset.l, col: atEnd ? $(".c", row).textContent.length : 0 };
    }
    const el = node.nodeType === 1 ? node : node.parentElement;
    const row = el && el.closest(".row");
    if (!row || !rowsEl.contains(row))
      return null;
    const code = $(".c", row);
    const r = document.createRange();
    r.selectNodeContents(code);
    const cmp = r.comparePoint(node, off);
    if (cmp < 0)
      return { line: +row.dataset.l, col: 0 };
    if (cmp > 0)
      return { line: +row.dataset.l, col: code.textContent.length };
    r.setEnd(node, off);
    return { line: +row.dataset.l, col: r.toString().length };
  }
  function toPoint({ line, col }) {
    const row = rowFor(line);
    if (!row)
      return null;
    const code = $(".c", row);
    const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
    let at = 0, last = null;
    for (let n = walker.nextNode();n; n = walker.nextNode()) {
      const len = n.nodeValue.length;
      if (col <= at + len)
        return [n, col - at];
      at += len;
      last = n;
    }
    return last ? [last, last.nodeValue.length] : [code, code.childNodes.length];
  }
  function decorate(first, last) {
    const d = doc_();
    if (S.occ) {
      for (const row of rowsEl.children)
        markNodes($(".c", row), S.occ, true, "occ");
    }
    if (S.find && S.find.hits.length) {
      const byLine = S.find.byLine;
      const act = S.find.hits[S.find.active];
      for (const row of rowsEl.children) {
        const n = +row.dataset.l;
        if (!byLine.has(n))
          continue;
        const marks = markNodes($(".c", row), S.find.q, S.find.ci, "mark");
        if (act && act.line === n && marks[act.n])
          marks[act.n].classList.add("on");
      }
    }
  }
  function markNodes(el, needle, caseSensitive, cls) {
    if (!el || !needle)
      return [];
    const out = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const texts = [];
    for (let n = walker.nextNode();n; n = walker.nextNode())
      texts.push(n);
    for (const node of texts) {
      const raw = node.nodeValue;
      const hay = caseSensitive ? raw : raw.toLowerCase();
      const nd = caseSensitive ? needle : needle.toLowerCase();
      let i = hay.indexOf(nd), at = 0;
      if (i < 0)
        continue;
      const frag = document.createDocumentFragment();
      while (i >= 0) {
        if (i > at)
          frag.appendChild(document.createTextNode(raw.slice(at, i)));
        const mk = document.createElement(cls === "mark" ? "mark" : "span");
        if (cls !== "mark")
          mk.className = cls;
        mk.textContent = raw.slice(i, i + nd.length);
        frag.appendChild(mk);
        out.push(mk);
        at = i + nd.length;
        i = hay.indexOf(nd, at);
      }
      if (at < raw.length)
        frag.appendChild(document.createTextNode(raw.slice(at)));
      node.parentNode.replaceChild(frag, node);
    }
    return out;
  }
  function rowFor(line) {
    for (const r of rowsEl.children)
      if (+r.dataset.l === line)
        return r;
    return null;
  }
  function ensureChunks(d, first, last) {
    if (d.buf)
      return;
    const c0 = Math.floor(first / CHUNK), c1 = Math.floor(Math.max(first, last - 1) / CHUNK);
    for (let c = c0;c <= c1; c++) {
      if (d.chunks.has(c) || d.pending.has(c))
        continue;
      d.pending.add(c);
      const gen = d.gen;
      api("/api/file", { path: d.path, start: c * CHUNK, count: CHUNK }).then((j) => {
        if (gen !== d.gen)
          return;
        for (let i = 0;i < j.lines.length; i++)
          d.lines[j.start + i] = j.lines[i];
        d.chunks.add(c);
        d.pending.delete(c);
        if (doc_() === d)
          render();
        if (j.refine)
          refineChunk(d, c);
      }).catch(() => d.pending.delete(c));
    }
  }
  function refineChunk(d, c, delay = 800, tries = 0) {
    if (tries === 0) {
      if (d.refining.has(c))
        return;
      d.refining.add(c);
    }
    setTimeout(async () => {
      if (!S.tabs.includes(d) || d.buf || tries > 6) {
        d.refining.delete(c);
        return;
      }
      let j;
      try {
        j = await api("/api/file", { path: d.path, start: c * CHUNK, count: CHUNK });
      } catch {
        d.refining.delete(c);
        return;
      }
      if (!S.tabs.includes(d) || d.buf) {
        d.refining.delete(c);
        return;
      }
      if (!j.exact) {
        refineChunk(d, c, Math.min(delay * 1.6, 5000), tries + 1);
        return;
      }
      d.refining.delete(c);
      let changed = false;
      for (let i = 0;i < j.lines.length; i++) {
        if (d.lines[j.start + i] !== j.lines[i]) {
          d.lines[j.start + i] = j.lines[i];
          changed = true;
        }
      }
      if (changed && doc_() === d)
        render();
    }, delay);
  }
  function initRenderer() {
    vp.addEventListener("scroll", render, { passive: true });
    new ResizeObserver(() => {
      layout();
      render();
    }).observe(editor);
  }

  // web/src/history.js
  function pushHistory(path, line) {
    const top = S.hist[S.histIdx];
    if (top && top.path === path && Math.abs(top.line - line) < 2)
      return;
    S.hist = S.hist.slice(0, S.histIdx + 1);
    S.hist.push({ path, line });
    if (S.hist.length > 120)
      S.hist.shift();
    S.histIdx = S.hist.length - 1;
  }
  function go(delta) {
    const i = S.histIdx + delta;
    if (i < 0 || i >= S.hist.length)
      return;
    S.histIdx = i;
    const h = S.hist[i];
    openFile(h.path, { line: h.line, push: false });
  }

  // web/src/tree.js
  var treeEl = $("#tree");
  var openDirs = new Set;
  var GIT_STATUS = {
    M: ["git-M", "modified"],
    A: ["git-A", "added"],
    D: ["git-D", "deleted"],
    U: ["git-untracked", "untracked"],
    R: ["git-R", "renamed"],
    C: ["git-A", "copied"],
    "!": ["git-M", "unmerged"]
  };
  async function drawTree(dir, container, depth) {
    let j;
    try {
      j = await api("/api/tree", { dir });
    } catch {
      return;
    }
    container.innerHTML = j.children.map((c) => {
      const pad = 8 + depth * 12;
      const ig = c.ignored ? " ignored" : "";
      const note = c.ignored ? " (ignored by .gitignore, not searched)" : "";
      if (c.dir) {
        const dc = c.dirty ? " dirty" : "";
        return '<div class="tw"><div class="tr dir' + ig + dc + '" data-dir="' + esc(c.path) + '" style="padding-left:' + pad + 'px" title="Folder: ' + esc(c.path) + note + '">' + '<span class="ar"></span><span class="nm">' + esc(c.name) + "</span></div>" + '<div class="kids" data-kids="' + esc(c.path) + '"></div></div>';
      }
      const g = GIT_STATUS[c.status];
      const gc = g ? " dirty " + g[0] : "";
      const badge = g ? '<span class="gs" title="git: ' + g[1] + '">' + esc(c.status) + "</span>" : "";
      return '<div class="tr file' + ig + gc + '" data-file="' + esc(c.path) + '" style="padding-left:' + (pad + 12) + 'px" title="Open ' + esc(c.path) + note + '">' + '<span class="ic" data-t="' + fileKind(c.name) + '"></span><span class="nm">' + esc(c.name) + "</span>" + badge + "</div>";
    }).join("");
  }
  var FILE_KIND = {
    go: "code",
    js: "code",
    mjs: "code",
    cjs: "code",
    ts: "code",
    tsx: "code",
    jsx: "code",
    py: "code",
    rb: "code",
    rs: "code",
    java: "code",
    kt: "code",
    c: "code",
    h: "code",
    cc: "code",
    cpp: "code",
    hpp: "code",
    cs: "code",
    php: "code",
    swift: "code",
    lua: "code",
    ex: "code",
    exs: "code",
    scala: "code",
    dart: "code",
    sh: "code",
    bash: "code",
    zsh: "code",
    sql: "code",
    json: "data",
    yaml: "data",
    yml: "data",
    toml: "data",
    ini: "data",
    xml: "data",
    csv: "data",
    env: "data",
    lock: "data",
    mod: "data",
    sum: "data",
    md: "doc",
    markdown: "doc",
    txt: "doc",
    rst: "doc",
    adoc: "doc",
    html: "web",
    htm: "web",
    css: "web",
    scss: "web",
    less: "web",
    svg: "web",
    vue: "web",
    png: "img",
    jpg: "img",
    jpeg: "img",
    gif: "img",
    webp: "img",
    ico: "img",
    avif: "img"
  };
  function fileKind(name) {
    const i = name.lastIndexOf(".");
    return i > 0 && FILE_KIND[name.slice(i + 1).toLowerCase()] || "other";
  }
  async function refreshTree() {
    await drawTree("", treeEl, 0);
    const dirs = Array.from(openDirs).sort((a, b) => a.split("/").length - b.split("/").length);
    for (const path of dirs) {
      const dirRow = treeEl.querySelector('[data-dir="' + CSS.escape(path) + '"]');
      const kids = treeEl.querySelector('[data-kids="' + CSS.escape(path) + '"]');
      if (kids && dirRow) {
        dirRow.classList.add("open");
        kids.classList.add("open");
        kids.dataset.loaded = "1";
        await drawTree(path, kids, path.split("/").length);
      } else {
        openDirs.delete(path);
      }
    }
  }
  function restoreOpenDirs(dirs) {
    if (Array.isArray(dirs)) {
      for (const d of dirs) {
        if (typeof d === "string")
          openDirs.add(d);
      }
    }
  }
  async function revealDir(dir) {
    const parts = dir.split("/");
    for (let i = 0;i < parts.length; i++) {
      const p = parts.slice(0, i + 1).join("/");
      const row = treeEl.querySelector('[data-dir="' + CSS.escape(p) + '"]');
      if (!row)
        break;
      if (!row.classList.contains("open")) {
        row.classList.add("open");
        const kids = treeEl.querySelector('[data-kids="' + CSS.escape(p) + '"]');
        if (kids) {
          kids.classList.add("open");
          openDirs.add(p);
          kids.dataset.loaded = "1";
          await drawTree(p, kids, p.split("/").length);
        }
      }
    }
    const last = treeEl.querySelector('[data-dir="' + CSS.escape(dir) + '"]');
    if (last)
      last.scrollIntoView({ block: "center" });
    try {
      sessionStorage.setItem("px1.openDirs", JSON.stringify(Array.from(openDirs)));
    } catch {}
  }
  async function revealFile(path) {
    const idx = path.lastIndexOf("/");
    if (idx > 0)
      await revealDir(path.slice(0, idx));
    const row = treeEl.querySelector('[data-file="' + CSS.escape(path) + '"]');
    if (row) {
      $$(".tr.sel", treeEl).forEach((x) => x.classList.remove("sel"));
      row.classList.add("sel");
      row.scrollIntoView({ block: "center" });
    }
  }
  var treeMenu = $("#tree-menu");
  var menuTarget = null;
  function closeTreeMenu() {
    if (treeMenu && !treeMenu.hidden)
      treeMenu.hidden = true;
    menuTarget = null;
  }
  function openTreeMenu(row, x, y) {
    if (!treeMenu)
      return;
    menuTarget = row;
    treeMenu.replaceChildren();
    const item = (label, fn) => {
      const btn = document.createElement("button");
      btn.className = "sel-menu-item";
      btn.setAttribute("role", "menuitem");
      btn.textContent = label;
      btn.addEventListener("click", () => {
        closeTreeMenu();
        fn();
      });
      treeMenu.append(btn);
    };
    item("New file", () => startNewFile(parentDirOf(row)));
    item("Rename", () => startRename(row));
    item("Delete", () => deleteRow(row));
    treeMenu.hidden = false;
    const { offsetWidth: w, offsetHeight: h } = treeMenu;
    treeMenu.style.left = Math.max(4, x + w > innerWidth - 4 ? x - w : x) + "px";
    treeMenu.style.top = Math.max(4, y + h > innerHeight - 4 ? y - h : y) + "px";
  }
  function rowPath(row) {
    return row.dataset.file ?? row.dataset.dir;
  }
  function parentDirOf(row) {
    if (row.dataset.dir !== undefined)
      return row.dataset.dir;
    const p = row.dataset.file || "";
    const i = p.lastIndexOf("/");
    return i < 0 ? "" : p.slice(0, i);
  }
  async function startNewFile(dir) {
    if (dir)
      await revealDir(dir);
    const container = dir ? treeEl.querySelector('[data-kids="' + CSS.escape(dir) + '"]') : treeEl;
    if (!container)
      return;
    container.querySelector(":scope > .tr-new")?.remove();
    const row = document.createElement("div");
    row.className = "tr file tr-new";
    const depth = dir ? dir.split("/").length : 0;
    row.style.paddingLeft = 8 + depth * 12 + 12 + "px";
    const input = document.createElement("input");
    input.className = "tr-rename-input";
    input.placeholder = "name.ext or folder/name.ext";
    input.setAttribute("aria-label", "New file in " + (dir || "workspace root"));
    row.append(input);
    container.prepend(row);
    input.focus();
    let busy = false;
    let done = false;
    const cancel = () => {
      if (!done) {
        done = true;
        row.remove();
      }
    };
    const commit = async () => {
      if (busy || done)
        return;
      const name = input.value.trim().replace(/^\/+/, "");
      if (!name) {
        cancel();
        return;
      }
      const path = dir ? dir + "/" + name : name;
      busy = true;
      try {
        await apiPostJson("/api/file/create", { path });
        done = true;
        row.remove();
        showToast("✓", "Created " + path);
        await reindexWorkspace();
        await openFile(path);
      } catch (e) {
        busy = false;
        showToast("!", "Create failed: " + e.message);
        input.focus();
      }
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        commit();
      } else if (e.key === "Escape") {
        e.preventDefault();
        cancel();
      }
      e.stopPropagation();
    });
    input.addEventListener("blur", () => {
      if (!busy)
        cancel();
    });
    input.addEventListener("click", (e) => e.stopPropagation());
  }
  function startRename(row) {
    const path = rowPath(row);
    if (!path)
      return;
    const nameEl = row.querySelector(".nm");
    if (!nameEl)
      return;
    const oldName = nameEl.textContent;
    const input = document.createElement("input");
    input.className = "tr-rename-input";
    input.setAttribute("aria-label", "Rename " + path);
    input.value = oldName;
    nameEl.replaceWith(input);
    input.focus();
    input.setSelectionRange(0, input.value.lastIndexOf(".") > 0 ? input.value.lastIndexOf(".") : input.value.length);
    let done = false;
    const finish = async (commit) => {
      if (done)
        return;
      done = true;
      const newName = input.value.trim();
      if (!commit || !newName || newName === oldName) {
        input.replaceWith(nameEl);
        return;
      }
      const slash = path.lastIndexOf("/");
      const newPath = (slash < 0 ? "" : path.slice(0, slash + 1)) + newName;
      try {
        await apiPostJson("/api/file/rename", { path, newPath });
        const t = S.tabs.find((t) => t.path === path);
        if (t) {
          t.path = newPath;
          t.name = newName;
        }
        showToast("✓", "Renamed");
        await reindexWorkspace();
      } catch (e) {
        showToast("!", "Rename failed: " + e.message);
        nameEl.textContent = oldName;
        input.replaceWith(nameEl);
      }
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        finish(true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        finish(false);
      }
      e.stopPropagation();
    });
    input.addEventListener("blur", () => finish(true));
    input.addEventListener("click", (e) => e.stopPropagation());
  }
  async function deleteRow(row) {
    const path = rowPath(row);
    if (!path)
      return;
    const isDir = row.dataset.dir !== undefined;
    const inside = (p) => p === path || isDir && p.startsWith(path + "/");
    const affected = S.tabs.filter((t) => t.path && inside(t.path));
    const unsaved = affected.filter((t) => t.buf?.dirty).map((t) => t.path);
    let q = isDir ? "Delete the folder " + path + " and everything in it?" : "Delete " + path + "?";
    if (unsaved.length)
      q += `

Unsaved changes will be lost in: ` + unsaved.join(", ");
    q += `

This cannot be undone.`;
    if (!confirm(q))
      return;
    try {
      await apiPostJson("/api/file/delete", { path });
    } catch (e) {
      showToast("!", "Delete failed: " + e.message);
      return;
    }
    for (let i = S.tabs.length - 1;i >= 0; i--) {
      const t = S.tabs[i];
      if (t.path && inside(t.path)) {
        if (t.buf)
          t.buf.dirty = false;
        closeTab(i);
      }
    }
    if (isDir) {
      for (const d of Array.from(openDirs))
        if (inside(d))
          openDirs.delete(d);
      try {
        sessionStorage.setItem("px1.openDirs", JSON.stringify(Array.from(openDirs)));
      } catch {}
    }
    showToast("✓", "Deleted " + path);
    await reindexWorkspace();
  }
  function initTree() {
    $("#btn-newfile")?.addEventListener("click", () => startNewFile(""));
    $("#btn-changed")?.addEventListener("click", (e) => {
      const on = treeEl.classList.toggle("changed-only");
      e.currentTarget.classList.toggle("active", on);
    });
    treeEl.addEventListener("click", async (e) => {
      const dirRow = e.target.closest("[data-dir]");
      if (dirRow) {
        const path = dirRow.dataset.dir;
        const kids = treeEl.querySelector('[data-kids="' + CSS.escape(path) + '"]');
        const open = dirRow.classList.toggle("open");
        kids.classList.toggle("open", open);
        if (open) {
          openDirs.add(path);
          kids.dataset.loaded = "1";
          await drawTree(path, kids, path.split("/").length);
        } else
          openDirs.delete(path);
        try {
          sessionStorage.setItem("px1.openDirs", JSON.stringify(Array.from(openDirs)));
        } catch {}
        return;
      }
      const f = e.target.closest("[data-file]");
      if (f) {
        $$(".tr.sel", treeEl).forEach((x) => x.classList.remove("sel"));
        f.classList.add("sel");
        openFile(f.dataset.file);
      }
    });
    treeEl.addEventListener("contextmenu", (e) => {
      const row = e.target.closest(".tr");
      if (!row)
        return;
      e.preventDefault();
      openTreeMenu(row, e.clientX, e.clientY);
    });
    if (treeMenu) {
      treeMenu.addEventListener("mousedown", (e) => e.preventDefault());
      document.addEventListener("mousedown", (e) => {
        if (!treeMenu.hidden && !e.target.closest("#tree-menu"))
          closeTreeMenu();
      });
      addEventListener("keydown", (e) => {
        if (e.key === "Escape")
          closeTreeMenu();
      });
    }
  }

  // web/src/panels.js
  function showPanel(name) {
    document.body.classList.remove("side-hidden");
    layout();
    render();
  }
  async function reindexWorkspace() {
    try {
      const j = await api("/api/reindex");
      S.meta.files = j.files;
      S.meta.indexMs = j.indexMs;
      await refreshTree();
      await reloadOpenTabs();
      updateStatus();
      showToast("✓", "Workspace refreshed");
    } catch (e) {
      showToast("!", "Refresh failed: " + e.message);
    }
  }
  function initPanels() {
    $("#btn-reindex").addEventListener("click", reindexWorkspace);
    (() => {
      const rz = $("#resizer");
      let dragging = false;
      rz.addEventListener("mousedown", (e) => {
        dragging = true;
        rz.classList.add("drag");
        e.preventDefault();
      });
      addEventListener("mousemove", (e) => {
        if (!dragging)
          return;
        $("#side").style.width = Math.max(170, Math.min(620, e.clientX)) + "px";
      });
      addEventListener("mouseup", () => {
        if (dragging) {
          dragging = false;
          rz.classList.remove("drag");
          layout();
          render();
        }
      });
    })();
  }

  // web/src/find.js
  var findbar = $("#findbar");
  var findInput = $("#find-input");
  function editorSelection() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount)
      return "";
    const at = sel.getRangeAt(0).commonAncestorContainer;
    if (!vp.contains(at))
      return "";
    const line = sel.toString().split(/\r?\n/).find((l) => l.trim());
    return line ? line.trim() : "";
  }
  function openFind(seed) {
    if (!doc_())
      return;
    const sel = editorSelection();
    if (sel)
      findInput.value = sel;
    else if (findbar.hidden && seed)
      findInput.value = seed;
    findbar.hidden = false;
    findInput.focus();
    findInput.select();
    if (findInput.value)
      runFind();
  }
  function clearFind() {
    findbar.hidden = true;
    S.find = null;
    $("#find-count").textContent = "0";
    $("#minimap-hits").innerHTML = "";
    paint();
  }
  var runFind = debounce(async () => {
    const d = doc_();
    if (!d)
      return;
    const q = findInput.value;
    if (!q) {
      S.find = null;
      $("#find-count").textContent = "0";
      $("#minimap-hits").innerHTML = "";
      paint();
      return;
    }
    let j;
    try {
      j = await api("/api/search", { q, glob: d.path });
    } catch {
      return;
    }
    const f = (j.results || []).find((r) => r.path === d.path);
    const hits = [];
    if (f) {
      let prevLine = -1, n = 0;
      for (const m of f.matches) {
        n = m.line === prevLine ? n + 1 : 0;
        prevLine = m.line;
        hits.push({ line: m.line, n });
      }
    }
    S.find = { q, ci: false, hits, byLine: new Set(hits.map((h) => h.line)), active: hits.length ? 0 : -1 };
    $("#find-count").textContent = hits.length ? "1 / " + hits.length : "no results";
    drawMinimap(hits, d.total);
    if (hits.length)
      jumpToHit(0);
    else
      paint();
  }, 140);
  function drawMinimap(hits, total) {
    const mm = $("#minimap-hits");
    if (!hits.length) {
      mm.innerHTML = "";
      return;
    }
    const seen = new Set;
    mm.innerHTML = hits.filter((h) => !seen.has(h.line) && seen.add(h.line)).map((h) => '<i style="top:' + ((h.line - 1) / total * 100).toFixed(3) + '%"></i>').join("");
  }
  function jumpToHit(i) {
    const d = doc_();
    if (!d || !S.find || !S.find.hits.length)
      return;
    const n = S.find.hits.length;
    S.find.active = (i % n + n) % n;
    const h = S.find.hits[S.find.active];
    d.cur = h.line;
    const y = (h.line - 1) * LH;
    if (y < vp.scrollTop + LH * 2 || y > vp.scrollTop + vp.clientHeight - LH * 3)
      centerLine(h.line);
    $("#find-count").textContent = S.find.active + 1 + " / " + n;
    render();
    updateStatus();
  }
  function flashFind(q) {
    const d = doc_();
    if (!d || !q)
      return;
    S.find = { q, ci: true, hits: [{ line: d.cur, n: 0 }], byLine: new Set([d.cur]), active: 0 };
    setTimeout(paint, 0);
  }
  function initFind() {
    findInput.addEventListener("input", runFind);
    findInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        jumpToHit(S.find ? S.find.active + (e.shiftKey ? -1 : 1) : 0);
      }
      if (e.key === "Escape") {
        clearFind();
        vp.focus();
      }
    });
    $("#find-next").addEventListener("click", () => jumpToHit(S.find ? S.find.active + 1 : 0));
    $("#find-prev").addEventListener("click", () => jumpToHit(S.find ? S.find.active - 1 : 0));
    $("#find-close").addEventListener("click", clearFind);
    $("#minimap-hits").addEventListener("click", (e) => {
      const r = $("#minimap-hits").getBoundingClientRect();
      const d = doc_();
      if (!d)
        return;
      centerLine(Math.round((e.clientY - r.top) / r.height * d.total));
      render();
    });
  }

  // web/src/selbar.js
  var status = $("#status");
  var statsEl = $("#sel-stats");
  var diffviewEl = $("#diffview");
  var SEL_KEYS = { KeyC: "copy-ref", KeyA: "copy-agent" };
  var current = null;
  var allText = null;
  var allInfo = null;
  function getSelectedRangeInfo() {
    if (S.selAll)
      return allInfo;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount)
      return null;
    const d = doc_();
    if (!d)
      return null;
    const range = sel.getRangeAt(0);
    if (diffviewEl && !diffviewEl.hidden && diffviewEl.contains(range.commonAncestorContainer)) {
      return diffSelection(range, d);
    }
    if (!vp.contains(range.commonAncestorContainer))
      return null;
    const text = sel.toString().trim();
    if (!text)
      return null;
    let startEl = range.startContainer;
    if (startEl.nodeType !== 1)
      startEl = startEl.parentElement;
    let endEl = range.endContainer;
    if (endEl.nodeType !== 1)
      endEl = endEl.parentElement;
    const startRow = startEl ? startEl.closest(".row") : null;
    const endRow = endEl ? endEl.closest(".row") : null;
    let l1 = d.cur || 1, l2 = d.cur || 1;
    if (startRow && startRow.dataset.l)
      l1 = +startRow.dataset.l;
    if (endRow && endRow.dataset.l)
      l2 = +endRow.dataset.l;
    if (l1 > l2) {
      const tmp = l1;
      l1 = l2;
      l2 = tmp;
    }
    return { text, l1, l2, path: d.path };
  }
  function diffSelection(range, d) {
    let l1 = Infinity, l2 = -Infinity, at1 = Infinity, at2 = -Infinity;
    const parts = [];
    const seen = new Set;
    for (const el of diffviewEl.querySelectorAll("[data-l], [data-at]")) {
      if (!range.intersectsNode(el))
        continue;
      const code = el.querySelector(".diff-code");
      if (el.dataset.l !== undefined) {
        const n = +el.dataset.l;
        if (n < l1)
          l1 = n;
        if (n > l2)
          l2 = n;
        if (seen.has(n))
          continue;
        seen.add(n);
      } else {
        const n = +el.dataset.at;
        if (n < at1)
          at1 = n;
        if (n > at2)
          at2 = n;
      }
      parts.push(code ? code.textContent : "");
    }
    if (!parts.length)
      return null;
    if (l1 === Infinity) {
      const last = Math.max(1, d.total || 1);
      l1 = Math.min(last, Math.max(1, at1 - 1));
      l2 = Math.max(l1, Math.min(last, at2));
    }
    const text = parts.join(`
`).trim();
    if (!text)
      return null;
    return { text, l1, l2, path: d.path, fromDiff: true };
  }
  var selectionRef = ({ path, l1, l2 }) => path + ":" + (l1 === l2 ? l1 : l1 + "-" + l2);
  function showSelectionBar(info) {
    current = info;
    const lines = info.l2 - info.l1 + 1;
    statsEl.textContent = (lines === 1 ? "1 line" : lines + " lines") + " · " + info.text.length.toLocaleString() + " chars";
    status.classList.add("selecting");
    fitStatus();
  }
  function hideSelectionBar() {
    closeSelMenu();
    if (!current)
      return;
    current = null;
    if (statsEl)
      statsEl.textContent = "";
    status.classList.remove("selecting");
    fitStatus();
  }
  function updateSelectionBar() {
    const info = getSelectedRangeInfo();
    if (info)
      showSelectionBar(info);
    else
      hideSelectionBar();
  }
  function selectAll() {
    const d = doc_();
    if (!d)
      return;
    window.getSelection()?.removeAllRanges();
    S.selAll = d;
    allInfo = null;
    render();
    const text = allText = fetch("/api/raw?path=" + encodeURIComponent(d.path)).then((r) => {
      if (!r.ok)
        throw new Error(r.statusText);
      return r.text();
    });
    text.then((t) => {
      if (allText !== text)
        return;
      allInfo = { text: t, l1: 1, l2: d.total, path: d.path };
      showSelectionBar(allInfo);
    }, () => {
      if (allText !== text)
        return;
      clearSelectAll();
      showToast("!", "Could not read " + d.path);
    });
  }
  function clearSelectAll() {
    if (!S.selAll)
      return;
    S.selAll = null;
    allText = null;
    allInfo = null;
    render();
    hideSelectionBar();
  }
  function copySelectAll() {
    const d = S.selAll;
    if (!d || !allText)
      return false;
    allText.then((t) => copyToClipboard(t, "Copied " + d.path + " (" + d.total.toLocaleString() + " lines)"), () => {});
    return true;
  }
  function runSelectionAction(act) {
    if (!current)
      return false;
    const { text, path } = current;
    const ref = selectionRef(current);
    if (act === "copy-ref") {
      copyToClipboard(ref, "Copied");
    } else if (act === "copy-agent") {
      const ext = path.split(".").pop() || "";
      const lineStr = current.l1 === current.l2 ? "line " + current.l1 : "lines " + current.l1 + "-" + current.l2;
      const snippet = "@" + path + " " + lineStr + "\n```" + ext + `
` + text + "\n```";
      copyToClipboard(snippet, "Copied");
    } else {
      return false;
    }
    return true;
  }
  var menu = $("#sel-menu");
  function closeSelMenu() {
    if (menu && !menu.hidden)
      menu.hidden = true;
  }
  var SEL_MENU_ITEMS = [
    { sel: "copy-ref", label: "Copy Ref", keys: "Alt+C" },
    { sel: "copy-agent", label: "Copy with Context", keys: "Alt+A" }
  ];
  function openSelMenu(x, y) {
    menu.replaceChildren();
    for (const item of SEL_MENU_ITEMS) {
      const btn = document.createElement("button");
      btn.className = "sel-menu-item";
      btn.dataset.sel = item.sel;
      btn.setAttribute("role", "menuitem");
      const label = document.createElement("span");
      label.textContent = item.label;
      btn.append(label);
      const kbd = document.createElement("kbd");
      kbd.className = "footer-kbd";
      kbd.textContent = keyLabel(item.keys);
      btn.append(kbd);
      menu.append(btn);
    }
    menu.hidden = false;
    const { offsetWidth: w, offsetHeight: h } = menu;
    menu.style.left = Math.max(4, x + w > innerWidth - 4 ? x - w : x) + "px";
    menu.style.top = Math.max(4, y + h > innerHeight - 4 ? y - h : y) + "px";
  }
  var bar = () => $("#footer-sel");
  function initSelectionBar() {
    document.addEventListener("mouseup", () => setTimeout(updateSelectionBar, 20));
    vp.addEventListener("keyup", (e) => {
      if (e.shiftKey)
        setTimeout(updateSelectionBar, 20);
    });
    document.addEventListener("selectionchange", () => updateSelectionBar());
    document.addEventListener("mousedown", (e) => {
      if (!S.selAll || e.button === 2 || e.target.closest?.("#footer-sel, #sel-menu"))
        return;
      if (e.target === vp && (e.offsetX >= vp.clientWidth || e.offsetY >= vp.clientHeight))
        return;
      clearSelectAll();
    }, true);
    for (const el of [bar(), menu]) {
      if (!el)
        continue;
      el.addEventListener("mousedown", (e) => e.preventDefault());
      el.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-sel]");
        if (!btn)
          return;
        closeSelMenu();
        runSelectionAction(btn.dataset.sel);
      });
    }
    if (!menu)
      return;
    document.addEventListener("contextmenu", (e) => {
      if (menu.contains(e.target)) {
        e.preventDefault();
        return;
      }
      const inCode = vp.contains(e.target) || diffviewEl && !diffviewEl.hidden && diffviewEl.contains(e.target);
      if (!inCode) {
        closeSelMenu();
        return;
      }
      updateSelectionBar();
      if (!current) {
        closeSelMenu();
        return;
      }
      e.preventDefault();
      openSelMenu(e.clientX, e.clientY);
    });
    document.addEventListener("mousedown", (e) => {
      if (!menu.hidden && !menu.contains(e.target))
        closeSelMenu();
    }, true);
    addEventListener("keydown", (e) => {
      if (e.key === "Escape")
        closeSelMenu();
    });
    addEventListener("resize", closeSelMenu);
    addEventListener("blur", closeSelMenu);
    document.addEventListener("scroll", closeSelMenu, true);
  }

  // web/src/diff.js
  var diffview = $("#diffview");
  var diffContent = $("#diffcontent");
  var shown = null;
  function syncDiffView(force = false) {
    const d = doc_();
    const want = d && d.diffMode ? d : null;
    if (force && want) {
      want.diffText = undefined;
      want.diffHunks = undefined;
    }
    if (want !== shown || force) {
      shown = want;
      diffview.hidden = !want;
      if (want)
        drawDiff(want, force);
      else
        diffContent.replaceChildren();
    } else if (want && want.diffHunks !== undefined) {
      renderDiff(want);
    }
  }
  function diffScrollTop() {
    return diffview.hidden ? 0 : diffview.scrollTop;
  }
  async function toggleDiff() {
    if (!S.meta?.git)
      return;
    const d = doc_();
    if (!d)
      return;
    if (!d.diffMode && !d.diffAvailable) {
      setStatusNote("No diff — clean file or not a git repo", 4000);
      return;
    }
    setDiffMode(d.diffMode ? "source" : "split");
  }
  async function setDiffMode(mode) {
    const d = doc_();
    if (!d)
      return;
    if (mode !== "source" && !d.diffAvailable) {
      setStatusNote("No diff — clean file or not a git repo", 4000);
      return;
    }
    if (mode === "source") {
      d.diffMode = null;
      d.diffDismissed = true;
    } else {
      d.diffMode = "split";
      d.diffDismissed = false;
    }
    syncDiffView();
    updateStatus();
  }
  async function drawDiff(d, force = false) {
    if (force || d.diffText === undefined) {
      diffContent.replaceChildren();
      try {
        d.diffReq = api("/api/diff", { path: d.path });
        const j = await d.diffReq;
        d.diffText = j.diff || "";
        d.diffHunks = parseDiff(d.diffText);
      } catch (e) {
        d.diffText = "";
        d.diffHunks = [];
        setStatusNote("No diff: " + e.message, 4000);
      } finally {
        d.diffReq = null;
      }
      if (shown !== d)
        return;
    }
    renderDiff(d);
    if (d.diffScroll) {
      diffview.scrollTop = d.diffScroll;
      d.diffScroll = 0;
    }
  }
  function renderDiff(d) {
    diffContent.replaceChildren();
    if (!d.diffHunks || !d.diffHunks.length) {
      const p = document.createElement("div");
      p.className = "diff-empty";
      p.textContent = "No changes against HEAD.";
      diffContent.append(p);
      return;
    }
    const frag = document.createDocumentFragment();
    for (const hunk of d.diffHunks) {
      frag.append(hunkHeader(hunk));
      frag.append(splitTable(hunk));
    }
    diffContent.append(frag);
  }
  function hunkHeader(hunk) {
    const el = document.createElement("div");
    el.className = "diff-hunk-head";
    el.textContent = "@@ -" + hunk.oldStart + " +" + hunk.newStart + " @@";
    return el;
  }
  var HUNK_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@[ \t]?(.*)$/;
  function parseDiff(text) {
    if (!text)
      return [];
    const hunks = [];
    let cur = null, oldLine = 0, newLine = 0;
    for (const line of text.split(`
`)) {
      const m = HUNK_RE.exec(line);
      if (m) {
        oldLine = +m[1];
        newLine = +m[3];
        cur = { oldStart: oldLine, newStart: newLine, section: m[5] || "", rows: [] };
        hunks.push(cur);
        continue;
      }
      if (!cur || line === "" || line.startsWith("\\"))
        continue;
      const c = line[0], body = line.slice(1);
      if (c === "+")
        cur.rows.push({ type: "add", newLine: newLine++, text: body });
      else if (c === "-")
        cur.rows.push({ type: "del", oldLine: oldLine++, at: newLine, text: body });
      else
        cur.rows.push({ type: "ctx", oldLine: oldLine++, newLine: newLine++, text: body });
    }
    return hunks;
  }
  function splitTable(hunk) {
    const table = document.createElement("div");
    table.className = "diff-table diff-split";
    for (const pair of pairRows(hunk.rows)) {
      const r = document.createElement("div");
      r.className = "diff-row-pair";
      r.append(splitSide(pair.left, "left"), splitSide(pair.right, "right"));
      table.append(r);
    }
    return table;
  }
  function pairRows(rows) {
    const pairs = [];
    let i = 0;
    while (i < rows.length) {
      const row = rows[i];
      if (row.type === "ctx") {
        pairs.push({ left: row, right: row });
        i++;
        continue;
      }
      let dels = [], adds = [];
      while (i < rows.length && rows[i].type === "del")
        dels.push(rows[i++]);
      while (i < rows.length && rows[i].type === "add")
        adds.push(rows[i++]);
      const n = Math.max(dels.length, adds.length);
      for (let k = 0;k < n; k++)
        pairs.push({ left: dels[k] || null, right: adds[k] || null });
    }
    return pairs;
  }
  function splitSide(row, side) {
    const el = document.createElement("div");
    el.className = "diff-side diff-side-" + side + (row ? " diff-" + row.type : " diff-blank");
    if (!row) {
      el.append(lineCell(""), markerCell(""), codeCell(""));
      return el;
    }
    const ln = side === "left" ? row.oldLine : row.newLine;
    anchor(el, row);
    el.append(lineCell(ln), markerCell(row.type), codeCell(row.text));
    return el;
  }
  function anchor(el, row) {
    if (row.newLine !== undefined)
      el.dataset.l = row.newLine;
    else if (row.at !== undefined)
      el.dataset.at = row.at;
  }
  function lineCell(n) {
    const el = document.createElement("div");
    el.className = "diff-ln";
    el.textContent = n === "" || n === undefined ? "" : String(n);
    return el;
  }
  var MARKS = { add: "+", del: "-", ctx: "" };
  function markerCell(type) {
    const el = document.createElement("div");
    el.className = "diff-mk";
    el.textContent = MARKS[type] || "";
    return el;
  }
  function codeCell(text) {
    const el = document.createElement("div");
    el.className = "diff-code";
    el.innerHTML = esc(text || "") || "&nbsp;";
    return el;
  }
  function initDiff() {
    const sw = $("#diff-switch");
    if (!sw)
      return;
    sw.addEventListener("mousedown", (e) => {
      if (!e.target.closest("button"))
        e.preventDefault();
    });
    $("#diff-source")?.addEventListener("click", (e) => {
      e.stopPropagation();
      setDiffMode("source");
    });
    $("#diff-btn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      setDiffMode(doc_()?.diffMode || "split");
    });
  }

  // web/src/tabs.js
  var closedTabs = [];
  var MAX_CLOSED = 20;
  function syncImageView() {
    const wrap = $("#imgview");
    if (!wrap)
      return;
    const d = doc_();
    if (d && d.isImage) {
      wrap.hidden = false;
      const img = $("#imgview-img");
      if (img)
        img.src = "/api/raw?path=" + encodeURIComponent(d.path);
    } else {
      wrap.hidden = true;
    }
  }
  async function openFile(path, opts = {}) {
    const { line, push = true, col } = opts;
    let idx = S.tabs.findIndex((t) => t.path === path);
    if (idx < 0) {
      let j;
      const start = line ? Math.max(0, Math.floor((line - 1) / CHUNK) * CHUNK) : 0;
      try {
        j = await api("/api/file", { path, start, count: CHUNK });
      } catch (e) {
        setStatusNote(path + ": " + e.message, 4000);
        return;
      }
      const isImg = !!j.image;
      const hasDiff = !isImg && !!j.diffAvailable;
      const d = {
        path,
        name: path.split("/").pop(),
        lang: isImg ? "image" : j.lang,
        total: isImg ? 0 : j.total,
        maxCols: isImg ? 0 : j.maxCols,
        size: j.size,
        mtime: j.mtime,
        lines: isImg ? [] : new Array(j.total),
        chunks: new Set(isImg ? [] : [start / CHUNK]),
        pending: new Set,
        refining: new Set,
        scrollTop: 0,
        cur: line || 1,
        gen: 0,
        isImage: isImg,
        gutter: null,
        diffMode: hasDiff ? "split" : null,
        diffAvailable: hasDiff,
        diffDismissed: false
      };
      if (!isImg) {
        for (let i = 0;i < j.lines.length; i++)
          d.lines[j.start + i] = j.lines[i];
      }
      S.tabs.push(d);
      idx = S.tabs.length - 1;
      if (!isImg && j.refine)
        refineChunk(d, start / CHUNK);
      if (!isImg)
        loadGutter(d);
    }
    const prev = doc_();
    if (prev && prev !== S.tabs[idx])
      prev.scrollTop = vp.scrollTop;
    if (prev !== S.tabs[idx]) {
      clearSelectAll();
      clearFind();
    }
    S.active = idx;
    const d = S.tabs[idx];
    $("#empty").hidden = true;
    syncImageView();
    syncDiffView();
    if (!S.at || S.at.path !== d.path)
      S.at = null;
    drawTabs();
    drawCrumbs();
    layout();
    if (line) {
      d.cur = line;
      centerLine(line);
    } else
      vp.scrollTop = d.scrollTop;
    render();
    updateStatus();
    if (push)
      pushHistory(path, line || d.cur, col);
    saveWorkspaceState();
  }
  async function loadGutter(d) {
    if (!S.meta?.git)
      return;
    try {
      const j = await api("/api/gutter", { path: d.path });
      d.diffAvailable = !!j.available;
      if (j.available && d.diffMode === null && !d.diffDismissed) {
        d.diffMode = "split";
        if (doc_() === d) {
          syncDiffView();
        }
      }
      if (!j.available) {
        d.gutter = null;
      } else {
        const marks = new Map;
        for (const n of j.modified)
          marks.set(n, "mod");
        for (const n of j.added)
          marks.set(n, "add");
        d.gutter = { marks, dels: new Set(j.deleted) };
      }
      if (doc_() === d) {
        updateStatus();
        render();
      }
      drawTabs();
    } catch {}
  }
  async function reloadOpenTabs() {
    if (S.tabs.length === 0)
      return;
    const activeDoc = doc_();
    if (activeDoc)
      activeDoc.scrollTop = vp.scrollTop;
    const targets = S.tabs.map((t) => ({
      oldDoc: t,
      path: t.path,
      anchor: t.cur || 1,
      start: t.cur ? Math.max(0, Math.floor((t.cur - 1) / CHUNK) * CHUNK) : 0
    }));
    const results = await Promise.allSettled(targets.map((tgt) => api("/api/file", { path: tgt.path, start: tgt.start, count: CHUNK })));
    for (let i = 0;i < targets.length; i++) {
      const res = results[i];
      const tgt = targets[i];
      const idx = S.tabs.indexOf(tgt.oldDoc);
      if (idx < 0)
        continue;
      if (tgt.oldDoc.buf?.dirty)
        continue;
      if (res.status !== "fulfilled") {
        if (idx === S.active) {
          setStatusNote(tgt.path + ": " + (res.reason?.message || "failed to load"), 4000);
        }
        continue;
      }
      const j = res.value;
      if (j.image) {
        tgt.oldDoc.size = j.size;
        continue;
      }
      const keep = tgt.oldDoc;
      const hasDiff = !!j.diffAvailable;
      const newCur = Math.max(1, Math.min(keep.cur || 1, j.total));
      const diffMode = hasDiff ? keep.diffMode || null : null;
      const d = {
        path: tgt.path,
        name: tgt.path.split("/").pop(),
        lang: j.lang,
        total: j.total,
        maxCols: j.maxCols,
        size: j.size,
        lines: new Array(j.total),
        mtime: j.mtime,
        chunks: new Set([tgt.start / CHUNK]),
        pending: new Set,
        refining: new Set,
        scrollTop: keep.scrollTop || 0,
        cur: newCur,
        col: keep.col || 0,
        gen: 0,
        gutter: null,
        diffMode,
        diffAvailable: hasDiff,
        diffDismissed: !!keep.diffDismissed || !keep.diffMode,
        diffScroll: keep === activeDoc && keep.diffMode ? diffScrollTop() : 0
      };
      for (let k = 0;k < j.lines.length; k++) {
        d.lines[j.start + k] = j.lines[k];
      }
      S.tabs[idx] = d;
      if (j.refine)
        refineChunk(d, tgt.start / CHUNK);
    }
    await Promise.allSettled(S.tabs.filter((t) => !t.isImage).map((t) => loadGutter(t)));
    const d = doc_();
    if (d) {
      syncImageView();
      syncDiffView(true);
      layout();
      vp.scrollTop = d.scrollTop;
      render();
    }
    drawTabs();
    drawCrumbs();
    updateStatus();
    saveWorkspaceState();
  }
  function centerLine(n) {
    const y = (n - 1) * LH - Math.max(0, vp.clientHeight / 2 - LH * 2);
    vp.scrollTop = Math.max(0, y);
  }
  function closeTab(i) {
    const target = S.tabs[i];
    if (target?.buf?.dirty && !confirm("Discard unsaved changes to " + target.path + "?"))
      return;
    clearSelectAll();
    const [closed] = S.tabs.splice(i, 1);
    if (closed) {
      if (closed.path) {
        const scrollTop = i === S.active ? vp.scrollTop : closed.scrollTop;
        closedTabs.push({ path: closed.path, cur: closed.cur, scrollTop });
        if (closedTabs.length > MAX_CLOSED)
          closedTabs.shift();
        api("/api/close", { path: closed.path }).catch(() => {});
      }
      closed.lines = null;
      closed.chunks?.clear?.();
      closed.pending?.clear?.();
      closed.refining?.clear?.();
    }
    if (S.tabs.length === 0) {
      S.active = -1;
      syncImageView();
      syncDiffView();
      rowsEl.innerHTML = "";
      sizer.style.height = "0px";
      $("#empty").hidden = false;
      drawCrumbs();
      drawTabs();
      updateStatus();
      saveWorkspaceState();
      return;
    }
    S.active = Math.min(i, S.tabs.length - 1);
    const d = doc_();
    syncImageView();
    syncDiffView();
    drawTabs();
    drawCrumbs();
    layout();
    vp.scrollTop = d.scrollTop;
    render();
    updateStatus();
    saveWorkspaceState();
  }
  async function reopenClosedTab() {
    while (closedTabs.length) {
      const t = closedTabs.pop();
      if (S.tabs.some((d) => d.path === t.path))
        continue;
      await openFile(t.path, { line: t.cur });
      if (doc_()?.path !== t.path)
        return;
      vp.scrollTop = t.scrollTop;
      render();
      updateStatus();
      return;
    }
  }
  function drawTabs() {
    $("#tabs").innerHTML = S.tabs.map((t, i) => '<div class="tab' + (i === S.active ? " active" : "") + (t.isImage ? " tab-image" : "") + (t.diffAvailable ? " git-modified" : "") + '" data-i="' + i + '" title="' + esc(t.path) + '">' + (t.isImage ? '<svg class="tab-icon" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="2" y="2" width="12" height="12" rx="2"/><circle cx="5.5" cy="5.5" r="1.5"/><path d="M14 10l-3.5-3.5L3 14"/></svg>' : "") + '<span class="tn">' + esc(t.name) + "</span>" + (t.buf?.dirty ? '<span class="tab-dirty-dot" title="' + withKeys("Unsaved edit ({Mod+S} to save)") + '">●</span>' : "") + (t.diffAvailable ? '<span class="tab-git-dot" title="Modified in git">●</span>' : "") + '<span class="x" data-close="' + i + '" title="' + withKeys("Close tab ({Alt+W})") + '"><svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6"/></svg></span></div>').join("");
    const act = $("#tabs .tab.active");
    if (act)
      act.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  function switchTab(i) {
    if (i === S.active || !S.tabs[i])
      return;
    const prev = doc_();
    if (prev)
      prev.scrollTop = vp.scrollTop;
    S.active = i;
    syncImageView();
    syncDiffView();
    clearFind();
    clearSelectAll();
    S.at = null;
    drawTabs();
    drawCrumbs();
    layout();
    vp.scrollTop = S.tabs[i].scrollTop;
    render();
    updateStatus();
    pushHistory(S.tabs[i].path, S.tabs[i].cur);
    saveWorkspaceState();
  }
  function saveWorkspaceState() {
    try {
      const tabs = S.tabs.map((t) => ({ path: t.path, cur: t.cur }));
      sessionStorage.setItem("px1.tabs", JSON.stringify({ tabs, active: S.active }));
    } catch {}
  }
  async function restoreWorkspaceTabs() {
    try {
      const saved = sessionStorage.getItem("px1.tabs");
      if (!saved)
        return false;
      const { tabs, active } = JSON.parse(saved);
      if (!Array.isArray(tabs) || tabs.length === 0)
        return false;
      for (const t of tabs) {
        if (t.path)
          await openFile(t.path, { line: t.cur, push: false });
      }
      if (typeof active === "number" && active >= 0 && active < S.tabs.length) {
        switchTab(active);
      }
      return true;
    } catch {
      return false;
    }
  }
  function drawCrumbs() {
    const el = $("#crumbs");
    if (el)
      el.innerHTML = "";
  }
  function initTabs() {
    $("#tabs").addEventListener("click", (e) => {
      const x = e.target.closest("[data-close]");
      if (x) {
        closeTab(+x.dataset.close);
        return;
      }
      const t = e.target.closest(".tab");
      if (t)
        switchTab(+t.dataset.i);
    });
    $("#tabs").addEventListener("auxclick", (e) => {
      const t = e.target.closest(".tab");
      if (t && e.button === 1) {
        e.preventDefault();
        closeTab(+t.dataset.i);
      }
    });
    const crumbsEl = $("#crumbs");
    if (crumbsEl) {
      crumbsEl.addEventListener("click", (e) => {
        const c = e.target.closest("[data-dir]");
        if (c) {
          showPanel("files");
          revealDir(c.dataset.dir);
        }
      });
    }
    addEventListener("beforeunload", (e) => {
      if (S.tabs.some((t) => t.buf?.dirty)) {
        e.preventDefault();
        e.returnValue = "";
      }
    });
  }

  // web/src/search.js
  var resultsEl = $("#results");
  var lastResults = null;
  var searchAbort = null;
  function cancelSearch() {
    if (searchAbort) {
      searchAbort.abort();
      searchAbort = null;
    }
  }
  var runSearch = debounce(async () => {
    const qEl = $("#q");
    if (!qEl || !resultsEl)
      return;
    const q = qEl.value;
    if (!q.trim()) {
      cancelSearch();
      resultsEl.innerHTML = "";
      return;
    }
    cancelSearch();
    const controller = new AbortController;
    searchAbort = controller;
    resultsEl.innerHTML = '<div class="hint">searching…</div>';
    const params = {
      q,
      glob: $("#glob")?.value || "",
      case: $("#o-case")?.classList.contains("on") ? 1 : "",
      word: $("#o-word")?.classList.contains("on") ? 1 : "",
      re: $("#o-re")?.classList.contains("on") ? 1 : ""
    };
    try {
      const j = await api("/api/search", params, { signal: controller.signal });
      if (searchAbort === controller) {
        searchAbort = null;
        renderResults(j);
      }
    } catch (e) {
      if (e.name === "AbortError")
        return;
      if (searchAbort === controller) {
        searchAbort = null;
        resultsEl.innerHTML = '<div class="hint">' + esc(e.message) + "</div>";
      }
    }
  }, 160);
  function renderResults(j) {
    lastResults = j;
    if (!resultsEl)
      return;
    if (!j.results || !j.results.length) {
      resultsEl.innerHTML = '<div class="hint">No results.</div>';
      return;
    }
    const head = j.header || j.total.toLocaleString() + " result" + (j.total === 1 ? "" : "s") + " in " + j.files.toLocaleString() + " file" + (j.files === 1 ? "" : "s") + (j.truncated ? " (truncated)" : "");
    let html = '<div class="hint">' + esc(head) + "</div>";
    for (const f of j.results) {
      html += '<div class="rfile" data-toggle="' + esc(f.path) + '" title="' + esc(f.path) + '">' + '<span class="ar">&#9660;</span>' + (f.ext ? '<span class="ext">ext</span>' : "") + '<span class="fp">' + esc(displayPath(f.path)) + "</span>" + '<span class="cnt">' + f.matches.length + "</span></div>" + '<div data-group="' + esc(f.path) + '">';
      for (const m of f.matches) {
        html += '<div class="rline" data-p="' + esc(f.path) + '" data-n="' + m.line + '" title="Jump to ' + esc(f.path) + ":" + m.line + '">' + '<span class="rn">' + m.line + '</span><span class="rt">' + esc(m.pre) + "<mark>" + esc(m.mid) + "</mark>" + esc(m.post) + "</span></div>";
      }
      html += "</div>";
    }
    resultsEl.innerHTML = html;
  }
  function displayPath(p) {
    if (p.length <= 48)
      return p;
    const parts = p.split("/");
    return "…/" + parts.slice(-3).join("/");
  }
  function showSearchPanel() {
    document.body.classList.remove("right-hidden");
    layout();
    render();
    $("#q")?.focus();
  }
  function hideSearchPanel() {
    cancelSearch();
    document.body.classList.add("right-hidden");
    layout();
    render();
  }
  function toggleSearchPanel() {
    if (document.body.classList.contains("right-hidden"))
      showSearchPanel();
    else
      hideSearchPanel();
  }
  function initSearchPanel() {
    $("#btn-close-right")?.addEventListener("click", hideSearchPanel);
    const rrz = $("#right-resizer");
    if (!rrz)
      return;
    let dragging = false;
    rrz.addEventListener("mousedown", (e) => {
      dragging = true;
      rrz.classList.add("drag");
      e.preventDefault();
    });
    addEventListener("mousemove", (e) => {
      if (!dragging)
        return;
      const w = Math.max(200, Math.min(700, window.innerWidth - e.clientX));
      $("#right-side").style.width = w + "px";
    });
    addEventListener("mouseup", () => {
      if (dragging) {
        dragging = false;
        rrz.classList.remove("drag");
        layout();
        render();
      }
    });
  }
  function initSearch() {
    initSearchPanel();
    if (!resultsEl)
      return;
    resultsEl.addEventListener("click", (e) => {
      const t = e.target.closest("[data-toggle]");
      if (t) {
        const g = resultsEl.querySelector('[data-group="' + CSS.escape(t.dataset.toggle) + '"]');
        const hidden = g.style.display === "none";
        g.style.display = hidden ? "" : "none";
        $(".ar", t).innerHTML = hidden ? "&#9660;" : "&#9654;";
        return;
      }
      const r = e.target.closest(".rline");
      if (r) {
        $$(".rline.sel", resultsEl).forEach((x) => x.classList.remove("sel"));
        r.classList.add("sel");
        openFile(r.dataset.p, { line: +r.dataset.n });
        const q = $("#q").value;
        if (q)
          flashFind(q);
      }
    });
    $("#q").addEventListener("input", runSearch);
    $("#glob").addEventListener("input", runSearch);
    $$(".opt").forEach((b) => b.addEventListener("click", () => {
      b.classList.toggle("on");
      runSearch();
    }));
    $("#q").addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const f = $(".rline", resultsEl);
        if (f)
          f.click();
      }
    });
  }

  // web/src/scm.js
  var groupsEl = $("#scm-groups");
  var messageEl = $("#scm-message");
  var errEl = $("#scm-err");
  var badgeEl = $("#scm-badge");
  var syncEl = $("#scm-sync");
  var syncTextEl = $("#scm-sync-text");
  var pushBtn = $("#scm-push-btn");
  var STATUS_LABEL = { A: "A", M: "M", D: "D", R: "R", C: "C", "!": "!", U: "U" };
  function setErr(msg) {
    if (!errEl)
      return;
    errEl.textContent = msg || "";
    errEl.hidden = !msg;
  }
  function showScm() {
    $("#side-tab-files")?.classList.remove("active");
    $("#side-tab-scm")?.classList.add("active");
    $("#tree").hidden = true;
    $("#scm").hidden = false;
    loadScmStatus();
  }
  function showFiles() {
    $("#side-tab-scm")?.classList.remove("active");
    $("#side-tab-files")?.classList.add("active");
    $("#scm").hidden = true;
    $("#tree").hidden = false;
  }
  function fileRow(f, staged) {
    const code = staged ? f.staged : f.unstaged;
    const label = STATUS_LABEL[code] || code;
    const action = staged ? "unstage" : "stage";
    const actionLabel = staged ? "Unstage" : "Stage";
    const discardBtn = staged ? "" : '<button class="scm-action mini" data-scm-action="discard" data-path="' + esc(f.path) + '" title="Discard changes">&#8634;</button>';
    return '<div class="scm-row" data-path="' + esc(f.path) + '">' + '<span class="scm-status scm-' + esc(code) + '" title="' + esc(code) + '">' + esc(label) + "</span>" + '<span class="scm-path" title="' + esc(f.path) + '">' + esc(f.path) + "</span>" + discardBtn + '<button class="scm-action mini" data-scm-action="' + action + '" data-path="' + esc(f.path) + '" title="' + esc(actionLabel) + '">' + (staged ? "&#8722;" : "&#43;") + "</button></div>";
  }
  function groupHead(title, count, groupActions) {
    return '<div class="scm-group-head"><span>' + esc(title) + ' <span class="scm-count">' + count + "</span></span>" + '<span class="scm-group-actions">' + groupActions + "</span></div>";
  }
  async function loadScmStatus() {
    if (!groupsEl)
      return;
    let j;
    try {
      j = await api("/api/git/status");
    } catch (e) {
      groupsEl.innerHTML = '<div class="hint">' + esc(e.message) + "</div>";
      return;
    }
    const files = j.files || [];
    if (!j.available) {
      groupsEl.innerHTML = '<div class="hint">Not a git repository.</div>';
      if (badgeEl)
        badgeEl.hidden = true;
      return;
    }
    const staged = files.filter((f) => f.staged);
    const unstaged = files.filter((f) => f.unstaged);
    if (badgeEl) {
      const n = files.length;
      badgeEl.textContent = String(n);
      badgeEl.hidden = n === 0;
    }
    if (!files.length) {
      groupsEl.innerHTML = '<div class="hint">No changes.</div>';
      await checkSyncStatus();
      return;
    }
    const stagedActions = staged.length ? '<button class="scm-group-action mini" data-scm-group-action="unstage-all" title="Unstage all">&#8722;</button>' : "";
    const unstagedActions = unstaged.length ? '<button class="scm-group-action mini" data-scm-group-action="discard-all" title="Discard all changes">&#8634;</button>' + '<button class="scm-group-action mini" data-scm-group-action="stage-all" title="Stage all">&#43;</button>' : "";
    let html = "";
    html += groupHead("Staged Changes", staged.length, stagedActions);
    html += staged.length ? staged.map((f) => fileRow(f, true)).join("") : '<div class="hint">Nothing staged.</div>';
    html += groupHead("Changes", unstaged.length, unstagedActions);
    html += unstaged.length ? unstaged.map((f) => fileRow(f, false)).join("") : '<div class="hint">No unstaged changes.</div>';
    groupsEl.innerHTML = html;
    await checkSyncStatus();
  }
  async function checkSyncStatus() {
    if (!syncEl)
      return;
    let st;
    try {
      st = await api("/api/git/sync-status");
    } catch {
      syncEl.hidden = true;
      return;
    }
    if (!st.hasUpstream || st.ahead === 0 && st.behind === 0) {
      syncEl.hidden = true;
      return;
    }
    const parts = [];
    if (st.ahead > 0)
      parts.push("↑" + st.ahead);
    if (st.behind > 0)
      parts.push("↓" + st.behind);
    syncTextEl.textContent = parts.join(" ") + " vs " + st.upstream;
    if (pushBtn)
      pushBtn.hidden = st.ahead === 0;
    syncEl.hidden = false;
  }
  async function push() {
    if (!pushBtn)
      return;
    pushBtn.disabled = true;
    const label = pushBtn.textContent;
    pushBtn.textContent = "Pushing…";
    try {
      await apiPost("/api/git/push");
      showToast("✓", "Pushed");
      await checkSyncStatus();
    } catch (e) {
      showToast("!", "Push failed: " + e.message);
    } finally {
      pushBtn.disabled = false;
      pushBtn.textContent = label;
    }
  }
  async function stage(path) {
    try {
      await apiPost("/api/git/stage", { path });
      await loadScmStatus();
      await refreshTree();
    } catch (e) {
      showToast("!", "Stage failed: " + e.message);
    }
  }
  async function unstage(path) {
    try {
      await apiPost("/api/git/unstage", { path });
      await loadScmStatus();
      await refreshTree();
    } catch (e) {
      showToast("!", "Unstage failed: " + e.message);
    }
  }
  async function discard(path) {
    if (!confirm("Discard changes to " + path + "? This cannot be undone."))
      return;
    try {
      await apiPost("/api/git/discard", { path });
      await loadScmStatus();
      await refreshTree();
      await reloadOpenTabs();
    } catch (e) {
      showToast("!", "Discard failed: " + e.message);
    }
  }
  async function currentPaths(staged) {
    const j = await api("/api/git/status");
    return (j.files || []).filter((f) => staged ? f.staged : f.unstaged).map((f) => f.path);
  }
  async function stageAll() {
    const paths = await currentPaths(false);
    if (!paths.length)
      return;
    try {
      await apiPostJson("/api/git/stage-all", { paths });
    } catch (e) {
      showToast("!", "Stage all failed: " + e.message);
    }
    await loadScmStatus();
    await refreshTree();
  }
  async function unstageAll() {
    const paths = await currentPaths(true);
    if (!paths.length)
      return;
    try {
      await apiPostJson("/api/git/unstage-all", { paths });
    } catch (e) {
      showToast("!", "Unstage all failed: " + e.message);
    }
    await loadScmStatus();
    await refreshTree();
  }
  async function discardAll() {
    const paths = await currentPaths(false);
    if (!paths.length)
      return;
    if (!confirm("Discard changes to " + paths.length + " file" + (paths.length === 1 ? "" : "s") + "? This cannot be undone."))
      return;
    try {
      await apiPostJson("/api/git/discard-all", { paths });
    } catch (e) {
      showToast("!", "Discard all failed: " + e.message);
    }
    await loadScmStatus();
    await refreshTree();
    await reloadOpenTabs();
  }
  async function generateMessage() {
    setErr("");
    const btn = $("#scm-generate");
    if (btn) {
      btn.disabled = true;
      btn.classList.add("generating");
      btn.title = "Generating…";
    }
    try {
      const j = await apiPostJson("/api/git/commit-message", {});
      if (messageEl)
        messageEl.value = j.message || "";
    } catch (e) {
      setErr(e.message);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.classList.remove("generating");
        btn.title = "Generate a commit message from staged changes";
      }
    }
  }
  async function commit() {
    setErr("");
    const message = (messageEl?.value || "").trim();
    if (!message) {
      setErr("Commit message is empty.");
      return;
    }
    const btn = $("#scm-commit-btn");
    if (btn)
      btn.disabled = true;
    try {
      await apiPostJson("/api/git/commit", { message });
      if (messageEl)
        messageEl.value = "";
      showToast("✓", "Committed");
      await loadScmStatus();
      await refreshTree();
      await reloadOpenTabs();
    } catch (e) {
      setErr(e.message);
    } finally {
      if (btn)
        btn.disabled = false;
    }
  }
  function initScm() {
    if (!groupsEl)
      return;
    $("#side-tab-files")?.addEventListener("click", () => {
      showFiles();
      layout();
      render();
    });
    $("#side-tab-scm")?.addEventListener("click", () => {
      showScm();
      layout();
      render();
    });
    pushBtn?.addEventListener("click", push);
    groupsEl.addEventListener("click", (e) => {
      const groupBtn = e.target.closest("[data-scm-group-action]");
      if (groupBtn) {
        const act = groupBtn.dataset.scmGroupAction;
        if (act === "stage-all")
          stageAll();
        else if (act === "unstage-all")
          unstageAll();
        else if (act === "discard-all")
          discardAll();
        return;
      }
      const btn = e.target.closest("[data-scm-action]");
      if (btn) {
        const path = btn.dataset.path;
        const act = btn.dataset.scmAction;
        if (act === "stage")
          stage(path);
        else if (act === "unstage")
          unstage(path);
        else if (act === "discard")
          discard(path);
        return;
      }
      const row = e.target.closest(".scm-row");
      if (row)
        openFile(row.dataset.path);
    });
    $("#scm-generate")?.addEventListener("click", generateMessage);
    $("#scm-commit-btn")?.addEventListener("click", commit);
    messageEl?.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        commit();
      }
    });
  }

  // web/src/theme.js
  var KEY = "px1.theme";
  var DEFAULT_THEME = "github-dark";
  var THEME_SELECTOR = /^(?::root|html)?\[data-theme=["']?([\w-]+)["']?\]$/;
  var themes = null;
  function listThemes() {
    if (themes)
      return themes;
    const found = new Map;
    const walk = (rules) => {
      for (const r of rules) {
        if (r.styleSheet) {
          try {
            walk(r.styleSheet.cssRules);
          } catch {}
          continue;
        }
        if (!r.selectorText) {
          if (r.cssRules)
            walk(r.cssRules);
          continue;
        }
        for (const part of r.selectorText.split(",")) {
          const m = part.trim().match(THEME_SELECTOR);
          if (!m)
            continue;
          const t = found.get(m[1]) || { id: m[1], name: m[1], scheme: "" };
          const name = r.style.getPropertyValue("--theme-name").trim().replace(/^["']|["']$/g, "");
          const scheme = r.style.getPropertyValue("color-scheme").trim();
          if (name)
            t.name = name;
          if (scheme)
            t.scheme = scheme;
          found.set(m[1], t);
        }
      }
    };
    for (const sheet of document.styleSheets) {
      try {
        walk(sheet.cssRules);
      } catch {}
    }
    themes = [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
    return themes;
  }
  var currentTheme = () => document.documentElement.dataset.theme;
  function setTheme(id, persist = true) {
    if (!listThemes().some((t) => t.id === id))
      return false;
    document.documentElement.dataset.theme = id;
    if (persist) {
      try {
        localStorage.setItem(KEY, id);
      } catch {}
    }
    return true;
  }
  function cycleTheme() {
    const all = listThemes();
    if (!all.length)
      return;
    const next = all[(all.findIndex((t) => t.id === currentTheme()) + 1) % all.length];
    setTheme(next.id);
    showToast("Theme", next.name);
  }
  function initTheme() {
    let saved = null;
    try {
      saved = localStorage.getItem(KEY);
    } catch {}
    if (saved && setTheme(saved, false))
      return;
    if (setTheme(DEFAULT_THEME, false))
      return;
    const all = listThemes();
    if (all.length && !all.some((t) => t.id === currentTheme()))
      setTheme(all[0].id, false);
  }

  // web/src/edit.js
  var MAX_EDIT_BYTES = 2 * 1024 * 1024;
  var MAX_LIVE_HIGHLIGHT_BYTES = 256 * 1024;
  var UNDO_LIMIT = 100;
  var BURST_MS = 500;
  function editAvailable(d) {
    return !!d && !d.isImage && typeof d.size === "number" && d.size <= MAX_EDIT_BYTES;
  }
  function isDirty(d) {
    return !!(d && d.buf && d.buf.dirty);
  }
  function bufferText(d) {
    return d.buf.lines.join(`
`) + (d.buf.trailingNL ? `
` : "");
  }
  function colOf(d) {
    return d.col === Infinity ? lineText(d, d.cur).length : d.col || 0;
  }
  async function ensureBuffer(d) {
    if (d.buf)
      return d.buf;
    if (!d._bufPromise) {
      d._bufPromise = (async () => {
        try {
          const r = await fetch("/api/raw?path=" + encodeURIComponent(d.path));
          if (!r.ok)
            throw new Error("failed to load file (status " + r.status + ")");
          const text = await r.text();
          const trailingNL = text.endsWith(`
`);
          const lines = (trailingNL ? text.slice(0, -1) : text).split(`
`);
          d.buf = {
            lines,
            trailingNL,
            highlighted: [],
            dirty: false,
            baseMtime: d.mtime || 0,
            baseSize: typeof d.size === "number" ? d.size : 0,
            gen: 0,
            undo: [],
            redo: [],
            lastKind: "",
            lastEditAt: 0
          };
          d.total = lines.length;
          S.occ = null;
          clearFind();
          scheduleHighlight(d, true);
        } catch (e) {
          showToast("!", "Could not start editing: " + e.message);
        } finally {
          d._bufPromise = null;
        }
        return d.buf;
      })();
    }
    return d._bufPromise;
  }
  function snapshot(d) {
    return { lines: d.buf.lines.slice(), cur: d.cur, col: colOf(d) };
  }
  function beginEdit(d, kind) {
    const now = Date.now();
    const sameBurst = kind === "char" && d.buf.lastKind === "char" && now - d.buf.lastEditAt < BURST_MS;
    if (!sameBurst) {
      d.buf.undo.push(snapshot(d));
      if (d.buf.undo.length > UNDO_LIMIT)
        d.buf.undo.shift();
      d.buf.redo = [];
    }
    d.buf.lastKind = kind;
    d.buf.lastEditAt = now;
  }
  function afterEdit(d, structural) {
    d.buf.dirty = true;
    d.buf.gen++;
    d.buf.highlighted = [];
    d.buf.revealPending = true;
    d.selAnchor = null;
    d.maxCols = Math.max(d.maxCols || 0, lineText(d, d.cur).length);
    drawTabs();
    if (structural)
      layout();
    render();
    updateDomSelection();
    updateStatus();
    scheduleHighlight(d);
  }
  function selRange(d) {
    if (!d.selAnchor)
      return null;
    const a = d.selAnchor, b = { line: d.cur, col: colOf(d) };
    if (a.line === b.line && a.col === b.col)
      return null;
    return a.line < b.line || a.line === b.line && a.col < b.col ? { start: a, end: b } : { start: b, end: a };
  }
  function deleteSelectionRange(d, { start, end }) {
    if (start.line === end.line) {
      const line = d.buf.lines[start.line - 1];
      d.buf.lines[start.line - 1] = line.slice(0, start.col) + line.slice(end.col);
    } else {
      const first = d.buf.lines[start.line - 1].slice(0, start.col);
      const last = d.buf.lines[end.line - 1].slice(end.col);
      d.buf.lines.splice(start.line - 1, end.line - start.line + 1, first + last);
    }
    d.cur = start.line;
    d.col = start.col;
    d.selAnchor = null;
    d.total = d.buf.lines.length;
  }
  function applyInsertAt(d, s) {
    const col = colOf(d);
    const parts = s.split(`
`);
    const line = d.buf.lines[d.cur - 1];
    const before = line.slice(0, col), after = line.slice(col);
    if (parts.length === 1) {
      d.buf.lines[d.cur - 1] = before + parts[0] + after;
      d.col = col + parts[0].length;
      return false;
    }
    const newLines = [before + parts[0], ...parts.slice(1, -1), parts[parts.length - 1] + after];
    d.buf.lines.splice(d.cur - 1, 1, ...newLines);
    d.cur += parts.length - 1;
    d.col = parts[parts.length - 1].length;
    d.total = d.buf.lines.length;
    return true;
  }
  async function insertText(d, s) {
    if (!await ensureBuffer(d))
      return;
    const range = selRange(d);
    const kind = !range && s.length === 1 && s !== `
` ? "char" : "other";
    beginEdit(d, kind);
    if (range)
      deleteSelectionRange(d, range);
    const structural = applyInsertAt(d, s);
    afterEdit(d, structural || !!range);
  }
  function insertNewline(d) {
    return insertText(d, `
`);
  }
  function insertTab(d) {
    return insertText(d, "\t");
  }
  async function backspace(d) {
    if (!await ensureBuffer(d))
      return;
    const range = selRange(d);
    if (range) {
      beginEdit(d, "other");
      deleteSelectionRange(d, range);
      afterEdit(d, true);
      return;
    }
    const col = colOf(d);
    if (col > 0) {
      beginEdit(d, "char-del");
      const line = d.buf.lines[d.cur - 1];
      d.buf.lines[d.cur - 1] = line.slice(0, col - 1) + line.slice(col);
      d.col = col - 1;
      afterEdit(d, false);
    } else if (d.cur > 1) {
      beginEdit(d, "other");
      const prevLen = d.buf.lines[d.cur - 2].length;
      d.buf.lines[d.cur - 2] += d.buf.lines[d.cur - 1];
      d.buf.lines.splice(d.cur - 1, 1);
      d.cur -= 1;
      d.col = prevLen;
      d.total = d.buf.lines.length;
      afterEdit(d, true);
    }
  }
  async function deleteForward(d) {
    if (!await ensureBuffer(d))
      return;
    const range = selRange(d);
    if (range) {
      beginEdit(d, "other");
      deleteSelectionRange(d, range);
      afterEdit(d, true);
      return;
    }
    const col = colOf(d);
    const line = d.buf.lines[d.cur - 1];
    if (col < line.length) {
      beginEdit(d, "char-del");
      d.buf.lines[d.cur - 1] = line.slice(0, col) + line.slice(col + 1);
      afterEdit(d, false);
    } else if (d.cur < d.total) {
      beginEdit(d, "other");
      d.buf.lines[d.cur - 1] = line + d.buf.lines[d.cur];
      d.buf.lines.splice(d.cur, 1);
      d.total = d.buf.lines.length;
      afterEdit(d, true);
    }
  }
  function wordStart(text, col) {
    let c = col - 1;
    while (c > 0 && /\s/.test(text[c]))
      c--;
    if (WORD.test(text[c])) {
      while (c > 0 && WORD.test(text[c - 1]))
        c--;
    } else {
      while (c > 0 && !WORD.test(text[c - 1]) && !/\s/.test(text[c - 1]))
        c--;
    }
    return Math.max(0, c);
  }
  function wordEnd(text, col) {
    const len = text.length;
    let c = col;
    if (WORD.test(text[c])) {
      while (c < len && WORD.test(text[c]))
        c++;
    } else if (!/\s/.test(text[c])) {
      while (c < len && !WORD.test(text[c]) && !/\s/.test(text[c]))
        c++;
    }
    while (c < len && /\s/.test(text[c]))
      c++;
    return c;
  }
  async function deleteWordBackward(d) {
    if (!await ensureBuffer(d))
      return;
    const range = selRange(d);
    if (range) {
      beginEdit(d, "other");
      deleteSelectionRange(d, range);
      afterEdit(d, true);
      return;
    }
    const col = colOf(d);
    if (col === 0)
      return backspace(d);
    const text = d.buf.lines[d.cur - 1];
    const start = wordStart(text, col);
    beginEdit(d, "other");
    d.buf.lines[d.cur - 1] = text.slice(0, start) + text.slice(col);
    d.col = start;
    afterEdit(d, false);
  }
  async function deleteWordForward(d) {
    if (!await ensureBuffer(d))
      return;
    const range = selRange(d);
    if (range) {
      beginEdit(d, "other");
      deleteSelectionRange(d, range);
      afterEdit(d, true);
      return;
    }
    const col = colOf(d);
    const text = d.buf.lines[d.cur - 1];
    if (col >= text.length)
      return deleteForward(d);
    const end = wordEnd(text, col);
    beginEdit(d, "other");
    d.buf.lines[d.cur - 1] = text.slice(0, col) + text.slice(end);
    d.col = col;
    afterEdit(d, false);
  }
  var LINE_COMMENT = {
    go: "//",
    c: "//",
    "c++": "//",
    "c#": "//",
    java: "//",
    javascript: "//",
    jsx: "//",
    typescript: "//",
    tsx: "//",
    rust: "//",
    swift: "//",
    kotlin: "//",
    scala: "//",
    php: "//",
    dart: "//",
    groovy: "//",
    "objective-c": "//",
    "objective-c++": "//",
    zig: "//",
    sass: "//",
    scss: "//",
    less: "//",
    python: "#",
    ruby: "#",
    perl: "#",
    bash: "#",
    shell: "#",
    "shell session": "#",
    makefile: "#",
    dockerfile: "#",
    yaml: "#",
    toml: "#",
    r: "#",
    elixir: "#",
    julia: "#",
    nim: "#",
    crystal: "#",
    powershell: "#",
    tcl: "#",
    ini: "#",
    properties: "#",
    lua: "--",
    haskell: "--",
    sql: "--",
    applescript: "--",
    ada: "--",
    vhdl: "--",
    clojure: ";",
    "common lisp": ";",
    scheme: ";",
    racket: ";",
    "emacs lisp": ";",
    "vim script": '"',
    matlab: "%",
    erlang: "%",
    latex: "%",
    tex: "%",
    fortran: "!",
    batchfile: "REM"
  };
  async function toggleLineComment(d) {
    if (!await ensureBuffer(d))
      return;
    const prefix = LINE_COMMENT[(d.lang || "").toLowerCase()];
    if (!prefix) {
      showToast("!", "No comment syntax known for " + (d.lang || "this file"));
      return;
    }
    const range = selRange(d);
    let { cur: startLine, cur: endLine } = d;
    if (range) {
      startLine = range.start.line;
      endLine = range.end.col === 0 && range.end.line > range.start.line ? range.end.line - 1 : range.end.line;
    }
    const pat = new RegExp("^(\\s*)" + prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + " ?");
    let allCommented = true;
    for (let l = startLine;l <= endLine; l++) {
      const line = d.buf.lines[l - 1];
      if (line.trim() === "")
        continue;
      if (!pat.test(line)) {
        allCommented = false;
        break;
      }
    }
    beginEdit(d, "other");
    for (let l = startLine;l <= endLine; l++) {
      const line = d.buf.lines[l - 1];
      if (allCommented) {
        d.buf.lines[l - 1] = line.replace(pat, "$1");
      } else if (line.trim() !== "") {
        const indent = line.match(/^\s*/)[0];
        d.buf.lines[l - 1] = indent + prefix + " " + line.slice(indent.length);
      }
    }
    afterEdit(d, true);
  }
  function undo(d) {
    if (!d.buf || !d.buf.undo.length)
      return;
    d.buf.redo.push(snapshot(d));
    const snap = d.buf.undo.pop();
    d.buf.lines = snap.lines;
    d.cur = snap.cur;
    d.col = snap.col;
    d.selAnchor = null;
    d.total = d.buf.lines.length;
    d.buf.dirty = true;
    d.buf.gen++;
    d.buf.highlighted = [];
    d.buf.lastKind = "";
    drawTabs();
    layout();
    render();
    updateDomSelection();
    updateStatus();
    scheduleHighlight(d);
  }
  function redo(d) {
    if (!d.buf || !d.buf.redo.length)
      return;
    d.buf.undo.push(snapshot(d));
    const snap = d.buf.redo.pop();
    d.buf.lines = snap.lines;
    d.cur = snap.cur;
    d.col = snap.col;
    d.selAnchor = null;
    d.total = d.buf.lines.length;
    d.buf.dirty = true;
    d.buf.gen++;
    d.buf.highlighted = [];
    d.buf.lastKind = "";
    drawTabs();
    layout();
    render();
    updateDomSelection();
    updateStatus();
    scheduleHighlight(d);
  }
  var highlightTimers = new WeakMap;
  function scheduleHighlight(d, immediate = false) {
    clearTimeout(highlightTimers.get(d));
    const fire = async () => {
      if (!d.buf)
        return;
      const content = bufferText(d);
      if (content.length > MAX_LIVE_HIGHLIGHT_BYTES)
        return;
      const gen = d.buf.gen;
      let j;
      try {
        j = await apiPostJson("/api/highlight", { path: d.path, content });
      } catch {
        return;
      }
      if (!d.buf || d.buf.gen !== gen)
        return;
      d.buf.highlighted = j.lines;
      d.maxCols = Math.max(d.maxCols || 0, j.maxCols || 0);
      render();
    };
    if (immediate)
      fire();
    else
      highlightTimers.set(d, setTimeout(fire, 300));
  }
  var editBanner = $("#edit-banner");
  function hideConflictBanner() {
    if (editBanner)
      editBanner.hidden = true;
  }
  function showConflict(d, body) {
    if (!editBanner)
      return;
    editBanner.hidden = false;
    editBanner.replaceChildren();
    const msg = document.createElement("span");
    msg.className = "edit-banner-msg";
    msg.textContent = d.path + " changed on disk since you started editing.";
    const overwrite = document.createElement("button");
    overwrite.className = "edit-banner-btn";
    overwrite.textContent = "Overwrite anyway";
    overwrite.addEventListener("click", () => {
      d.buf.baseMtime = body.mtime;
      d.buf.baseSize = body.size;
      hideConflictBanner();
      saveBuffer(d);
    });
    const discard = document.createElement("button");
    discard.className = "edit-banner-btn";
    discard.textContent = "Discard my edits";
    discard.addEventListener("click", () => {
      const trailingNL = body.content.endsWith(`
`);
      d.buf.lines = (trailingNL ? body.content.slice(0, -1) : body.content).split(`
`);
      d.buf.trailingNL = trailingNL;
      d.buf.highlighted = [];
      d.buf.baseMtime = body.mtime;
      d.buf.baseSize = body.size;
      d.buf.dirty = false;
      d.buf.undo = [];
      d.buf.redo = [];
      d.total = d.buf.lines.length;
      d.cur = Math.min(d.cur, d.total);
      d.selAnchor = null;
      hideConflictBanner();
      drawTabs();
      layout();
      render();
      updateStatus();
      scheduleHighlight(d, true);
    });
    editBanner.append(msg, overwrite, discard);
  }
  async function saveBuffer(d) {
    if (!d.buf)
      return;
    const content = bufferText(d);
    try {
      const j = await apiPostJson("/api/file/save", {
        path: d.path,
        content,
        mtime: d.buf.baseMtime,
        size: d.buf.baseSize
      });
      d.buf.baseMtime = j.mtime;
      d.buf.baseSize = j.size;
      d.mtime = j.mtime;
      d.size = j.size;
      d.buf.dirty = false;
      hideConflictBanner();
      showToast("✓", "Saved");
      drawTabs();
    } catch (e) {
      if (e.body && typeof e.body.content === "string")
        showConflict(d, e.body);
      else
        showToast("!", "Save failed: " + e.message);
    }
  }
  function initEdit() {
    vp.addEventListener("paste", (e) => {
      const d = doc_();
      if (!d || !editAvailable(d))
        return;
      const text = e.clipboardData?.getData("text/plain");
      if (!text)
        return;
      e.preventDefault();
      insertText(d, text);
    });
    vp.addEventListener("cut", async (e) => {
      const d = doc_();
      if (!d || !editAvailable(d))
        return;
      const range = selRange(d);
      if (!range)
        return;
      if (!await ensureBuffer(d))
        return;
      beginEdit(d, "other");
      deleteSelectionRange(d, range);
      afterEdit(d, true);
    });
  }

  // web/src/shortcuts.js
  var SHORTCUTS = [
    [["Mod+K"], "Quick search / palette"],
    [["Mod+P"], "Go to file"],
    [["Mod+Shift+P"], "Command palette"],
    [["Alt+N"], "New file beside the open file"],
    [["Mod+Shift+F"], "Search in files"],
    [["Mod+Shift+R"], "Refresh workspace"],
    [["Mod+F"], "Find in file"],
    [["Mod+G"], "Go to line"],
    [["Mod+D"], "Toggle diff view (git)"],
    [["Alt+Z"], "Toggle word wrap"],
    [["Click, then type"], "Edit the file directly"],
    [["Mod+S"], "Save"],
    [["Mod+Z", "Mod+Shift+Z"], "Undo / redo edit"],
    [["Mod+Backspace", "Mod+Delete"], "Delete word before / after caret"],
    [["Mod+/"], "Toggle line comment"],
    [["Enter", "Shift+Enter"], "Next / previous match"],
    [["Alt+Left", "Alt+Right"], "Navigate back / forward"],
    [["Mod+B"], "Toggle sidebar"],
    [["Alt+W"], "Close tab"],
    [["Alt+Shift+T"], "Reopen closed tab"],
    [["Ctrl+Tab"], "Next tab"],
    [["Alt+1…9"], "Select tab"],
    [["Double click"], "Highlight all occurrences"],
    [["Mod+A"], "Select whole file"],
    [["Alt+C", "Alt+A"], "Copy selection ref / with context"],
    [["Right click"], "Selection actions at the pointer"],
    [["Mod+Home|Mod+Up", "Mod+End|Mod+Down"], "Top / bottom of file"],
    [["Home|Mod+Left", "End|Mod+Right"], "Start / end of line"],
    [["Left", "Right"], "Move caret along the line"],
    [["Esc"], "Dismiss"]
  ];
  function showHelp() {
    const h = $("#helpsheet");
    const ver = S.meta?.version ? ` <span class="help-version">v${esc(S.meta.version)}</span>` : "";
    h.innerHTML = '<div class="help-card"><div class="help-header"><h2>Keyboard Shortcuts</h2>' + ver + '</div><dl class="help-grid">' + SHORTCUTS.map(([combos, v]) => "<dt>" + combos.map(keyCaps).filter(Boolean).join('<span class="key-or">/</span>') + "</dt>" + "<dd>" + esc(v) + "</dd>").join("") + "</dl></div>";
    h.hidden = false;
  }
  var inField = (el) => el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA");
  function initShortcuts() {
    $("#btn-theme")?.addEventListener("click", cycleTheme);
    $("#btn-help")?.addEventListener("click", showHelp);
    $("#st-ver")?.addEventListener("click", showHelp);
    $("#helpsheet").addEventListener("click", () => {
      $("#helpsheet").hidden = true;
    });
    $("#footer-actions")?.addEventListener("click", (e) => {
      const btn = e.target.closest(".footer-btn");
      if (!btn)
        return;
      const act = btn.dataset.action;
      if (act === "quick-open")
        openPalette("file");
      else if (act === "search")
        showSearchPanel();
      else if (act === "find")
        openFind(S.lastWord);
      else if (act === "goto")
        openPalette("line");
      else if (act === "wrap")
        toggleWordWrap();
      else if (act === "help")
        showHelp();
    });
    addEventListener("keydown", (e) => {
      const mod = e[MOD];
      if (e.key === "Escape") {
        if (!overlay.hidden) {
          closePalette();
          return;
        }
        if (!$("#helpsheet").hidden) {
          $("#helpsheet").hidden = true;
          return;
        }
        if (!findbar.hidden) {
          clearFind();
          return;
        }
        const eb = $("#edit-banner");
        if (eb && !eb.hidden) {
          eb.hidden = true;
          return;
        }
        if (S.selAll) {
          clearSelectAll();
          return;
        }
        if (!document.body.classList.contains("right-hidden")) {
          hideSearchPanel();
          return;
        }
        if (S.occ) {
          S.occ = null;
          paint();
          return;
        }
        if (inField(document.activeElement))
          document.activeElement.blur();
        return;
      }
      if (e.altKey && !mod && !e.ctrlKey && !e.shiftKey && e.code === "KeyN" && !inField(document.activeElement) || (mod || e.ctrlKey) && !e.shiftKey && !e.altKey && (e.key === "n" || e.key === "N")) {
        e.preventDefault();
        newFileBesideCurrent();
        return;
      }
      if (mod && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        openPalette(e.shiftKey ? "command" : "file");
        return;
      }
      if (mod && (e.key === "j" || e.key === "J")) {
        e.preventDefault();
        toggleSearchPanel();
        return;
      }
      if (mod && e.shiftKey && (e.key === "P" || e.key === "p")) {
        e.preventDefault();
        openPalette("command");
        return;
      }
      if (mod && e.shiftKey && (e.key === "F" || e.key === "f")) {
        e.preventDefault();
        showSearchPanel();
        return;
      }
      if (mod && e.shiftKey && (e.key === "R" || e.key === "r")) {
        e.preventDefault();
        reindexWorkspace();
        return;
      }
      if (mod && !e.shiftKey && (e.key === "p" || e.key === "P")) {
        e.preventDefault();
        openPalette("file");
        return;
      }
      if (mod && (e.key === "g" || e.key === "G")) {
        e.preventDefault();
        openPalette("line");
        return;
      }
      if (mod && (e.key === "f" || e.key === "F")) {
        e.preventDefault();
        openFind(S.lastWord);
        return;
      }
      if (mod && (e.key === "b" || e.key === "B")) {
        e.preventDefault();
        document.body.classList.toggle("side-hidden");
        layout();
        render();
        return;
      }
      if (mod && !e.shiftKey && (e.key === "d" || e.key === "D")) {
        if (S.meta?.git) {
          e.preventDefault();
          toggleDiff();
        }
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && (e.key === "s" || e.key === "S")) {
        const d = doc_();
        if (d && isDirty(d)) {
          e.preventDefault();
          saveBuffer(d);
        }
        return;
      }
      if (mod && !e.altKey && (e.key === "z" || e.key === "Z")) {
        const d = doc_();
        if (d && editAvailable(d)) {
          e.preventDefault();
          if (e.shiftKey)
            redo(d);
          else
            undo(d);
        }
        return;
      }
      if (mod && (e.key === "w" || e.key === "W") || e.altKey && e.code === "KeyW") {
        e.preventDefault();
        e.stopPropagation();
        if (S.active >= 0)
          closeTab(S.active);
        return;
      }
      if (e.altKey && e.shiftKey && !mod && e.code === "KeyT") {
        e.preventDefault();
        reopenClosedTab();
        return;
      }
      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        go(-1);
        return;
      }
      if (e.altKey && e.key === "ArrowRight") {
        e.preventDefault();
        go(1);
        return;
      }
      if (e.ctrlKey && e.key === "Tab") {
        e.preventDefault();
        if (S.tabs.length > 1)
          switchTab((S.active + (e.shiftKey ? -1 : 1) + S.tabs.length) % S.tabs.length);
        return;
      }
      if (e.altKey && !mod && !e.shiftKey && /^Digit[1-9]$/.test(e.code)) {
        e.preventDefault();
        switchTab(+e.code.slice(5) - 1);
        return;
      }
      if (e.altKey && !mod && !e.shiftKey && SEL_KEYS[e.code] && runSelectionAction(SEL_KEYS[e.code])) {
        e.preventDefault();
        return;
      }
      if (e.altKey && e.code === "KeyZ") {
        e.preventDefault();
        toggleWordWrap();
        return;
      }
      if (inField(document.activeElement))
        return;
      const plainMod = mod && !e.shiftKey && !e.altKey;
      if (plainMod && (e.key === "a" || e.key === "A")) {
        e.preventDefault();
        selectAll();
        return;
      }
      if (plainMod && (e.key === "c" || e.key === "C") && copySelectAll()) {
        e.preventDefault();
        return;
      }
      if (!mod && !e.altKey) {
        const d = doc_();
        if (d && editAvailable(d)) {
          if (e.key === "Backspace") {
            e.preventDefault();
            backspace(d);
            return;
          }
          if (e.key === "Delete") {
            e.preventDefault();
            deleteForward(d);
            return;
          }
          if (e.key === "Enter") {
            e.preventDefault();
            insertNewline(d);
            return;
          }
          if (e.key === "Tab") {
            e.preventDefault();
            insertTab(d);
            return;
          }
          if (e.key.length === 1) {
            e.preventDefault();
            insertText(d, e.key);
            return;
          }
        }
      }
      if (mod && !e.altKey) {
        const d = doc_();
        if (d && editAvailable(d)) {
          if (e.key === "Backspace") {
            e.preventDefault();
            deleteWordBackward(d);
            return;
          }
          if (e.key === "Delete") {
            e.preventDefault();
            deleteWordForward(d);
            return;
          }
          if (e.key === "/") {
            e.preventDefault();
            toggleLineComment(d);
            return;
          }
        }
      }
      if (e.key === "?") {
        e.preventDefault();
        showHelp();
        return;
      }
      const d = doc_();
      if (!d || d.isImage)
        return;
      const toTop = () => {
        vp.scrollTop = 0;
        d.cur = 1;
        render();
        updateStatus();
      };
      const toBottom = () => {
        vp.scrollTop = sizer.offsetHeight;
        d.cur = d.total;
        render();
        updateStatus();
      };
      const shift = e.shiftKey;
      if (mod && e.key === "Home") {
        e.preventDefault();
        if (shift)
          caretToEdge(false, true);
        else
          toTop();
        return;
      }
      if (mod && e.key === "End") {
        e.preventDefault();
        if (shift)
          caretToEdge(true, true);
        else
          toBottom();
        return;
      }
      if (isMac && mod && e.key === "ArrowUp") {
        e.preventDefault();
        toTop();
        return;
      }
      if (isMac && mod && e.key === "ArrowDown") {
        e.preventDefault();
        toBottom();
        return;
      }
      if (isMac && mod && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        caretToEdge(e.key === "ArrowRight", shift);
        return;
      }
      if (mod && !isMac && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        moveWord(e.key === "ArrowRight" ? 1 : -1, shift);
        return;
      }
      if (isMac && e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        moveWord(e.key === "ArrowRight" ? 1 : -1, shift);
        return;
      }
      if (!mod && (e.key === "ArrowDown" || e.key === "j")) {
        e.preventDefault();
        moveCursor(1, shift);
        return;
      }
      if (!mod && (e.key === "ArrowUp" || e.key === "k")) {
        e.preventDefault();
        moveCursor(-1, shift);
        return;
      }
      if (!mod && !e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        moveCol(-1, shift);
        return;
      }
      if (!mod && !e.altKey && e.key === "ArrowRight") {
        e.preventDefault();
        moveCol(1, shift);
        return;
      }
      if (!mod && (e.key === "Home" || e.key === "End")) {
        e.preventDefault();
        caretToEdge(e.key === "End", shift);
        return;
      }
      if (e.key === "PageDown") {
        e.preventDefault();
        moveCursor(Math.floor(vp.clientHeight / LH) - 2, shift);
        return;
      }
      if (e.key === "PageUp") {
        e.preventDefault();
        moveCursor(-(Math.floor(vp.clientHeight / LH) - 2), shift);
        return;
      }
    }, { capture: true });
  }
  function newFileBesideCurrent() {
    const d = doc_();
    const i = d?.path ? d.path.lastIndexOf("/") : -1;
    const dir = i < 0 ? "" : d.path.slice(0, i);
    showPanel();
    startNewFile(dir);
  }

  // web/src/palette.js
  var overlay = $("#overlay");
  var palInput = $("#pal");
  var palList = $("#pal-list");
  var pal = null;
  var COMMANDS = [
    { name: "Go to File…", run: () => openPalette("file") },
    { name: "Go to Line…", run: () => openPalette("line") },
    { name: "Search in Files", run: () => showSearchPanel() },
    { name: "Source Control: Show", run: () => showScm() },
    { name: "Find in Current File", run: () => openFind(S.lastWord) },
    { name: "Reveal Active File in Explorer", run: () => {
      const d = doc_();
      if (d) {
        showPanel("files");
        revealFile(d.path);
      }
    } },
    { name: withKeys("Toggle Word Wrap ({Alt+Z})"), run: () => toggleWordWrap() },
    { name: withKeys("Toggle Sidebar ({Mod+B})"), run: () => document.body.classList.toggle("side-hidden") },
    { name: "Select Theme…", run: () => openPalette("theme") },
    { name: "Next Theme", run: cycleTheme },
    { name: "Re-index Workspace", run: () => $("#btn-reindex").click() },
    { name: "Close Tab", run: () => {
      if (S.active >= 0)
        closeTab(S.active);
    } },
    { name: "Close All Tabs", run: () => {
      while (S.tabs.length)
        closeTab(0);
    } },
    { name: withKeys("Reopen Closed Tab ({Alt+Shift+T})"), run: () => reopenClosedTab() },
    { name: "Keyboard Shortcuts", run: showHelp }
  ];
  var PAL_MODES = {
    file: { tag: "File", hint: "Type to fuzzy-match any file. Prefix : for a line, > for a command." },
    line: { tag: "Line", hint: "Enter a line number." },
    command: { tag: "Command", hint: "" },
    theme: { tag: "Theme", hint: "Arrows preview a theme. Enter keeps it, Esc restores the previous one." }
  };
  function openPalette(mode, seed) {
    pal = { mode, items: [], sel: 0, restoreTheme: mode === "theme" ? currentTheme() : null };
    overlay.hidden = false;
    palInput.value = seed !== undefined ? seed : { symbol: "@", line: ":", command: ">" }[mode] || "";
    $("#pal-mode").textContent = PAL_MODES[mode].tag;
    $("#pal-hint").textContent = PAL_MODES[mode].hint;
    palInput.focus();
    palInput.setSelectionRange(palInput.value.length, palInput.value.length);
    refreshPalette();
  }
  function closePalette() {
    overlay.hidden = true;
    if (pal && pal.restoreTheme)
      setTheme(pal.restoreTheme, false);
    pal = null;
  }
  var refreshPalette = debounce(async () => {
    if (!pal)
      return;
    let raw = palInput.value;
    let mode = pal.mode === "theme" ? "theme" : "file";
    if (mode === "theme") {} else if (raw.startsWith(">")) {
      mode = "command";
      raw = raw.slice(1);
    } else if (raw.startsWith(":")) {
      mode = "line";
      raw = raw.slice(1);
    }
    pal.mode = mode;
    $("#pal-mode").textContent = PAL_MODES[mode].tag;
    $("#pal-hint").textContent = PAL_MODES[mode].hint;
    const q = raw.trim();
    if (mode === "line") {
      const d = doc_();
      const n = parseInt(q, 10);
      pal.items = d && n > 0 ? [{ kind: "line", n: Math.min(n, d.total), label: "Line " + Math.min(n, d.total), sub: d.path }] : [];
    } else if (mode === "command") {
      const lq = q.toLowerCase();
      pal.items = COMMANDS.filter((c) => c.name.toLowerCase().includes(lq)).map((c) => ({ kind: "cmd", cmd: c, label: c.name, sub: "" }));
    } else if (mode === "theme") {
      const lq = q.toLowerCase();
      pal.items = listThemes().filter((t) => (t.name + " " + t.id).toLowerCase().includes(lq)).map((t) => ({ kind: "theme", id: t.id, label: t.name, sub: t.scheme, right: t.id === pal.restoreTheme ? "current" : "" }));
    } else {
      let j;
      try {
        j = await api("/api/find", { q, limit: 120 });
      } catch {
        return;
      }
      pal.items = j.results.map((r) => {
        const cut = r.path.length - r.name.length;
        return {
          kind: "file",
          path: r.path,
          label: fuzzyHTML(r.path.slice(cut), (r.pos || []).filter((p) => p >= cut).map((p) => p - cut)),
          sub: fuzzyHTML(r.path.slice(0, Math.max(0, cut - 1)), (r.pos || []).filter((p) => p < cut)),
          raw: true
        };
      });
    }
    pal.sel = mode === "theme" ? Math.max(0, pal.items.findIndex((it) => it.id === currentTheme())) : 0;
    drawPalette();
  }, 40);
  function fuzzyHTML(text, pos) {
    if (!pos || !pos.length)
      return esc(text);
    const set = new Set(pos);
    let out = "", open = false;
    for (let i = 0;i < text.length; i++) {
      const hit = set.has(i);
      if (hit && !open) {
        out += "<b>";
        open = true;
      }
      if (!hit && open) {
        out += "</b>";
        open = false;
      }
      out += esc(text[i]);
    }
    return out + (open ? "</b>" : "");
  }
  function drawPalette() {
    if (!pal)
      return;
    if (!pal.items.length) {
      palList.innerHTML = '<div class="pi"><span class="pp">No matches</span></div>';
      return;
    }
    palList.innerHTML = pal.items.map((it, i) => '<div class="pi' + (i === pal.sel ? " sel" : "") + '" data-i="' + i + '">' + '<span class="pn">' + (it.raw ? it.label : esc(it.label)) + "</span>" + '<span class="pp">' + (it.raw ? it.sub : esc(it.sub || "")) + "</span>" + (it.right ? '<span class="pr">' + esc(it.right) + "</span>" : "") + "</div>").join("");
    const s = palList.children[pal.sel];
    if (s)
      s.scrollIntoView({ block: "nearest" });
    if (pal.mode === "theme")
      setTheme(pal.items[pal.sel].id, false);
  }
  function movePalette(delta) {
    if (!pal || !pal.items.length)
      return;
    pal.sel = (pal.sel + delta + pal.items.length) % pal.items.length;
    drawPalette();
  }
  function acceptPalette() {
    if (!pal || !pal.items.length)
      return;
    const it = pal.items[pal.sel];
    if (it.kind === "theme")
      pal.restoreTheme = null;
    closePalette();
    if (it.kind === "file")
      openFile(it.path);
    else if (it.kind === "line") {
      const d = doc_();
      if (!d)
        return;
      d.cur = it.n;
      centerLine(it.n);
      render();
      updateStatus();
      pushHistory(d.path, it.n);
    } else if (it.kind === "cmd")
      it.cmd.run();
    else if (it.kind === "theme")
      setTheme(it.id);
  }
  function initPalette() {
    palInput.addEventListener("input", refreshPalette);
    palInput.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.ctrlKey && e.key === "n") {
        e.preventDefault();
        movePalette(1);
      } else if (e.key === "ArrowUp" || e.ctrlKey && e.key === "p") {
        e.preventDefault();
        movePalette(-1);
      } else if (e.key === "Enter") {
        e.preventDefault();
        acceptPalette();
      } else if (e.key === "Escape") {
        e.preventDefault();
        closePalette();
      } else if (e.key === "Tab") {
        e.preventDefault();
        movePalette(e.shiftKey ? -1 : 1);
      }
    });
    palList.addEventListener("click", (e) => {
      const p = e.target.closest(".pi");
      if (p && p.dataset.i !== undefined) {
        pal.sel = +p.dataset.i;
        acceptPalette();
      }
    });
    overlay.addEventListener("mousedown", (e) => {
      if (e.target === overlay)
        closePalette();
    });
  }

  // web/src/main.js
  initRenderer();
  initTabs();
  initCursor();
  initSelectionBar();
  initTree();
  initSearch();
  initScm();
  initPanels();
  initFind();
  initPalette();
  initShortcuts();
  initDiff();
  initStatusFit();
  initEdit();
  (async function boot() {
    try {
      initTheme();
      const wrapPref = localStorage.getItem("px1.wrap");
      S.wrap = wrapPref !== null ? wrapPref === "true" : true;
      document.body.classList.toggle("word-wrap", S.wrap);
      S.lineNumbers = true;
      document.body.classList.remove("hide-lines");
      updateEditorOptionControls();
    } catch {}
    applyKeyLabels();
    measure();
    S.meta = await api("/api/meta");
    if (S.meta.git) {
      const b = $("#btn-changed");
      if (b)
        b.hidden = false;
      loadScmStatus();
    }
    document.title = S.meta.name + " - px1";
    $("#root-name").textContent = S.meta.name;
    $("#root-name").title = S.meta.root;
    if (S.meta.version) {
      const emptyVerEl = $("#empty-ver");
      if (emptyVerEl)
        emptyVerEl.textContent = "v" + S.meta.version;
    }
    try {
      const savedDirs = JSON.parse(sessionStorage.getItem("px1.openDirs") || "[]");
      restoreOpenDirs(savedDirs);
    } catch {}
    await refreshTree();
    const params = new URLSearchParams(window.location.search);
    const initialPath = params.get("path");
    const initialLine = parseInt(params.get("line"), 10) || undefined;
    if (initialPath) {
      await openFile(initialPath, { line: initialLine });
      await revealFile(initialPath);
      try {
        const u = new URL(window.location.href);
        u.searchParams.delete("path");
        u.searchParams.delete("line");
        const cleanSearch = u.searchParams.toString();
        const cleanUrl = u.pathname + (cleanSearch ? "?" + cleanSearch : "") + u.hash;
        window.history.replaceState({}, "", cleanUrl);
      } catch {}
    } else {
      await restoreWorkspaceTabs();
    }
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        measure();
        layout();
        render();
      });
    }
    if (S.meta && !S.meta.ready) {
      const timer = setInterval(async () => {
        try {
          const m = await api("/api/meta");
          if (m.ready) {
            clearInterval(timer);
            S.meta = m;
            updateStatus();
          }
        } catch {
          clearInterval(timer);
        }
      }, 150);
    }
  })();
})();
