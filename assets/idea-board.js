/* 김교실 · 놀이 아이디어 포스트잇 노드 보드 — 방문자 화면 (읽기 전용)
   index.html 의 '놀이 아이디어' 탭에서 보드형 글(board 필드 보유)을 포스트잇 노드 보드로 렌더링한다.
   일반 글(알약)은 같은 자리에서 글로 보여 주고, [전체 보기]는 기존 카드 그리드로 전환한다. */
(function () {
  "use strict";

  var NS = "http://www.w3.org/2000/svg";
  var COLORS = ["yellow", "mint", "apricot", "sky", "lavender"];
  var ROTS = [-1.2, 0.8, 1.1, -0.9, -0.7, 0.9, -0.6, 0.7, -1.3, 0.6, -0.8];
  var WORLD_W = 1200, WORLD_H = 580;
  var HUB = { x: 474, y: 158, w: 252, h: 116 };

  var ctx = null;
  var zone = null, dom = {};
  var ideaPosts = [];
  var curBoard = null; /* { post, b, nodeMap, el } */
  var state = {
    selId: null,
    allView: false,
    mobileView: "board",
    zoom: 1, tx: 0, ty: 0, viewInit: false,
    detOpen: false, detailNode: null
  };

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function E(s) { return ctx.esc(s == null ? "" : s); }
  function pidOf(p) { return ctx.postId(p); }
  function findPostById(id) { return id ? ctx.getPostById(id) : null; }

  function isBoardPost(p) {
    return !!(p && p.board && typeof p.board === "object" && Array.isArray(p.board.nodes));
  }

  /* ── 알약(탭) 이름 ── */
  function boardPill(p) {
    var b = p.board || {};
    return String(b.pillLabel || b.centerTitle || p.title || "놀이 보드").trim();
  }
  function boardEmoji(p) {
    var b = p.board || {};
    return String(b.themeEmoji || "🗺️").trim();
  }
  function articleEmoji(p) {
    var t = String(p && p.title || "");
    if (/졸업|수료/.test(t)) return "🎓";
    if (/크리스마스|산타/.test(t)) return "🎄";
    if (/연간|한 해/.test(t)) return "🌱";
    if (/겨울/.test(t)) return "❄";
    if (/봄/.test(t)) return "🌷";
    if (/여름/.test(t)) return "🌞";
    if (/가을/.test(t)) return "🍂";
    return "📝";
  }
  function articlePillLabel(p) {
    var t = String(p && p.title || "");
    t = t.split(/\s+[—–]\s+/)[0].trim();
    t = t.replace(/^유치원\s+/, "");
    t = t.replace(/교실\s+환경구성\s+아이디어/, "환경구성");
    t = t.replace(/환경구성\s+아이디어/, "환경구성");
    t = t.replace(/\s*놀이\s+아이디어/, "");
    t = t.replace(/\s+\d+가지$/, "");
    t = t.replace(/\s+추천$/, "");
    t = t.replace(/[·\s]+$/, "");
    if (t.length > 15) {
      var cut = t.split("·")[0];
      t = cut.length >= 4 ? cut : t.slice(0, 14) + "…";
    }
    return t || "놀이 아이디어";
  }

  /* ── board 정규화 ── */
  function normalizeBoard(raw) {
    var b = raw && typeof raw === "object" ? raw : {};
    var nodes = (Array.isArray(b.nodes) ? b.nodes : []).map(function (n, i) {
      var x = Number(n && n.x), y = Number(n && n.y);
      return {
        id: String(n && n.id || ("n" + (i + 1))),
        title: String(n && n.title || "포스트잇"),
        body: String(n && (n.body != null ? n.body : n.desc) || ""),
        color: COLORS.indexOf(n && n.color) !== -1 ? n.color : "yellow",
        tag: String(n && n.tag || ""),
        x: isFinite(x) ? x : 30 + (i % 3) * 260,
        y: isFinite(y) ? y : 30 + Math.floor(i / 3) * 150,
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
    var emoji = String(b.themeEmoji || "❄").trim();
    var sub = String(b.centerSub || "").trim() || ("포스트잇 " + nodes.length + "개");
    var chip = String(b.chipLabel || "").trim() || (emoji + " " + (b.centerTitle || "놀이") + " 주제");
    return {
      centerTitle: String(b.centerTitle || "").trim() || "놀이 아이디어",
      centerSub: sub,
      themeEmoji: emoji,
      chipLabel: chip,
      pillLabel: String(b.pillLabel || "").trim(),
      nodes: nodes,
      edges: edges
    };
  }

  /* ── 공통 셸 ── */
  function buildShell() {
    zone.innerHTML = '<div class="ib-pills" role="tablist" aria-label="놀이 아이디어 보드와 글"></div><div class="ib-content"></div>';
    dom.pills = zone.querySelector(".ib-pills");
    dom.content = zone.querySelector(".ib-content");
    dom.pills.addEventListener("click", onPillClick);
    dom.content.addEventListener("click", onContentClick);
  }

  function renderPills() {
    var boards = ideaPosts.filter(isBoardPost);
    /* 보드 포스트잇에 이미 흡수된 글(linkedPostId)은 상단 알약에서만 뺀다.
       전체 보기 카드 그리드·검색·SEO·상세 모달의 연결 글 이동에는 그대로 노출된다. */
    var absorbed = {};
    boards.forEach(function (bp) {
      normalizeBoard(bp.board).nodes.forEach(function (n) {
        if (n.linkedPostId) absorbed[n.linkedPostId] = true;
      });
    });
    var arts = ideaPosts.filter(function (p) { return !isBoardPost(p) && !absorbed[pidOf(p)]; });
    var ordered = boards.concat(arts);
    var html = ordered.map(function (p) {
      var id = pidOf(p), on = !state.allView && state.selId === id;
      var isB = isBoardPost(p);
      return '<button type="button" class="ib-pill" role="tab" data-ib="' + E(id) + '" aria-selected="' + (on ? "true" : "false") + '">' +
        '<span class="ib-pill-em" aria-hidden="true">' + E(isB ? boardEmoji(p) : articleEmoji(p)) + "</span>" +
        '<span class="ib-pill-txt">' + E(isB ? boardPill(p) : articlePillLabel(p)) + "</span></button>";
    }).join("");
    html += '<button type="button" class="ib-pill ib-pill-all" role="tab" data-ib="__all__" aria-selected="' + (state.allView ? "true" : "false") + '">' +
      '<span class="ib-pill-em" aria-hidden="true">▦</span><span class="ib-pill-txt">전체 보기</span></button>';
    dom.pills.innerHTML = html;
  }

  function onPillClick(e) {
    var btn = e.target.closest("button[data-ib]");
    if (!btn) return;
    var id = btn.getAttribute("data-ib");
    if (id === "__all__") {
      state.allView = !state.allView;
    } else {
      state.allView = false;
      state.selId = id;
      state.detOpen = false; state.detailNode = null;
    }
    apply();
  }

  function getSel() {
    for (var i = 0; i < ideaPosts.length; i++) if (pidOf(ideaPosts[i]) === state.selId) return ideaPosts[i];
    return null;
  }

  function apply() {
    renderPills();
    if (state.allView) {
      dom.content.hidden = true;
      dom.content.innerHTML = "";
      curBoard = null;
    } else {
      dom.content.hidden = false;
      var sel = getSel();
      if (!sel) {
        dom.content.innerHTML = "";
        curBoard = null;
      } else if (isBoardPost(sel)) {
        renderBoard(sel);
      } else {
        curBoard = null;
        renderArticle(sel);
      }
    }
    if (ctx.onGrid) ctx.onGrid(!!state.allView);
    if (ctx.onLayout) ctx.onLayout(!state.allView);
  }

  /* ── 보드 렌더 ── */
  function renderBoard(post) {
    var b = normalizeBoard(post.board);
    var nodeMap = {};
    b.nodes.forEach(function (n, i) { n._i = i; nodeMap[n.id] = n; });
    var hubChip = b.chipLabel;

    var notesHtml = b.nodes.map(function (n) {
      var linked = n.linkedPostId ? findPostById(n.linkedPostId) : null;
      return '<button type="button" class="ib-note ibc-' + n.color + '" data-node="' + E(n.id) + '"' +
        ' style="left:' + n.x + "px;top:" + n.y + "px;--rot:" + n.rot + 'deg" aria-label="' + E(n.title) + ' 포스트잇 자세히 보기">' +
        '<span class="ib-note-body">' +
          (n.pin === "pin" ? '<span class="ib-pin"></span>' : '<span class="ib-tape"></span>') +
          '<span class="ib-tag">' + E(n.tag || "포스트잇") + "</span>" +
          (linked ? '<span class="ib-badge">📎 자료 연결</span>' : "") +
          '<span class="ib-ntitle">' + E(n.title) + "</span>" +
          '<span class="ib-ndesc">' + E(n.body) + "</span>" +
        "</span></button>";
    }).join("");

    var mNotes = b.nodes.map(function (n, i) {
      var linked = n.linkedPostId ? findPostById(n.linkedPostId) : null;
      var wide = (b.nodes.length % 2 === 1 && i === b.nodes.length - 1) ? " ibm-wide" : "";
      return '<button type="button" class="ibm-note ibc-' + n.color + wide + '" data-node="' + E(n.id) + '" aria-label="' + E(n.title) + ' 포스트잇 자세히 보기">' +
        (n.pin === "pin" ? '<span class="ib-pin"></span>' : '<span class="ib-tape"></span>') +
        '<span class="ibm-top"><span class="ib-tag">' + E(n.tag || "포스트잇") + "</span>" +
        (linked ? '<span class="ib-badge">📎 자료 연결</span>' : "") + "</span>" +
        '<span class="ib-ntitle">' + E(n.title) + "</span>" +
        '<span class="ib-ndesc">' + E(n.body) + "</span></button>";
    }).join("");

    var lNotes = b.nodes.map(function (n) {
      var linked = n.linkedPostId ? findPostById(n.linkedPostId) : null;
      return '<button type="button" class="ibm-item ibc-' + n.color + '" data-node="' + E(n.id) + '">' +
        '<span class="ibm-item-bar"></span>' +
        '<span class="ibm-item-main">' +
          '<span class="ibm-item-top"><span class="ibm-item-tag">' + E(n.tag || "포스트잇") + "</span>" +
          (linked ? '<span class="ibm-item-badge">📎 자료 연결</span>' : "") + "</span>" +
          '<span class="ibm-item-title">' + E(n.title) + "</span>" +
          '<span class="ibm-item-desc">' + E(n.body) + "</span>" +
        "</span>" +
        '<span class="ibm-item-arrow" aria-hidden="true">›</span></button>';
    }).join("");

    var svgB = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="2"></rect><rect x="13.5" y="3.5" width="7" height="7" rx="2"></rect><rect x="3.5" y="13.5" width="7" height="7" rx="2"></rect><rect x="13.5" y="13.5" width="7" height="7" rx="2"></rect></svg>';
    var svgL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h12M8 12h12M8 18h12"></path><circle cx="4" cy="6" r="1.2" fill="currentColor" stroke="none"></circle><circle cx="4" cy="12" r="1.2" fill="currentColor" stroke="none"></circle><circle cx="4" cy="18" r="1.2" fill="currentColor" stroke="none"></circle></svg>';

    dom.content.innerHTML =
      '<div class="ib-board" data-board="' + E(pidOf(post)) + '">' +
        '<div class="ib-toolbar ib-d-only">' +
          '<span class="ib-tb-title">' + E(b.themeEmoji + " " + b.centerTitle) + "</span>" +
          '<span class="ib-tb-hint">끌어서 둘러보고, 포스트잇을 누르면 자세한 내용이 열려요</span>' +
          '<div class="ib-tb-right"><div class="ib-zoom">' +
            '<button type="button" data-zoom="out" aria-label="축소" title="축소">−</button>' +
            '<button type="button" class="ib-zoom-reset" data-zoom="reset" title="처음 크기로"><span id="ibZoomLabel">100%</span></button>' +
            '<button type="button" data-zoom="in" aria-label="확대" title="확대">＋</button>' +
          "</div></div>" +
        "</div>" +
        '<div class="ib-stage ib-d-only">' +
          '<div class="ib-world">' +
            '<svg class="ib-wires" viewBox="0 0 ' + WORLD_W + " " + WORLD_H + '" aria-hidden="true"></svg>' +
            '<div class="ib-hub" style="left:' + HUB.x + "px;top:" + HUB.y + 'px"><div class="ib-hub-body">' +
              '<span class="ib-hub-chip">' + E(hubChip) + "</span>" +
              '<div class="ib-hub-title">' + E(b.centerTitle) + "</div>" +
              '<div class="ib-hub-sub">' + E(b.centerSub) + "</div>" +
            "</div></div>" +
            notesHtml +
          "</div>" +
        "</div>" +
        '<div class="ib-mobile">' +
          '<div class="ib-seg" role="group" aria-label="보기 방식">' +
            '<button type="button" class="ib-seg-btn" data-ibm="board" aria-pressed="' + (state.mobileView !== "list" ? "true" : "false") + '">' + svgB + "보드 보기</button>" +
            '<button type="button" class="ib-seg-btn" data-ibm="list" aria-pressed="' + (state.mobileView === "list" ? "true" : "false") + '">' + svgL + "목록 보기</button>" +
          "</div>" +
          '<div class="ibm-view" data-view="board"' + (state.mobileView === "list" ? " hidden" : "") + ">" +
            '<div class="ibm-canvas">' +
              '<div class="ibm-hub"><span class="ib-hub-chip">' + E(hubChip) + "</span>" +
                '<div class="ib-hub-title">' + E(b.centerTitle) + "</div>" +
                '<div class="ib-hub-sub">' + E(b.centerSub) + "</div>" +
              "</div>" +
              '<div class="ibm-tree">' + mNotes + '<svg class="ibm-wires" aria-hidden="true"></svg></div>' +
            "</div>" +
          "</div>" +
          '<div class="ibm-view" data-view="list"' + (state.mobileView !== "list" ? " hidden" : "") + ">" +
            '<div class="ibm-list">' +
              '<div class="ibm-list-head"><b>' + E(b.centerTitle) + "</b><span>포스트잇 " + b.nodes.length + "개</span></div>" +
              lNotes +
            "</div>" +
          "</div>" +
        "</div>" +
        '<div class="ib-backdrop"></div>' +
        '<div class="ib-detail" role="dialog" aria-label="포스트잇 자세히 보기" aria-hidden="true">' +
          '<div class="ib-d-top"><span class="ib-d-swatch" id="ibDSwatch"></span><span class="ib-d-tag" id="ibDTag"></span>' +
            '<button type="button" class="ib-d-close" aria-label="닫기" title="닫기">×</button></div>' +
          '<h2 class="ib-d-title" id="ibDTitle"></h2>' +
          '<div class="ib-d-meta" id="ibDMeta"></div>' +
          '<p class="ib-d-body" id="ibDBody"></p>' +
          '<div class="ib-d-sec" id="ibDLinksSec"><div class="ib-d-label">이어진 포스트잇</div><div class="ib-d-chips" id="ibDLinks"></div></div>' +
          '<div id="ibDLinkWrap"></div>' +
          '<div class="ib-d-actions"><button type="button" class="ib-btn ib-btn-ghost" data-board-post>보드 소개글 보기</button></div>' +
          '<div class="ib-d-note">포스트잇을 누르면 여기서 자세히 볼 수 있어요</div>' +
        "</div>" +
      "</div>";

    curBoard = { post: post, b: b, nodeMap: nodeMap, el: dom.content.querySelector(".ib-board") };
    dom.board = curBoard.el;
    dom.stage = dom.board.querySelector(".ib-stage");
    dom.world = dom.board.querySelector(".ib-world");
    dom.wires = dom.board.querySelector(".ib-wires");
    dom.zoomLabel = dom.board.querySelector("#ibZoomLabel");
    dom.detail = dom.board.querySelector(".ib-detail");
    dom.backdrop = dom.board.querySelector(".ib-backdrop");
    dom.tree = dom.board.querySelector(".ibm-tree");
    dom.treeSvg = dom.board.querySelector(".ibm-wires");
    dom.mhub = dom.board.querySelector(".ibm-hub");

    attachStagePan();

    requestAnimationFrame(function () {
      if (!curBoard || curBoard.post !== post) return;
      if (!state.viewInit) { fitView(); state.viewInit = true; }
      else applyView();
      drawWires();
      drawMobileTree();
      if (state.detOpen && state.detailNode && (state.detailNode === "center" || nodeMap[state.detailNode])) {
        openDetail(state.detailNode);
      }
    });
  }

  /* ── 데스크톱 연결선 ── */
  function nodeEl(id) {
    if (!curBoard) return null;
    if (id === "center") return curBoard.el.querySelector(".ib-hub");
    return curBoard.el.querySelector('.ib-note[data-node="' + id + '"]');
  }
  function box(el) { return { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }; }
  function centerOf(el) { var r = box(el); return { x: r.x + r.w / 2, y: r.y + r.h / 2 }; }
  function anchorPoint(id, side, toward) {
    var el = nodeEl(id), r = box(el);
    var cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    var isHub = el.classList.contains("ib-hub");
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
  function autoSides(aEl, bEl) {
    var ca = centerOf(aEl), cb = centerOf(bEl);
    var dx = cb.x - ca.x, dy = cb.y - ca.y;
    if (Math.abs(dx) >= Math.abs(dy) * 0.95) return dx > 0 ? ["right", "left"] : ["left", "right"];
    return dy > 0 ? ["bottom", "top"] : ["top", "bottom"];
  }
  function edgeGeometry(aId, bId, bow) {
    var aEl = nodeEl(aId), bEl = nodeEl(bId);
    if (!aEl || !bEl) return null;
    var s = autoSides(aEl, bEl), sa = s[0], sb = s[1];
    var ca = centerOf(aEl), cb = centerOf(bEl);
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
  function svgEl(tag, attrs) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }
  function drawWires() {
    if (!curBoard || !dom.wires) return;
    var svg = dom.wires;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    curBoard.b.edges.forEach(function (e) {
      var d = edgeGeometry(e.from, e.to, e.bow);
      if (!d) return;
      var noteNote = e.from !== "center" && e.to !== "center";
      svg.appendChild(svgEl("path", { d: d, class: "ib-wire-case" }));
      svg.appendChild(svgEl("path", { d: d, class: "ib-wire" + (noteNote ? " note-wire" : "") }));
    });
  }

  /* ── 팬 · 줌 ── */
  function applyView() {
    if (!dom.world) return;
    dom.world.style.transform = "translate(" + state.tx + "px," + state.ty + "px) scale(" + state.zoom + ")";
    if (dom.zoomLabel) dom.zoomLabel.textContent = Math.round(state.zoom * 100) + "%";
  }
  function fitView() {
    if (!dom.stage) return;
    var sw = dom.stage.clientWidth, sh = dom.stage.clientHeight;
    if (!sw) return;
    var z = Math.min(1, (sw - 12) / WORLD_W, (sh - 8) / WORLD_H);
    state.zoom = Math.max(0.6, Math.round(z * 100) / 100);
    state.tx = Math.round((sw - WORLD_W * state.zoom) / 2);
    state.ty = Math.round((sh - WORLD_H * state.zoom) / 2);
    applyView();
  }
  function clampView() {
    if (!dom.stage) return;
    var sw = dom.stage.clientWidth, sh = dom.stage.clientHeight, z = state.zoom;
    var ww = WORLD_W * z, wh = WORLD_H * z;
    var cx0 = (sw - ww) / 2, cy0 = (sh - wh) / 2;
    if (ww <= sw) state.tx = clamp(state.tx, cx0 - 36, cx0 + 36);
    else state.tx = clamp(state.tx, sw - ww - 36, 36);
    if (wh <= sh) state.ty = clamp(state.ty, cy0 - 24, cy0 + 24);
    else state.ty = clamp(state.ty, sh - wh - 36, 36);
  }
  function zoomTo(z) {
    if (!dom.stage) return;
    z = clamp(Math.round(z * 100) / 100, 0.6, 1.6);
    var sw = dom.stage.clientWidth, sh = dom.stage.clientHeight;
    var cx = sw / 2, cy = sh / 2;
    var wx = (cx - state.tx) / state.zoom, wy = (cy - state.ty) / state.zoom;
    state.zoom = z;
    state.tx = cx - wx * z; state.ty = cy - wy * z;
    clampView(); applyView();
  }
  function attachStagePan() {
    var stage = dom.stage;
    if (!stage) return;
    var pan = null;
    stage.addEventListener("pointerdown", function (e) {
      if (e.target.closest(".ib-detail")) return;
      if (e.target.closest(".ib-note")) return;
      if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
      pan = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: state.tx, oy: state.ty, moved: false };
      try { stage.setPointerCapture(e.pointerId); } catch (er) {}
      stage.classList.add("is-panning");
      e.preventDefault();
    });
    stage.addEventListener("pointermove", function (e) {
      if (!pan || pan.id !== e.pointerId) return;
      var dx = e.clientX - pan.sx, dy = e.clientY - pan.sy;
      if (Math.abs(dx) + Math.abs(dy) > 4) pan.moved = true;
      state.tx = pan.ox + dx; state.ty = pan.oy + dy;
      clampView(); applyView();
    });
    function end(e) {
      if (!pan) return;
      if (pan.id !== e.pointerId) return;
      pan = null;
      stage.classList.remove("is-panning");
    }
    stage.addEventListener("pointerup", end);
    stage.addEventListener("pointercancel", end);
  }

  /* ── 모바일 세로 줄기형 트리 연결선 ── */
  function drawMobileTree() {
    if (!dom.tree || !dom.treeSvg || !dom.mhub) return;
    var tree = dom.tree, svg = dom.treeSvg;
    var tr = tree.getBoundingClientRect();
    if (!tr.width) return;
    svg.setAttribute("viewBox", "0 0 " + tr.width + " " + tr.height);
    svg.setAttribute("width", tr.width);
    svg.setAttribute("height", tr.height);
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    var hr = dom.mhub.getBoundingClientRect();
    var cx = tr.width / 2;
    var hubBottom = hr.bottom - tr.top;
    var notes = Array.prototype.slice.call(tree.querySelectorAll(".ibm-note"));
    var items = [];
    notes.forEach(function (n) {
      var r = n.getBoundingClientRect();
      if (!r.width) return;
      items.push({ left: r.left - tr.left, right: r.right - tr.left, top: r.top - tr.top, bottom: r.bottom - tr.top, cy: (r.top + r.bottom) / 2 - tr.top, cx: (r.left + r.right) / 2 - tr.left });
    });
    if (!items.length) return;
    var endY = hubBottom;
    items.forEach(function (o) { endY = Math.max(endY, o.cy); });
    var add = function (d) {
      svg.appendChild(svgEl("path", { d: d, class: "ib-wire-case" }));
      svg.appendChild(svgEl("path", { d: d, class: "ib-wire" }));
    };
    add("M" + cx + " " + hubBottom + " L" + cx + " " + endY);
    items.forEach(function (o) {
      if (Math.abs(o.cx - cx) < 14) return; /* 가운데 정렬된 카드는 줄기가 바로 닿는다 */
      if (o.cx < cx) add("M" + cx + " " + (o.cy - 7) + " Q" + cx + " " + o.cy + " " + (cx - 7) + " " + o.cy + " L" + o.right + " " + o.cy);
      else add("M" + cx + " " + (o.cy - 7) + " Q" + cx + " " + o.cy + " " + (cx + 7) + " " + o.cy + " L" + o.left + " " + o.cy);
    });
  }

  function setMobileView(v) {
    state.mobileView = v === "list" ? "list" : "board";
    if (!dom.board) return;
    Array.prototype.forEach.call(dom.board.querySelectorAll(".ib-seg-btn"), function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-ibm") === state.mobileView ? "true" : "false");
    });
    Array.prototype.forEach.call(dom.board.querySelectorAll(".ibm-view"), function (v2) {
      v2.hidden = v2.getAttribute("data-view") !== state.mobileView;
    });
    if (state.mobileView === "board") requestAnimationFrame(drawMobileTree);
  }

  /* ── 상세 카드 ── */
  function neighborIds(nodeId) {
    var out = [], seen = {};
    curBoard.b.edges.forEach(function (e) {
      var other = null;
      if (e.from === nodeId) other = e.to;
      else if (e.to === nodeId) other = e.from;
      if (other && !seen[other]) { seen[other] = true; out.push(other); }
    });
    return out;
  }

  function openDetail(nodeId) {
    if (!curBoard || !dom.detail) return;
    if (nodeId !== "center" && !curBoard.nodeMap[nodeId]) return;
    state.detOpen = true; state.detailNode = nodeId;
    Array.prototype.forEach.call(dom.board.querySelectorAll(".ib-note.is-selected"), function (n) { n.classList.remove("is-selected"); });
    if (nodeId !== "center") {
      var el = nodeEl(nodeId);
      if (el) el.classList.add("is-selected");
    }
    fillDetail(nodeId);
    dom.detail.classList.add("open");
    dom.detail.setAttribute("aria-hidden", "false");
    dom.backdrop.classList.add("open");
  }
  function closeDetail() {
    if (!dom.detail) return;
    state.detOpen = false; state.detailNode = null;
    dom.detail.classList.remove("open");
    dom.detail.setAttribute("aria-hidden", "true");
    dom.backdrop.classList.remove("open");
    if (dom.board) Array.prototype.forEach.call(dom.board.querySelectorAll(".ib-note.is-selected"), function (n) { n.classList.remove("is-selected"); });
  }

  function fillDetail(nodeId) {
    var b = curBoard.b;
    var sw = dom.detail.querySelector("#ibDSwatch");
    var tagEl = dom.detail.querySelector("#ibDTag");
    var titleEl = dom.detail.querySelector("#ibDTitle");
    var metaEl = dom.detail.querySelector("#ibDMeta");
    var bodyEl = dom.detail.querySelector("#ibDBody");
    var linksEl = dom.detail.querySelector("#ibDLinks");
    var linkWrap = dom.detail.querySelector("#ibDLinkWrap");

    var nbr = neighborIds(nodeId);
    linksEl.innerHTML = nbr.map(function (id) {
      if (id === "center") return '<button type="button" class="ib-d-chip" data-chip-node="center"><span class="cd cd-hub"></span><span class="t">가운데 주제</span></button>';
      var n = curBoard.nodeMap[id];
      return '<button type="button" class="ib-d-chip ibc-' + n.color + '" data-chip-node="' + E(id) + '"><span class="cd"></span><span class="t">' + E(n.title) + "</span></button>";
    }).join("");
    dom.detail.querySelector("#ibDLinksSec").hidden = nbr.length === 0;

    if (nodeId === "center") {
      sw.className = "ib-d-swatch";
      sw.style.background = "#37322C";
      tagEl.textContent = "가운데 주제";
      titleEl.textContent = b.centerTitle;
      metaEl.innerHTML = "<span>포스트잇 " + b.nodes.length + "개</span>";
      bodyEl.textContent = b.centerSub;
      linkWrap.innerHTML = "";
      return;
    }
    var n2 = curBoard.nodeMap[nodeId];
    sw.style.background = "";
    sw.className = "ib-d-swatch ibc-" + n2.color;
    tagEl.textContent = n2.tag || "포스트잇";
    titleEl.textContent = n2.title;
    metaEl.innerHTML = "<span>" + E(b.centerTitle) + '</span><span class="sep"></span><span>포스트잇 ' + (n2._i + 1) + " / " + b.nodes.length + "</span>";
    bodyEl.textContent = n2.body;

    var lp = n2.linkedPostId ? findPostById(n2.linkedPostId) : null;
    if (lp) {
      var lpId = pidOf(lp);
      var isClass = ctx.catOf(lp) === "수업 자료";
      linkWrap.innerHTML =
        '<div class="ib-d-link">' +
          '<div class="ib-d-link-head"><span class="ib-d-link-cat">' + E(ctx.catOf(lp)) + "</span>" +
            '<a class="ib-d-link-page" href="posts/' + encodeURIComponent(lpId) + '.html" target="_blank" rel="noopener">페이지로 열기 ↗</a></div>' +
          '<div class="ib-d-link-title">' + E(lp.title || "") + "</div>" +
          '<button type="button" class="ib-btn-go" data-go-linked="' + E(lpId) + '">' + (isClass ? "📎 연결된 수업 자료 바로가기" : "📎 연결된 글 바로가기") + "</button>" +
        "</div>";
    } else {
      linkWrap.innerHTML = "";
    }
  }

  /* ── 일반 글 보기 ── */
  function renderArticle(p) {
    var id = pidOf(p);
    var body = String(p.body || p.excerpt || "").trim();
    var tags = (Array.isArray(p.tags) ? p.tags : []).map(function (t) {
      return '<span class="ib-art-tag">#' + E(t) + "</span>";
    }).join("");
    dom.content.innerHTML =
      '<article class="ib-article" data-post="' + E(id) + '">' +
        '<div class="ib-art-meta"><span class="ib-art-cat">' + E(ctx.catOf(p)) + "</span>" +
          (p.date ? '<time datetime="' + E(p.date) + '">' + E(ctx.fmtDate(p.date)) + "</time>" : "") + "</div>" +
        '<h3 class="ib-art-title">' + E(p.title || "") + "</h3>" +
        (p.excerpt ? '<p class="ib-art-excerpt">' + E(p.excerpt) + "</p>" : "") +
        (tags ? '<div class="ib-art-tags">' + tags + "</div>" : "") +
        '<div class="ib-art-body body-text">' + (body ? ctx.renderBodyHTML(body) : '<p style="color:#94A3B8">아직 본문이 없습니다.</p>') + "</div>" +
        '<div class="ib-art-actions"><button type="button" class="ib-art-open" data-open-post="' + E(id) + '">📎 첨부 자료·크게 보기</button></div>' +
      "</article>";
  }

  /* ── 클릭 처리 ── */
  function onContentClick(e) {
    var t = e.target;
    if (!t || !t.closest) return;

    var zoomBtn = t.closest("[data-zoom]");
    if (zoomBtn) {
      var z = zoomBtn.getAttribute("data-zoom");
      if (z === "in") zoomTo(state.zoom + 0.1);
      else if (z === "out") zoomTo(state.zoom - 0.1);
      else fitView();
      return;
    }
    var segBtn = t.closest("[data-ibm]");
    if (segBtn) { setMobileView(segBtn.getAttribute("data-ibm")); return; }

    if (t.closest(".ib-backdrop")) { closeDetail(); return; }

    var det = t.closest(".ib-detail");
    if (det) {
      if (t.closest(".ib-d-close")) { closeDetail(); return; }
      var chip = t.closest("[data-chip-node]");
      if (chip) { openDetail(chip.getAttribute("data-chip-node")); return; }
      var go = t.closest("[data-go-linked]");
      if (go) {
        var lp = findPostById(go.getAttribute("data-go-linked"));
        if (lp) ctx.openPost(lp);
        return;
      }
      if (t.closest("[data-board-post]")) {
        if (curBoard) ctx.openPost(curBoard.post);
        return;
      }
      return;
    }

    var openBtn = t.closest("[data-open-post]");
    if (openBtn) {
      var pp = findPostById(openBtn.getAttribute("data-open-post"));
      if (pp) ctx.openPost(pp);
      return;
    }
    var note = t.closest(".ib-note, .ibm-note, .ibm-item");
    if (note) {
      openDetail(note.getAttribute("data-node"));
      return;
    }
  }

  function onKey(e) {
    if (e.key === "Escape" && state.detOpen) closeDetail();
  }

  var resizeTimer = null;
  function onResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      if (!curBoard) return;
      var wasFit = dom.stage && Math.abs(state.tx - Math.round((dom.stage.clientWidth - WORLD_W * state.zoom) / 2)) < 2;
      if (wasFit) fitView(); else { clampView(); applyView(); }
      drawWires();
      drawMobileTree();
    }, 120);
  }

  /* ── 공개 API ── */
  function configure(c) {
    ctx = c || {};
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { if (curBoard) { drawWires(); drawMobileTree(); } }).catch(function () {});
    }
  }

  /* index.html의 renderResult()에서 놀이 아이디어 탭일 때 호출 */
  function render(zoneEl, list) {
    if (!ctx) return false;
    zone = zoneEl;
    ideaPosts = Array.isArray(list) ? list : [];
    if (!dom.pills || !zone.contains(dom.pills)) { dom = {}; buildShell(); }
    var ids = {};
    ideaPosts.forEach(function (p) { ids[pidOf(p)] = true; });
    if (!state.selId || !ids[state.selId]) {
      var firstBoard = null;
      for (var i = 0; i < ideaPosts.length; i++) if (isBoardPost(ideaPosts[i])) { firstBoard = ideaPosts[i]; break; }
      var first = firstBoard || ideaPosts[0] || null;
      state.selId = first ? pidOf(first) : null;
      state.detOpen = false; state.detailNode = null;
    }
    if (state.detOpen) { state.detOpen = false; state.detailNode = null; }
    state.viewInit = false;
    apply();
    return state.allView;
  }

  function deactivate() {
    if (dom.content) dom.content.innerHTML = "";
    curBoard = null;
    if (ctx && ctx.onLayout) ctx.onLayout(false);
  }

  /* 글 모달의 ‘포스트잇 보드로 보기’ 버튼에서 호출 */
  function openBoard(id) {
    if (!dom.pills) return false;
    var exists = ideaPosts.some(function (p) { return pidOf(p) === id; });
    if (!exists) return false;
    state.allView = false;
    state.selId = id;
    state.detOpen = false; state.detailNode = null;
    state.viewInit = false;
    apply();
    return true;
  }

  window.KimIdeaBoard = {
    configure: configure,
    render: render,
    deactivate: deactivate,
    openBoard: openBoard,
    closeDetail: closeDetail
  };
})();
