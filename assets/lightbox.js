/* 김교실 공용 이미지 확대 뷰어 (라이트박스)
   - 본문 이미지(figure.body-img) · 자료 미리보기(.pgrid) · 표지(img.cover) 를 탭하면
     새 탭/원본 URL 이동 없이 같은 화면 위 어두운 오버레이로 크게 보여 준다.
   - 상단 고정 '← 뒤로가기' · '✕ 닫기' 버튼, 배경 탭, ESC, 브라우저/아이폰 스와이프 뒤로가기(popstate) 모두 지원.
   - 라이트박스를 열 때 history.pushState를 한 번 쌓고, 닫을 때 history.back()으로 되돌려
     뒤로가기 한 번에 라이트박스만 닫히고 원래 글 화면이 그대로 남게 한다. */
(function () {
  "use strict";
  if (window.__kcLightboxReady) return;
  window.__kcLightboxReady = true;

  var box, img, stage, backBtn, closeBtn;
  var isOpen = false;
  var pushed = false;
  var lastFocus = null;

  function build() {
    if (box) return;
    box = document.createElement("div");
    box.id = "kcLightbox";
    box.hidden = true;
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-label", "이미지 크게 보기");
    box.innerHTML =
      '<div class="kc-lb-bar">' +
        '<button type="button" class="kc-lb-back" aria-label="뒤로가기">← 뒤로가기</button>' +
        '<button type="button" class="kc-lb-close" aria-label="닫기">✕ 닫기</button>' +
      "</div>" +
      '<div class="kc-lb-stage"><img alt="" draggable="false"></div>';
    document.body.appendChild(box);
    img = box.querySelector("img");
    stage = box.querySelector(".kc-lb-stage");
    backBtn = box.querySelector(".kc-lb-back");
    closeBtn = box.querySelector(".kc-lb-close");

    backBtn.addEventListener("click", function () { close(false); });
    closeBtn.addEventListener("click", function () { close(false); });
    box.addEventListener("click", function (e) {
      /* 어두운 배경(여백)을 탭하면 닫기 — 이미지 자체를 탭하면 유지 */
      if (e.target === box || e.target === stage) close(false);
    });
  }

  function open(src, alt) {
    if (!src) return;
    build();
    lastFocus = document.activeElement;
    img.src = src;
    img.alt = alt || "";
    box.hidden = false;
    isOpen = true;
    document.documentElement.classList.add("kc-lb-open");
    try {
      history.pushState({ kcLightbox: true }, "", location.href);
      pushed = true;
    } catch (e) {
      pushed = false;
    }
    try { closeBtn.focus({ preventScroll: true }); } catch (e) { closeBtn.focus(); }
  }

  function close(viaPop) {
    if (!isOpen) return;
    isOpen = false;
    box.hidden = true;
    img.removeAttribute("src");
    document.documentElement.classList.remove("kc-lb-open");
    var wasPushed = pushed;
    pushed = false;
    if (lastFocus && lastFocus.focus) {
      try { lastFocus.focus({ preventScroll: true }); } catch (e) {}
    }
    /* 버튼·배경·ESC로 닫을 때는 우리가 쌓은 히스토리 항목을 되돌려 꼬이지 않게 한다 */
    if (!viaPop && wasPushed) {
      try { history.back(); } catch (e) {}
    }
  }

  /* 아이폰 스와이프 뒤로가기 / 브라우저 뒤로가기 → 라이트박스만 닫기 */
  window.addEventListener("popstate", function () {
    if (isOpen) close(true);
  });

  /* ESC: 홈 모달의 ESC 닫기보다 먼저 가로채 라이트박스만 닫는다 */
  window.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && isOpen) {
      e.preventDefault();
      e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      close(false);
    }
  }, true);

  var IMG_EXT_RE = /\.(png|jpe?g|webp|gif|svg|avif)(\?|#|$)/i;
  var IMG_SCOPE = "figure.body-img, .previews, .pgrid, #mPreviews, #mBody, .sheet-cover, .content";

  function hitFrom(target) {
    if (!target || !target.closest) return null;
    if (target.closest("#kcLightbox")) return null;
    var imgEl = target.closest("img");
    var link = target.closest("a");
    if (link && link.href && IMG_EXT_RE.test(link.href)) {
      var inScope = link.closest(IMG_SCOPE);
      if (inScope || link.classList.contains("pitem")) {
        return { src: link.href, alt: (imgEl && imgEl.alt) || link.title || "" };
      }
      return null;
    }
    if (imgEl) {
      if (imgEl.id === "mCoverImg" || imgEl.classList.contains("cover") ||
          imgEl.closest("figure.body-img, .previews .pgrid, #mPreviews, .content, .sheet-cover")) {
        return { src: imgEl.currentSrc || imgEl.src, alt: imgEl.alt || "" };
      }
    }
    return null;
  }

  document.addEventListener("click", function (e) {
    if (e.defaultPrevented) return;
    if (e.button != null && e.button !== 0) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var hit = hitFrom(e.target);
    if (!hit) return;
    e.preventDefault();
    e.stopPropagation();
    open(hit.src, hit.alt);
  }, true);
})();
