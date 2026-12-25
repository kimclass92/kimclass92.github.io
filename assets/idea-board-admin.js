/* 김교실 · 포스트잇 노드 보드 편집기 (admin.html 전용)
   관리자 글쓰기에서 분류를 ‘놀이 아이디어’로 고르면 열리는 전체 화면 편집 오버레이.
   가운데 주제·포스트잇 추가·드래그·핸들(●) 드래그/클릭클릭 연결·색 5종·태그·연결할 글 선택·복제·삭제.
   ‘보드 적용’을 누르면 만든 board 객체를 admin.html 글쓰기 폼(state.edBoard)으로 돌려준다. */
(function () {
  "use strict";

  var NS = "http://www.w3.org/2000/svg";
  var COLORS = ["yellow", "mint", "apricot", "sky", "lavender"];
  var ROTS = [-1.2, 0.8, 1.1, -0.9, -0.7, 0.9, -0.6, 0.7, -1.3, 0.6, -0.8];
  var WORLD_W = 1200, WORLD_H = 580, NOTE_W = 220, NOTE_H = 130;
  var HUB = { x: 474, y: 158, w: 252, h: 116 };

  var ctx = null;
  var D = {};
  var inited = false;
  var st = {
    open: false, b: null, sel: null, connectMode: false, pendingFrom: null,
    zoom: 1, tx: 0, ty: 0, postSearch: "", subTouched: false, onApply: null,
    color: null, drag: null, conn: null, pan: null
  };

  function $(id) { return document.getElementById(id); }
  function E(s) { return ctx.esc(s == null ? "" : s); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function svgEl(tag, attrs) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }
  function toast(msg) {
    if (!D.toast) return;
    D.toast.textContent = msg;
    D.toast.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { D.toast.classList.remove("show"); }, 1900);
  }

  /* ── 데이터 ── */
  function normalizeIn(raw) {
    var b = raw && typeof raw === "object" ? raw : {};
    var nodes = (Array.isArray(b.nodes) ? b.nodes : []).map(function (n, i) {
      var x = Number(n && n.x), y = Number(n && n.y);
      return {
        id: String(n && n.id || ("n" + (i + 1))),
        title: String(n && n.title || "새 놀이 아이디어"),
        body: String(n && (n.body != null ? n.body : n.desc) || ""),
        color: COLORS.indexOf(n && n.color) !== -1 ? n.color : "yellow",
        tag: String(n && n.tag || ""),
        x: isFinite(x) ? clamp(Math.round(x), 0, WORLD_W - NOTE_W) : 30 + (i % 3) * 260,
        y: isFinite(y) ? clamp(Math.round(y), 0, WORLD_H - NOTE_H) : 30 + Math.floor(i / 3) * 150,
        pin: (n && n.pin === "pin") ? "pin" : "tape",
        linkedPostId: String(n && n.linkedPostId || "").trim(),
        rot: (n && n.rot != null && isFinite(Number(n.rot))) ? Number(n.rot) : ROTS[i % ROTS.length]
      };
    });
    var valid = { center: true };
    nodes.forEach(function (n) { valid[n.id] = true; });
    var edges = [];
    (Array.isArray(b.edges) ? b.edges : []).forEach(function (e) {
      if (!e) return;
      var from = String(e.from || e.a || "").trim(), to = String(e.to || e.b || "").trim();
      if (!valid[from] || !valid[to] || from === to) return;
      var bow = Number(e.bow);
      edges.push({ from: from, to: to, bow: isFinite(bow) ? bow : 0 });
    });
    return {
      centerTitle: String(b.centerTitle || "").trim() || "놀이 아이디어",
      centerSub: String(b.centerSub || "").trim(),
      themeEmoji: String(b.themeEmoji || "").trim() || "❄",
      chipLabel: String(b.chipLabel || "").trim(),
      pillLabel: String(b.pillLabel || "").trim(),
      nodes: nodes, edges: edges
    };
  }
  function findNode(id) {
    if (!st.b || !id) return null;
    for (var i = 0; i < st.b.nodes.length; i++) if (st.b.nodes[i].id === id) return st.b.nodes[i];
    return null;
  }
  function findPostById(id) {
    if (!id || !ctx.getPosts) return null;
    var list = ctx.getPosts() || [];
    for (var i = 0; i < list.length; i++) if (ctx.postId(list[i]) === id) return list[i];
    return null;
  }
  function nextNodeId() {
    var used = {};
    st.b.nodes.forEach(function (n) { used[n.id] = true; });
    var max = 0;
    st.b.nodes.forEach(function (n) { var m = /^n(\d+)$/.exec(n.id); if (m) max = Math.max(max, Number(m[1])); });
    var k = max + 1;
    while (used["n" + k]) k++;
    return "n" + k;
  }
  function neighborIds(nodeId) {
    var out = [], seen = {};
    st.b.edges.forEach(function (e) {
      var other = null;
      if (e.from === nodeId) other = e.to;
      else if (e.to === nodeId) other = e.from;
      if (other && !seen[other]) { seen[other] = true; out.push(other); }
    });
    return out;
  }
  function labelOf(id) {
    if (id === "center") return "가운데 주제";
    var n = findNode(id);
    return n ? n.title : "포스트잇";
  }
  function edgeKey(a, b) { return a < b ? a + "|" + b : b + "|" + a; }

  /* ── 연결선 ── */
  function noteBox(id) {
    if (id === "center") return { x: HUB.x, y: HUB.y, w: HUB.w, h: HUB.h };
    var n = findNode(id);
    return n ? { x: n.x, y: n.y, w: NOTE_W, h: NOTE_H } : null;
  }
  function nodeCenter(id) { var r = noteBox(id); return { x: r.x + r.w / 2, y: r.y + r.h / 2 }; }
  function anchorPoint(id, side, toward) {
    var r = noteBox(id);
    var cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    var isHub = id === "center";
    var dx = toward.x - cx, dy = toward.y - cy;
    if (side === "left" || side === "right") {
      var y = cy;
      if (isHub) y = cy + clamp(dy * 0.2, -r.h * 0.3, r.h * 0.3);
      return { x: side === "left" ? r.x : r.x + r.w, y: y, nx: side === "left" ? -1 : 1, ny: 0 };
    }
    var x = cx;
    if (isHub) x = cx + clamp(dx * 0.2, -r.w * 0.28, r.w * 0.28);
    return { x: x, y: side === "top" ? r.y : r.y + r.h, nx: 0, ny: side === "top" ? -1 : 1 };
  }
  function autoSides(aId, bId) {
    var ca = nodeCenter(aId), cb = nodeCenter(bId);
    var dx = cb.x - ca.x, dy = cb.y - ca.y;
    if (Math.abs(dx) >= Math.abs(dy) * 0.95) return dx > 0 ? ["right", "left"] : ["left", "right"];
    return dy > 0 ? ["bottom", "top"] : ["top", "bottom"];
  }
  function edgePath(aId, bId, bow) {
    if (!noteBox(aId) || !noteBox(bId)) return null;
    var s = autoSides(aId, bId), sa = s[0], sb = s[1];
    var ca = nodeCenter(aId), cb = nodeCenter(bId);
    var A = anchorPoint(aId, sa, cb), B = anchorPoint(bId, sb, ca);
    var dist = Math.hypot(B.x - A.x, B.y - A.y) || 1;
    var k = Math.min(170, Math.max(6, dist * 0.42), dist * 0.46 + 2);
    var c1 = { x: A.x + A.nx * k, y: A.y + A.ny * k };
    var c2 = { x: B.x + B.nx * k, y: B.y + B.ny * k };
    if (bow) {
      if (sa === "left" || sa === "right") { c1.y += bow; c2.y += bow; }
      else { c1.x += bow; c2.x += bow; }
    }
    var f = function (n) { return Math.round(n * 10) / 10; };
    return "M" + f(A.x) + " " + f(A.y) + " C" + f(c1.x) + " " + f(c1.y) + " " + f(c2.x) + " " + f(c2.y) + " " + f(B.x) + " " + f(B.y);
  }
  function drawWires() {
    if (!st.b || !D.wires) return;
    var svg = D.wires;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    st.b.edges.forEach(function (e) {
      var d = edgePath(e.from, e.to, e.bow || 0);
      if (!d) return;
      var noteNote = e.from !== "center" && e.to !== "center";
      svg.appendChild(svgEl("path", { d: d, class: "bm-wire-case" }));
      svg.appendChild(svgEl("path", { d: d, class: "bm-wire" + (noteNote ? " note-wire" : "") }));
    });
  }

  /* ── 노드 DOM ── */
  function noteEl(id) {
    if (!D.world) return null;
    if (id === "center") return D.hub;
    return D.world.querySelector('.bm-note[data-node="' + id + '"]');
  }
  function noteHTML(n, i) {
    var linked = n.linkedPostId ? findPostById(n.linkedPostId) : null;
    var rot = (n.rot != null ? n.rot : ROTS[i % ROTS.length]);
    return '<div class="bm-note ibc-' + n.color + '" data-node="' + E(n.id) + '" style="left:' + n.x + "px;top:" + n.y + "px;--rot:" + rot + 'deg">' +
      '<div class="bm-note-body">' +
        (n.pin === "pin" ? '<span class="bm-pin"></span>' : '<span class="bm-tape"></span>') +
        '<span class="bm-tag">' + E(n.tag || "포스트잇") + "</span>" +
        (linked ? '<span class="bm-badge">📎 자료 연결</span>' : "") +
        '<div class="bm-ntitle">' + E(n.title) + "</div>" +
        '<div class="bm-ndesc">' + E(n.body) + "</div>" +
      "</div>" +
      '<span class="bm-port left" data-port="left" title="끌어서 다른 노드와 연결"></span>' +
      '<span class="bm-port right" data-port="right" title="끌어서 다른 노드와 연결"></span>' +
    "</div>";
  }
  function appendNoteEl(n) {
    var i = st.b.nodes.indexOf(n);
    D.world.insertAdjacentHTML("beforeend", noteHTML(n, i));
    return D.world.querySelector('.bm-note[data-node="' + n.id + '"]');
  }
  function refreshNoteEl(n) {
    var el = noteEl(n.id);
    if (!el) { appendNoteEl(n); return; }
    var tmp = document.createElement("div");
    tmp.innerHTML = noteHTML(n, st.b.nodes.indexOf(n));
    var fresh = tmp.firstChild;
    el.parentNode.replaceChild(fresh, el);
    updateSelectionUI();
  }
  function renderNodes() {
    Array.prototype.forEach.call(D.world.querySelectorAll(".bm-note"), function (el) { el.remove(); });
    D.world.insertAdjacentHTML("beforeend", st.b.nodes.map(function (n, i) { return noteHTML(n, i); }).join(""));
  }
  function updateHub() {
    if (!st.b || !D.hub) return;
    var b = st.b;
    var chip = String(b.chipLabel || "").trim() || (String(b.themeEmoji || "").trim() + " " + String(b.centerTitle || "").trim() + " 주제");
    D.hubChip.textContent = chip.trim();
    D.hubTitle.textContent = String(b.centerTitle || "").trim() || "놀이 아이디어";
    D.hubSub.textContent = String(b.centerSub || "").trim() || ("포스트잇 " + b.nodes.length + "개");
  }
  function updateTopSub() {
    if (!D.topSub) return;
    var t = String(st.b.themeEmoji || "").trim() + " " + String(st.b.centerTitle || "").trim();
    var p = String(st.b.pillLabel || "").trim();
    D.topSub.textContent = "놀이 아이디어" + (p ? " · 탭 이름 ‘" + p + "’" : "") + " — " + t.trim();
  }
  function updateCount() {
    if (!D.count) return;
    D.count.textContent = "포스트잇 " + st.b.nodes.length + "개 · 연결 " + st.b.edges.length + "개";
  }
  function updateSelectionUI() {
    if (!D.world) return;
    Array.prototype.forEach.call(D.world.querySelectorAll(".bm-note"), function (el) {
      var id = el.getAttribute("data-node");
      el.classList.toggle("bm-selected", id === st.sel);
      el.classList.toggle("bm-pending", !!st.pendingFrom && id === st.pendingFrom);
    });
    D.hub.classList.toggle("bm-pending", st.pendingFrom === "center");
    Array.prototype.forEach.call(D.sidePalette.querySelectorAll(".bm-sw"), function (sw) {
      sw.classList.toggle("on", !!st.sel && !!findNode(st.sel) && sw.getAttribute("data-color") === findNode(st.sel).color);
    });
    Array.prototype.forEach.call(D.palette.querySelectorAll(".bm-sw"), function (sw) {
      sw.classList.toggle("on", sw.getAttribute("data-color") === st.color);
    });
  }

  /* ── 연결할 글 목록 ── */
  function buildPostOptions(selectedId) {
    var list = (ctx.getPosts() || []).slice();
    list.sort(function (a, b) {
      var da = String(a.date || ""), db = String(b.date || "");
      return da < db ? 1 : da > db ? -1 : 0;
    });
    var q = st.postSearch.trim().toLowerCase();
    var gMain = [], gIdea = [], gOther = {};
    list.forEach(function (p) {
      var id = ctx.postId(p);
      var keep = id === selectedId;
      if (q && !keep) {
        var hay = (String(p.title || "") + " " + (Array.isArray(p.tags) ? p.tags.join(" ") : "")).toLowerCase();
        if (hay.indexOf(q) === -1) return;
      }
      var c = ctx.catOf(p) || "기타";
      if (c === "수업 자료") gMain.push([p, id]);
      else if (c === "놀이 아이디어") gIdea.push([p, id]);
      else { if (!gOther[c]) gOther[c] = []; gOther[c].push([p, id]); }
    });
    var html = '<option value="">— 연결 안 함 —</option>';
    var opt = function (p, id) {
      return '<option value="' + E(id) + '">' + E(String(p.title || "제목 없음")) + "</option>";
    };
    if (gMain.length) html += '<optgroup label="수업 자료 (' + gMain.length + ')">' + gMain.map(function (x) { return opt(x[0], x[1]); }).join("") + "</optgroup>";
    if (gIdea.length) html += '<optgroup label="놀이 아이디어 (' + gIdea.length + ')">' + gIdea.map(function (x) { return opt(x[0], x[1]); }).join("") + "</optgroup>";
    Object.keys(gOther).forEach(function (c) {
      html += '<optgroup label="' + E(c) + ' (' + gOther[c].length + ')">' + gOther[c].map(function (x) { return opt(x[0], x[1]); }).join("") + "</optgroup>";
    });
    if (!gMain.length && !gIdea.length && !Object.keys(gOther).length) {
      html += '<option value="" disabled>찾는 글이 없어요</option>';
    }
    D.postSelect.innerHTML = html;
    if (selectedId) {
      D.postSelect.value = selectedId;
      if (D.postSelect.value !== selectedId) D.postSelect.value = "";
    } else {
      D.postSelect.value = "";
    }
  }

  /* ── 오른쪽 패널 ── */
  function updateSide() {
    var n = st.sel ? findNode(st.sel) : null;
    D.emptyHint.hidden = !!n;
    D.nodeFields.hidden = !n;
    if (!n) {
      D.sideHead.textContent = "포스트잇 선택";
      D.sideMini.textContent = "";
      D.sideSwatch.className = "bm-swatch";
      D.sideSwatch.style.background = "#E9E1D4";
      return;
    }
    var idx = st.b.nodes.indexOf(n);
    D.sideHead.textContent = "선택한 포스트잇";
    D.sideMini.textContent = "포스트잇 " + (idx + 1) + " / " + st.b.nodes.length;
    D.sideSwatch.style.background = "";
    D.sideSwatch.className = "bm-swatch ibc-" + n.color;
    D.fTitle.value = n.title;
    D.fBody.value = n.body;
    D.fTag.value = n.tag || "";
    Array.prototype.forEach.call(D.pinSeg.querySelectorAll("button"), function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-pin") === n.pin ? "true" : "false");
    });
    if (D.postSelect.getAttribute("data-for") !== n.id) {
      D.postSelect.setAttribute("data-for", n.id);
      st.postSearch = "";
      D.postSearch.value = "";
      buildPostOptions(n.linkedPostId);
    } else {
      D.postSelect.value = n.linkedPostId || "";
    }
    renderLinkChips();
    D.pos.textContent = "x " + Math.round(n.x) + " · y " + Math.round(n.y);
    updateSelectionUI();
  }
  function renderLinkChips() {
    var n = st.sel ? findNode(st.sel) : null;
    if (!n) return;
    var nbr = neighborIds(n.id);
    if (!nbr.length) {
      D.links.innerHTML = '<span class="bm-chip-none">아직 이어진 포스트잇이 없어요. 옆의 ● 를 끌어 연결해 보세요.</span>';
      return;
    }
    D.links.innerHTML = nbr.map(function (id) {
      if (id === "center") return '<button type="button" class="bm-chip" data-chip="center"><span class="cd cd-hub"></span><span class="t">가운데 주제</span></button>';
      var m = findNode(id);
      if (!m) return "";
      return '<button type="button" class="bm-chip ibc-' + m.color + '" data-chip="' + E(id) + '"><span class="cd"></span><span class="t">' + E(m.title) + "</span></button>";
    }).join("");
  }

  function selectNode(id) {
    st.pendingFrom = null;
    st.sel = id;
    if (D.side) D.side.scrollTop = 0;
    updateSelectionUI();
    updateSide();
  }
  function clickTarget(id) {
    if (st.connectMode) {
      if (st.pendingFrom && st.pendingFrom !== id) {
        var from = st.pendingFrom;
        st.pendingFrom = null;
        toggleEdge(from, id);
        if (id !== "center") st.sel = id;
        updateSelectionUI(); updateSide();
        return;
      }
      if (st.pendingFrom === id) { st.pendingFrom = null; updateSelectionUI(); return; }
      if (id === "center") st.pendingFrom = "center";
      else { st.sel = id; st.pendingFrom = id; updateSelectionUI(); updateSide(); }
      return;
    }
    selectNode(id === "center" ? null : id);
  }

  /* ── 편집 동작 ── */
  function toggleEdge(a, b) {
    if (!a || !b || a === b) return;
    if (a !== "center" && !findNode(a)) return;
    if (b !== "center" && !findNode(b)) return;
    var k = edgeKey(a, b);
    var idx = -1;
    for (var i = 0; i < st.b.edges.length; i++) if (edgeKey(st.b.edges[i].from, st.b.edges[i].to) === k) { idx = i; break; }
    if (idx >= 0) {
      st.b.edges.splice(idx, 1);
      toast("‘" + labelOf(a) + "’ ↔ ‘" + labelOf(b) + "’ 연결을 풀었어요");
    } else {
      st.b.edges.push({ from: a, to: b, bow: 0 });
      toast("‘" + labelOf(a) + "’ ↔ ‘" + labelOf(b) + "’ 선으로 이었어요");
    }
    drawWires(); updateCount();
    if (st.sel) renderLinkChips();
  }
  function applyColor(id, color) {
    var n = findNode(id);
    if (!n) return;
    n.color = color;
    st.color = color;
    var el = noteEl(id);
    if (el) { COLORS.forEach(function (c) { el.classList.remove("ibc-" + c); }); el.classList.add("ibc-" + color); }
    D.sideSwatch.className = "bm-swatch ibc-" + color;
    updateSelectionUI();
  }
  function autoSub(force) {
    if (!st.b) return;
    if (!force && st.subTouched) return;
    var cur = String(st.b.centerSub || "");
    var m = cur.match(/^포스트잇\s*\d+개(\s*·\s*.+)?$/);
    if (!force && cur && !m) return;
    var suffix = (m && m[1]) ? m[1].replace(/^\s*·\s*/, "") : "만 5세 우리 반";
    st.b.centerSub = "포스트잇 " + st.b.nodes.length + "개 · " + suffix;
    D.centerSub.value = st.b.centerSub;
    updateHub();
  }
  function overlaps(a, b, m) {
    return a.x < b.x + b.w + m && a.x + a.w + m > b.x && a.y < b.y + b.h + m && a.y + a.h + m > b.y;
  }
  function pickFreeSpot() {
    var rects = [{ x: HUB.x, y: HUB.y, w: HUB.w, h: HUB.h }].concat(st.b.nodes.map(function (n) { return { x: n.x, y: n.y, w: NOTE_W, h: NOTE_H }; }));
    var cands = [[30, 6], [490, 6], [950, 6], [30, 152], [950, 152], [490, 296], [30, 298], [950, 298], [490, 444], [30, 444], [950, 444], [270, 6], [720, 6], [270, 152], [720, 152], [270, 444], [720, 444]];
    for (var i = 0; i < cands.length; i++) {
      var r = { x: cands[i][0], y: cands[i][1], w: NOTE_W, h: NOTE_H };
      var ok = true;
      for (var j = 0; j < rects.length; j++) if (overlaps(r, rects[j], 10)) { ok = false; break; }
      if (ok) return { x: r.x, y: r.y };
    }
    var k = st.b.nodes.length;
    for (var t = 0; t < 60; t++) {
      var x = 250 + ((k + t) * 46) % 700, y = 300 + ((k + t) * 32) % 240;
      var r2 = { x: x, y: y, w: NOTE_W, h: NOTE_H };
      var ok2 = true;
      for (var j2 = 0; j2 < rects.length; j2++) if (overlaps(r2, rects[j2], 10)) { ok2 = false; break; }
      if (ok2) return { x: x, y: y };
    }
    return { x: 270, y: 444 };
  }

  function addNode() {
    if (!st.b) return;
    var id = nextNodeId();
    var color = st.color || COLORS[st.b.nodes.length % COLORS.length];
    var pos = pickFreeSpot();
    var n = { id: id, title: "새 놀이 아이디어", body: "눌러서 설명을 적어 보세요", color: color, tag: "새 포스트잇", x: pos.x, y: pos.y, pin: "tape", linkedPostId: "", rot: ROTS[st.b.nodes.length % ROTS.length] };
    st.b.nodes.push(n);
    st.b.edges.push({ from: "center", to: id, bow: 0 });
    appendNoteEl(n);
    drawWires(); autoSub(); updateCount();
    selectNode(id);
    setTimeout(function () { try { D.fTitle.focus(); D.fTitle.select(); } catch (e) {} }, 40);
    toast("포스트잇을 추가했어요. 오른쪽에서 제목과 설명을 적어 보세요.");
  }
  function duplicateNode() {
    var n = findNode(st.sel);
    if (!n) return;
    var id = nextNodeId();
    var copy = {
      id: id, title: n.title, body: n.body, color: n.color, tag: n.tag,
      x: clamp(n.x + 26, 0, WORLD_W - NOTE_W), y: clamp(n.y + 26, 0, WORLD_H - NOTE_H),
      pin: n.pin, linkedPostId: n.linkedPostId || "", rot: ROTS[st.b.nodes.length % ROTS.length]
    };
    st.b.nodes.push(copy);
    st.b.edges.slice().forEach(function (e) {
      if (e.from === n.id) st.b.edges.push({ from: id, to: e.to, bow: 0 });
      else if (e.to === n.id) st.b.edges.push({ from: e.from, to: id, bow: 0 });
    });
    appendNoteEl(copy);
    drawWires(); autoSub(); updateCount();
    selectNode(id);
    toast("포스트잇을 복제했어요.");
  }
  function deleteNode() {
    var n = findNode(st.sel);
    if (!n) return;
    st.b.nodes = st.b.nodes.filter(function (x) { return x !== n; });
    st.b.edges = st.b.edges.filter(function (e) { return e.from !== n.id && e.to !== n.id; });
    var el = noteEl(n.id);
    if (el) el.remove();
    st.sel = null; st.pendingFrom = null;
    drawWires(); autoSub(); updateCount(); updateSelectionUI(); updateSide();
    toast("포스트잇을 삭제했어요.");
  }

  /* ── 보기(줌·팬) ── */
  function applyView() {
    D.world.style.transform = "translate(" + st.tx + "px," + st.ty + "px) scale(" + st.zoom + ")";
    if (D.overlayG) D.overlayG.setAttribute("transform", "translate(" + st.tx + "," + st.ty + ") scale(" + st.zoom + ")");
    D.zoomLabel.textContent = Math.round(st.zoom * 100) + "%";
  }
  function fitView() {
    var cw = D.canvas.clientWidth, ch = D.canvas.clientHeight;
    if (!cw) return;
    var z = Math.min(1, (cw - 8) / WORLD_W, (ch - 8) / WORLD_H);
    st.zoom = Math.max(0.5, Math.round(z * 100) / 100);
    st.tx = Math.round((cw - WORLD_W * st.zoom) / 2);
    st.ty = Math.round((ch - WORLD_H * st.zoom) / 2);
    applyView();
  }
  function clampView() {
    var cw = D.canvas.clientWidth, ch = D.canvas.clientHeight, z = st.zoom;
    var ww = WORLD_W * z, wh = WORLD_H * z;
    var cx0 = (cw - ww) / 2, cy0 = (ch - wh) / 2;
    if (ww <= cw) st.tx = clamp(st.tx, cx0 - 40, cx0 + 40);
    else st.tx = clamp(st.tx, cw - ww - 40, 40);
    if (wh <= ch) st.ty = clamp(st.ty, cy0 - 30, cy0 + 30);
    else st.ty = clamp(st.ty, ch - wh - 40, 40);
  }
  function zoomTo(z) {
    z = clamp(Math.round(z * 100) / 100, 0.5, 1.6);
    var cw = D.canvas.clientWidth, ch = D.canvas.clientHeight;
    var cx = cw / 2, cy = ch / 2;
    var wx = (cx - st.tx) / st.zoom, wy = (cy - st.ty) / st.zoom;
    st.zoom = z;
    st.tx = cx - wx * z; st.ty = cy - wy * z;
    clampView(); applyView();
  }
  function worldFromEvent(e) {
    var r = D.canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left - st.tx) / st.zoom, y: (e.clientY - r.top - st.ty) / st.zoom };
  }
  function clearTargets() {
    Array.prototype.forEach.call(D.world.querySelectorAll(".bm-target"), function (el) { el.classList.remove("bm-target"); });
  }

  /* ── 포인터: 드래그 이동 · 핸들 연결 · 배경 팬 ── */
  function onCanvasDown(e) {
    if (!st.open) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    var port = e.target.closest ? e.target.closest(".bm-port") : null;
    if (port) { startConn(e, port); return; }
    var hub = e.target.closest ? e.target.closest(".bm-hub") : null;
    if (hub) { e.preventDefault(); clickTarget("center"); return; }
    var nel = e.target.closest ? e.target.closest(".bm-note") : null;
    if (nel) { e.preventDefault(); startDrag(e, nel); return; }
    e.preventDefault();
    st.pan = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: st.tx, oy: st.ty };
    try { D.canvas.setPointerCapture(e.pointerId); } catch (er) {}
    D.canvas.classList.add("is-panning");
  }
  function startDrag(e, el) {
    var id = el.getAttribute("data-node");
    var n = findNode(id);
    if (!n) return;
    st.drag = { id: e.pointerId, node: n, el: el, sx: e.clientX, sy: e.clientY, ox: n.x, oy: n.y, moved: false };
    try { D.canvas.setPointerCapture(e.pointerId); } catch (er) {}
  }
  function startConn(e, port) {
    var holder = port.closest(".bm-note, .bm-hub");
    if (!holder) return;
    var fromId = holder.getAttribute("data-node");
    if (fromId !== "center" && !findNode(fromId)) return;
    var side = port.getAttribute("data-port") || "right";
    var tmpCase = svgEl("path", { class: "bm-wire-preview-case" });
    var tmp = svgEl("path", { class: "bm-wire-preview" });
    D.overlayG.appendChild(tmpCase); D.overlayG.appendChild(tmp);
    st.conn = { id: e.pointerId, fromId: fromId, side: side, tmp: tmp, tmpCase: tmpCase, target: null };
    holder.classList.add("bm-wire-source");
    try { D.canvas.setPointerCapture(e.pointerId); } catch (er) {}
    e.preventDefault(); e.stopPropagation();
  }
  function updateConn(e) {
    var c = st.conn;
    var pw = worldFromEvent(e);
    var A = anchorPoint(c.fromId, c.side, pw);
    var k = 90;
    var c1 = { x: A.x + A.nx * k, y: A.y + A.ny * k };
    var c2 = { x: pw.x - A.nx * k * 0.55, y: pw.y - A.ny * k * 0.55 };
    var f = function (n) { return Math.round(n * 10) / 10; };
    var d = "M" + f(A.x) + " " + f(A.y) + " C" + f(c1.x) + " " + f(c1.y) + " " + f(c2.x) + " " + f(c2.y) + " " + f(pw.x) + " " + f(pw.y);
    c.tmp.setAttribute("d", d); c.tmpCase.setAttribute("d", d);
    clearTargets();
    var under = document.elementFromPoint(e.clientX, e.clientY);
    var over = under && under.closest ? under.closest(".bm-note, .bm-hub") : null;
    c.target = null;
    if (over) {
      var oid = over.getAttribute("data-node");
      if (oid && oid !== c.fromId) { over.classList.add("bm-target"); c.target = oid; }
    }
  }
  function finishConn(e) {
    var c = st.conn;
    st.conn = null;
    if (c.tmp.parentNode) c.tmp.parentNode.removeChild(c.tmp);
    if (c.tmpCase.parentNode) c.tmpCase.parentNode.removeChild(c.tmpCase);
    clearTargets();
    var holder = noteEl(c.fromId);
    if (holder) holder.classList.remove("bm-wire-source");
    var under = document.elementFromPoint(e.clientX, e.clientY);
    var over = under && under.closest ? under.closest(".bm-note, .bm-hub") : null;
    var tid = over ? over.getAttribute("data-node") : (c.target || null);
    if (tid && tid !== c.fromId) toggleEdge(c.fromId, tid);
  }
  function onCanvasMove(e) {
    if (st.drag && st.drag.id === e.pointerId) {
      var d = st.drag;
      var dx = (e.clientX - d.sx) / st.zoom, dy = (e.clientY - d.sy) / st.zoom;
      if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
      if (d.moved) {
        d.el.classList.add("bm-dragging");
        d.node.x = clamp(Math.round(d.ox + dx), 0, WORLD_W - NOTE_W);
        d.node.y = clamp(Math.round(d.oy + dy), 0, WORLD_H - NOTE_H);
        d.el.style.left = d.node.x + "px";
        d.el.style.top = d.node.y + "px";
        if (st.sel === d.node.id) D.pos.textContent = "x " + d.node.x + " · y " + d.node.y;
        drawWires();
      }
      return;
    }
    if (st.conn && st.conn.id === e.pointerId) { updateConn(e); return; }
    if (st.pan && st.pan.id === e.pointerId) {
      st.tx = st.pan.ox + (e.clientX - st.pan.sx);
      st.ty = st.pan.oy + (e.clientY - st.pan.sy);
      clampView(); applyView();
    }
  }
  function onCanvasUp(e) {
    if (st.drag && st.drag.id === e.pointerId) {
      var d = st.drag;
      st.drag = null;
      d.el.classList.remove("bm-dragging");
      if (!d.moved) clickTarget(d.node.id);
      return;
    }
    if (st.conn && st.conn.id === e.pointerId) { finishConn(e); return; }
    if (st.pan && st.pan.id === e.pointerId) {
      st.pan = null;
      D.canvas.classList.remove("is-panning");
    }
  }

  /* ── 열기 / 닫기 / 적용 ── */
  function open(board, onApply) {
    if (!inited) init();
    var b = normalizeIn(board);
    st.b = b;
    st.onApply = onApply || null;
    st.open = true;
    st.sel = b.nodes[0] ? b.nodes[0].id : null;
    st.pendingFrom = null;
    st.connectMode = false;
    st.postSearch = "";
    st.color = "yellow";
    st.subTouched = !/^포스트잇\s*\d+개/.test(String(b.centerSub || "")) && !!String(b.centerSub || "").trim();
    D.centerTitle.value = b.centerTitle;
    D.centerSub.value = b.centerSub;
    D.emoji.value = b.themeEmoji;
    D.pillLabel.value = b.pillLabel || "";
    D.chipLabel.value = b.chipLabel || "";
    D.postSearch.value = "";
    D.postSelect.removeAttribute("data-for");
    D.connect.setAttribute("aria-pressed", "false");
    D.overlay.hidden = false;
    if (D.side) D.side.scrollTop = 0;
    renderNodes();
    updateHub(); updateTopSub(); updateCount();
    updateSide(); updateSelectionUI();
    requestAnimationFrame(function () {
      fitView();
      drawWires();
    });
  }
  function close() {
    if (st.conn) {
      if (st.conn.tmp.parentNode) st.conn.tmp.parentNode.removeChild(st.conn.tmp);
      if (st.conn.tmpCase.parentNode) st.conn.tmpCase.parentNode.removeChild(st.conn.tmpCase);
      st.conn = null;
    }
    st.open = false; st.drag = null; st.pan = null;
    D.overlay.hidden = true;
    if (D.overlayG) D.overlayG.innerHTML = "";
    clearTargets();
  }
  function cancel() { close(); }
  function applyAndClose() {
    if (!st.b) return;
    if (!st.b.nodes.length) { toast("포스트잇을 하나 이상 추가해 주세요."); return; }
    autoSub(false);
    var title = String(st.b.centerTitle || "").trim() || "놀이 아이디어";
    var out = {
      centerTitle: title,
      centerSub: String(st.b.centerSub || "").trim() || ("포스트잇 " + st.b.nodes.length + "개"),
      themeEmoji: String(st.b.themeEmoji || "").trim() || "❄"
    };
    if (String(st.b.chipLabel || "").trim()) out.chipLabel = String(st.b.chipLabel).trim();
    if (String(st.b.pillLabel || "").trim()) out.pillLabel = String(st.b.pillLabel).trim();
    out.nodes = st.b.nodes.map(function (n, i) {
      var o = { id: n.id, title: String(n.title || "").trim() || "새 포스트잇", body: String(n.body || "").trim(), color: n.color, tag: String(n.tag || "").trim(), x: Math.round(n.x), y: Math.round(n.y), pin: n.pin };
      if (n.linkedPostId) o.linkedPostId = n.linkedPostId;
      return o;
    });
    out.edges = st.b.edges.filter(function (e) { return e.from !== e.to; }).map(function (e) {
      var o = { from: e.from, to: e.to };
      if (e.bow) o.bow = e.bow;
      return o;
    });
    var cb = st.onApply;
    close();
    if (cb) cb(out);
  }

  /* ── 초기화(정적 요소 이벤트 연결) ── */
  function init() {
    if (inited) return;
    inited = true;
    D.overlay = $("bmOverlay");
    D.topSub = $("bmTopSub");
    D.count = $("bmCount");
    D.cancel = $("bmCancel");
    D.apply = $("bmApply");
    D.add = $("bmAdd");
    D.connect = $("bmConnect");
    D.palette = $("bmPalette");
    D.zoomOut = $("bmZoomOut");
    D.zoomIn = $("bmZoomIn");
    D.zoomLabel = $("bmZoomLabel");
    D.canvas = $("bmCanvas");
    D.world = $("bmWorld");
    D.wires = $("bmWires");
    D.hub = $("bmHub");
    D.hubChip = $("bmHubChip");
    D.hubTitle = $("bmHubTitle");
    D.hubSub = $("bmHubSub");
    D.overlaySvg = $("bmOverlaySvg");
    D.overlayG = $("bmOverlayG");
    D.side = document.querySelector(".bm-side");
    D.emptyHint = $("bmEmptyHint");
    D.nodeFields = $("bmNodeFields");
    D.sideSwatch = $("bmSideSwatch");
    D.sideHead = $("bmSideHead");
    D.sideMini = $("bmSideMini");
    D.sidePalette = $("bmSidePalette");
    D.fTitle = $("bmFTitle");
    D.fBody = $("bmFBody");
    D.fTag = $("bmFTag");
    D.pinSeg = $("bmPinSeg");
    D.postSearch = $("bmPostSearch");
    D.postSelect = $("bmPostSelect");
    D.links = $("bmLinks");
    D.dupBtn = $("bmDup");
    D.delBtn = $("bmDel");
    D.pos = $("bmPos");
    D.emoji = $("bmEmoji");
    D.centerTitle = $("bmCenterTitle");
    D.centerSub = $("bmCenterSub");
    D.pillLabel = $("bmPillLabel");
    D.chipLabel = $("bmChipLabel");
    D.toast = $("bmToast");

    D.canvas.addEventListener("pointerdown", onCanvasDown);
    D.canvas.addEventListener("pointermove", onCanvasMove);
    D.canvas.addEventListener("pointerup", onCanvasUp);
    D.canvas.addEventListener("pointercancel", onCanvasUp);

    D.add.addEventListener("click", addNode);
    D.connect.addEventListener("click", function () {
      st.connectMode = !st.connectMode;
      st.pendingFrom = null;
      D.connect.setAttribute("aria-pressed", st.connectMode ? "true" : "false");
      updateSelectionUI();
      toast(st.connectMode ? "선으로 연결 켜짐 — 이을 포스트잇 두 개를 차례로 눌러 보세요." : "선으로 연결 꺼짐 — 핸들(●)을 끌어도 연결할 수 있어요.");
    });
    D.palette.addEventListener("click", function (e) {
      var sw = e.target.closest(".bm-sw");
      if (!sw) return;
      var c = sw.getAttribute("data-color");
      st.color = c;
      if (st.sel && findNode(st.sel)) applyColor(st.sel, c); else updateSelectionUI();
    });
    D.sidePalette.addEventListener("click", function (e) {
      var sw = e.target.closest(".bm-sw");
      if (!sw || !st.sel) return;
      applyColor(st.sel, sw.getAttribute("data-color"));
    });
    D.pinSeg.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-pin]");
      if (!b || !st.sel) return;
      var n = findNode(st.sel);
      if (!n) return;
      n.pin = b.getAttribute("data-pin");
      Array.prototype.forEach.call(D.pinSeg.querySelectorAll("button"), function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
      refreshNoteEl(n);
    });
    D.fTitle.addEventListener("input", function () {
      var n = findNode(st.sel);
      if (!n) return;
      n.title = D.fTitle.value;
      var t = noteEl(n.id) && noteEl(n.id).querySelector(".bm-ntitle");
      if (t) t.textContent = n.title || " ";
      updateTopSub();
    });
    D.fTitle.addEventListener("change", function () { if (st.sel) renderLinkChips(); });
    D.fBody.addEventListener("input", function () {
      var n = findNode(st.sel);
      if (!n) return;
      n.body = D.fBody.value;
      var d = noteEl(n.id) && noteEl(n.id).querySelector(".bm-ndesc");
      if (d) d.textContent = n.body;
    });
    D.fTag.addEventListener("input", function () {
      var n = findNode(st.sel);
      if (!n) return;
      n.tag = D.fTag.value;
      var t = noteEl(n.id) && noteEl(n.id).querySelector(".bm-tag");
      if (t) t.textContent = n.tag || "포스트잇";
    });
    D.fTag.addEventListener("change", function () { if (st.sel) renderLinkChips(); });
    D.postSearch.addEventListener("input", function () {
      st.postSearch = D.postSearch.value;
      var n = findNode(st.sel);
      buildPostOptions(n ? n.linkedPostId : "");
    });
    D.postSelect.addEventListener("change", function () {
      var n = findNode(st.sel);
      if (!n) return;
      n.linkedPostId = D.postSelect.value || "";
      refreshNoteEl(n);
      toast(n.linkedPostId ? "연결할 글을 정했어요: " + ((findPostById(n.linkedPostId) || {}).title || "") : "연결된 글을 해제했어요.");
    });
    D.links.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-chip]");
      if (!b) return;
      var id = b.getAttribute("data-chip");
      if (id !== "center") selectNode(id);
    });
    D.dupBtn.addEventListener("click", duplicateNode);
    D.delBtn.addEventListener("click", deleteNode);
    D.emoji.addEventListener("input", function () { st.b.themeEmoji = D.emoji.value; updateHub(); updateTopSub(); });
    D.centerTitle.addEventListener("input", function () { st.b.centerTitle = D.centerTitle.value; updateHub(); updateTopSub(); });
    D.centerSub.addEventListener("input", function () { st.b.centerSub = D.centerSub.value; st.subTouched = true; updateHub(); });
    D.pillLabel.addEventListener("input", function () { st.b.pillLabel = D.pillLabel.value; updateTopSub(); });
    D.chipLabel.addEventListener("input", function () { st.b.chipLabel = D.chipLabel.value; updateHub(); });
    D.zoomIn.addEventListener("click", function () { zoomTo(st.zoom + 0.1); });
    D.zoomOut.addEventListener("click", function () { zoomTo(st.zoom - 0.1); });
    D.cancel.addEventListener("click", cancel);
    D.apply.addEventListener("click", applyAndClose);

    document.addEventListener("keydown", function (e) {
      if (!st.open) return;
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        cancel();
      }
    }, true);
    window.addEventListener("resize", function () {
      if (!st.open) return;
      fitView(); drawWires();
    });
  }

  function configure(c) {
    ctx = c || {};
    if (!inited) init();
  }

  window.KimBoardEditor = {
    configure: configure,
    open: open,
    close: close,
    isOpen: function () { return st.open; },
    escape: function () { if (st.open) cancel(); },
    getState: function () { return st; }
  };
})();
