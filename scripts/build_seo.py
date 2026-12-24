#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
김교실 — 개별 글 SEO 정적 페이지 생성 스크립트
표준 라이브러리만 사용합니다.

하는 일:
  1. posts.json의 모든 글에 대해 index.html과 똑같은 글 ID(제목+날짜 FNV-1a 해시, p…)를 계산
  2. posts/{id}.html 생성 (메타태그, Open Graph, Twitter Card, JSON-LD Article, 시맨틱 본문,
     미리보기 이미지, 첨부파일 다운로드 링크, "김교실 홈에서 보기" 버튼 — 자동 리다이렉트 없음)
  3. posts/ 안에 posts.json에 없는 고아 HTML 정리
  4. 루트 sitemap.xml 자동 갱신 (사이트 루트 + 모든 posts/{id}.html)
  5. robots.txt에 Sitemap 줄과 /posts/ 허용 여부 확인·보정
  6. posts/seo.css(공용 스타일)가 없으면 생성

사용법: python3 scripts/build_seo.py
"""
import json
import html
import os
import re
import sys
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://kimclass92.github.io"
SITE_NAME = "김교실"
SITE_TAGLINE = "유치원 수업 자료 · 놀이 아이디어"
BASE_KEYWORDS = ["김교실", "유치원 수업 자료", "누리과정"]
DEFAULT_OG_IMAGE = SITE + "/files/og-kimclass.png"
KAKAO_CHANNEL = "https://pf.kakao.com/_qxlsEX"
KAKAO_CHAT = "https://pf.kakao.com/_qxlsEX/chat"
KAKAO_BUBBLE_SVG = ('<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2C6.6 3.2 2.2 6.6 2.2 10.8c0 2.7 1.7 5.1 4.3 6.5-.2 1-.7 2.4-1.5 3.4-.2.3 0 .7.4.7 2-.2 3.9-1.1 5.1-1.8.5.1 1 .1 1.5.1 5.4 0 9.8-3.4 9.8-7.6S17.4 3.2 12 3.2Z" fill="#3C1E1E"/><circle cx="8" cy="10.8" r="1.15" fill="#FEE500"/><circle cx="12" cy="10.8" r="1.15" fill="#FEE500"/><circle cx="16" cy="10.8" r="1.15" fill="#FEE500"/></svg>')
KAKAO_FAB_HTML = ('<a class="kakao-fab" href="%s" target="_blank" rel="noopener noreferrer" aria-label="카카오톡 채널로 1:1 문의하기 (새 창)">'
                  '<span class="kakao-fab-ic" aria-hidden="true">%s</span><span>카톡 문의</span></a>') % (KAKAO_CHAT, KAKAO_BUBBLE_SVG)

POSTS_JSON = ROOT / "posts.json"
POSTS_DIR = ROOT / "posts"
SITEMAP = ROOT / "sitemap.xml"
ROBOTS = ROOT / "robots.txt"
# 사이트 루트·글 페이지 외에 사이트맵에 항상 넣는 고정 페이지 (경로, changefreq, priority)
FIXED_PAGES = [
    ("building.html", "weekly", "0.9"),
    ("digital-building.html", "weekly", "0.9"),
]
SEO_CSS = POSTS_DIR / "seo.css"

URL_RE = re.compile(r'https?://[^\s<>"\']+')
PID_RE = re.compile(r"^[A-Za-z0-9_.-]{3,64}$")
TAG_MARKER_RE = re.compile(r"[■◆●▶▷◦•]")
# 본문 중간 이미지: ![alt](경로 또는 주소) 한 줄 전체
IMG_LINE_RE = re.compile(r'^\s*!\[([^\]]*)\]\(\s*([^\s)]+)\s*\)\s*$')
AUDIO_RE = re.compile(r'\.(mp3|wav|m4a|ogg|aac|flac)$', re.I)
MD_LINK_RE = re.compile(r'\[([^\]\n]+)\]\((https?://[^\s)]+)\)')


# ──────────────────────────────────────────────────────────────
# 글 ID — index.html 의 postId(p) 와 완전히 동일한 로직
#   s = title + "|" + date
#   FNV-1a 32bit (UTF-16 code unit 단위, Math.imul)
#   "p" + ("0000000" + (h >>> 0).toString(36)).slice(-7)
# ──────────────────────────────────────────────────────────────
def _base36(n):
    digits = "0123456789abcdefghijklmnopqrstuvwxyz"
    if n == 0:
        return "0"
    out = []
    while n:
        n, r = divmod(n, 36)
        out.append(digits[r])
    return "".join(reversed(out))


def post_id(p):
    pid = p.get("pid")
    if isinstance(pid, str) and PID_RE.match(pid):
        return pid
    s = str(p.get("title") or "") + "|" + str(p.get("date") or "")
    h = 0x811C9DC5
    data = s.encode("utf-16-le", "surrogatepass")
    for i in range(0, len(data), 2):
        unit = data[i] | (data[i + 1] << 8)
        h ^= unit
        h = (h * 0x01000193) & 0xFFFFFFFF
    return "p" + ("0000000" + _base36(h))[-7:]


# ──────────────────────────────────────────────────────────────
# 유틸
# ──────────────────────────────────────────────────────────────
def esc(s):
    return html.escape(str(s or ""), quote=True)


def site_url(path):
    """저장소 상대 경로(또는 절대 URL)를 사이트 절대 URL로."""
    if not path:
        return ""
    path = str(path).strip()
    if path.startswith("http://") or path.startswith("https://"):
        return path
    return SITE + "/" + quote(path.lstrip("/"), safe="/-._~")


def local_exists(path):
    if not path:
        return False
    path = str(path).strip()
    if path.startswith("http://") or path.startswith("https://"):
        return True
    return (ROOT / path.lstrip("/")).exists()


def fmt_date(date_str):
    m = re.match(r"^(\d{4})-(\d{1,2})-(\d{1,2})", str(date_str or ""))
    if not m:
        return str(date_str or "")
    return "%s년 %d월 %d일" % (m.group(1), int(m.group(2)), int(m.group(3)))


def fmt_size(n):
    try:
        n = float(n)
    except (TypeError, ValueError):
        return ""
    if n <= 0:
        return ""
    units = ["B", "KB", "MB", "GB"]
    i = 0
    while n >= 1024 and i < len(units) - 1:
        n /= 1024.0
        i += 1
    if i == 0:
        return "%d%s" % (int(n), units[i])
    if n < 10:
        return "%.1f%s" % (n, units[i])
    return "%.0f%s" % (n, units[i])


def clean_plain(s):
    s = re.sub(r'!\[[^\]]*\]\([^)]*\)', ' ', str(s or ""))
    s = re.sub(r'\[([^\]\n]+)\]\([^)]*\)', r'\1', s)
    s = URL_RE.sub(" ", s)
    s = s.replace("\u00a0", " ").replace("\u3000", " ")
    s = TAG_MARKER_RE.sub(" ", s)
    s = re.sub(r"\s+", " ", s)
    return s.strip()


def clamp_summary(text, lo=140, hi=160):
    """140~160자 안에 깔끔하게 자르기 (문장 끝 우선, 다음 공백, 마지막 글자)."""
    text = re.sub(r"\s+", " ", str(text or "")).strip()
    if len(text) <= hi:
        return text
    window = text[:hi]
    idx = max(window.rfind(". "), window.rfind("? "), window.rfind("! "))
    if idx >= 0 and (idx + 1) >= lo:
        return window[: idx + 1].strip()
    sp = window.rfind(" ")
    if sp >= lo:
        prev = window[:sp]
        # 공백 기준으로 잘랐을 때 마지막 낱말이 한 글자만 남으면(예: "두…") 한 칸 더 뒤로
        last_tok = prev.rsplit(" ", 1)[-1] if " " in prev else prev
        if len(last_tok) <= 1 and " " in prev:
            sp2 = prev.rfind(" ")
            if sp2 >= lo:
                sp = sp2
        return window[:sp].rstrip(" ,·-/~") + "…"
    return text[: hi - 1].rstrip() + "…"


def make_description(p):
    ex = clean_plain(p.get("excerpt") or "")
    body = clean_plain(p.get("body") or "")
    if len(ex) >= 140:
        text = ex
    elif ex and body:
        text = ex + " " + body
    else:
        text = ex or body
    return clamp_summary(text, 140, 148)


def make_keywords(p):
    out, seen = [], set()

    def add(v):
        v = re.sub(r"\s+", " ", str(v or "").replace(",", " ")).strip()
        if not v:
            return
        k = v.lower()
        if k not in seen:
            seen.add(k)
            out.append(v)

    for t in p.get("tags") or []:
        add(t)
    add(p.get("category") or "")
    for k in BASE_KEYWORDS:
        add(k)
    return ", ".join(out)


def files_of(p):
    arr = p.get("files")
    if not isinstance(arr, list):
        arr = p.get("attachments") if isinstance(p.get("attachments"), list) else []
    out = []
    for f in arr:
        if isinstance(f, str):
            out.append({"name": f.split("/")[-1], "path": f, "size": 0})
        elif isinstance(f, dict):
            path = f.get("path") or f.get("url") or ""
            if not path:
                continue
            out.append({
                "name": f.get("name") or str(path).split("/")[-1],
                "path": path,
                "size": f.get("size") or 0,
            })
    return out


def is_audio(path):
    return bool(AUDIO_RE.search(str(path or "").split("?")[0]))


def links_of(p):
    out, seen = [], set()

    def add(label, url):
        url = str(url or "").strip()
        if not re.match(r"^https?://", url, re.I) or url in seen:
            return
        seen.add(url)
        lab = str(label or "").strip() or re.sub(r"^https?://", "", url).rstrip("/")
        out.append({"label": lab, "url": url})

    for l in p.get("links") or []:
        if isinstance(l, str):
            add("", l)
        elif isinstance(l, dict):
            add(l.get("label") or l.get("title") or l.get("text"), l.get("url") or l.get("href") or l.get("link"))
    if p.get("link"):
        add(p.get("linkLabel") or p.get("link_label"), p.get("link"))
    if p.get("url"):
        add(p.get("urlLabel") or p.get("url_label"), p.get("url"))
    return out


def pick_image(p):
    for k in ("thumbnail", "cover", "image"):
        v = p.get(k)
        if isinstance(v, str) and v.strip() and local_exists(v):
            return site_url(v.strip())
    for x in p.get("previews") or []:
        if isinstance(x, str) and x.strip() and local_exists(x):
            return site_url(x.strip())
    for f in files_of(p):
        if re.search(r"\.(png|jpe?g|webp|gif|avif)$", f["path"].split("?")[0], re.I) and local_exists(f["path"]):
            return site_url(f["path"])
    return DEFAULT_OG_IMAGE


def _trim_url(u):
    tail = ""
    while u:
        last = u[-1]
        if last in ".,;:!?":
            tail = last + tail
            u = u[:-1]
            continue
        if last == ")" and u.count("(") < u.count(")"):
            tail = last + tail
            u = u[:-1]
            continue
        if last == "]" and u.count("[") < u.count("]"):
            tail = last + tail
            u = u[:-1]
            continue
        break
    return u, tail


def inline_html(text):
    """HTML 이스케이프 + [링크](주소) · **굵게** · 본문 속 http(s) 주소를 클릭 가능한 링크로."""
    text = str(text or "")
    marks = []

    def _md_link(m):
        label, url = m.group(1), m.group(2)
        marks.append('<a href="%s" target="_blank" rel="noopener noreferrer">%s</a>' % (esc(url), esc(label)))
        return "\x00%d\x00" % (len(marks) - 1)

    s = MD_LINK_RE.sub(_md_link, text)
    out, pos = [], 0
    for m in URL_RE.finditer(s):
        start, end = m.span()
        if start < pos:
            continue
        out.append(esc(s[pos:start]))
        url, tail = _trim_url(m.group(0))
        if url:
            out.append('<a href="%s" target="_blank" rel="noopener noreferrer">%s</a>' % (esc(url), esc(url)))
        out.append(esc(tail))
        pos = end
    out.append(esc(s[pos:]))
    html_out = "".join(out)
    html_out = re.sub(r"\*\*([^*\n]+)\*\*", r"<strong>\1</strong>", html_out)
    html_out = re.sub(r"\x00(\d+)\x00", lambda m: marks[int(m.group(1))], html_out)
    return html_out


def image_figure(alt, url):
    """본문 중간 이미지 — 둥근 모서리, 클릭하면 원본 보기."""
    u = str(url or "").strip()
    if not re.match(r"^https?://", u, re.I):
        u = site_path(u)
    return ('<figure class="body-img"><a href="%s" target="_blank" rel="noopener noreferrer" title="원본 보기">'
            '<img src="%s" alt="%s" loading="lazy"></a></figure>') % (esc(u), esc(u), esc(alt))


def render_body(body):
    chunks = [c.strip() for c in re.split(r"\n{2,}", str(body or "").strip()) if c.strip()]
    parts = []
    for ch in chunks:
        if ch.startswith("■"):
            heading = re.sub(r"\s+", " ", ch.lstrip("■").strip())
            if heading:
                parts.append("<h2>%s</h2>" % inline_html(heading))
            continue
        lines = [ln.strip() for ln in ch.split("\n") if ln.strip()]
        if not lines:
            continue
        if len(lines) > 1 and re.match(r"^[①②③④⑤⑥⑦⑧⑨⑩]\s*\S", lines[0]) and len(lines[0]) <= 44:
            parts.append("<h3>%s</h3>" % inline_html(lines[0]))
            lines = lines[1:]
        buf = []

        def _flush():
            if buf:
                parts.append("<p>%s</p>" % "<br>\n".join(inline_html(ln) for ln in buf))
                buf.clear()

        for ln in lines:
            m = IMG_LINE_RE.match(ln)
            if m:
                _flush()
                parts.append(image_figure(m.group(1).strip(), m.group(2).strip()))
            else:
                buf.append(ln)
        _flush()
    return "\n".join(parts)


# ──────────────────────────────────────────────────────────────
# HTML 페이지
# ──────────────────────────────────────────────────────────────
def site_path(path):
    """사이트 안에서 쓰는 루트 기준 상대 경로 (/files/...)."""
    if not path:
        return ""
    path = str(path).strip()
    if path.startswith("http://") or path.startswith("https://"):
        return path
    return "/" + quote(path.lstrip("/"), safe="/-._~?=&")  # ?v=2 같은 쿼리(캐시 버스팅)는 그대로 둔다


def build_page(p, pid):
    title = str(p.get("title") or "제목 없음").strip()
    date = str(p.get("date") or "").strip()
    category = str(p.get("category") or "").strip()
    excerpt = str(p.get("excerpt") or "").strip()
    desc = make_description(p)
    short_desc = clean_plain(p.get("excerpt") or "") or desc
    if len(short_desc) > 160:
        short_desc = clamp_summary(short_desc, 100, 160)
    keywords = make_keywords(p)
    canonical = "%s/posts/%s.html" % (SITE, pid)
    home_url = "/?post=%s" % pid
    image = pick_image(p)
    page_title = "%s | %s — %s" % (title, SITE_NAME, SITE_TAGLINE)
    og_title = "%s | %s" % (title, SITE_NAME)

    jsonld = {
        "@context": "https://schema.org",
        "@type": "Article",
        "headline": title,
        "datePublished": date,
        "author": {"@type": "Organization", "name": SITE_NAME},
        "publisher": {"@type": "Organization", "name": SITE_NAME},
        "image": [image],
        "keywords": keywords,
    }
    jsonld_text = json.dumps(jsonld, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")

    rows = []
    rows.append('<!DOCTYPE html>')
    rows.append('<html lang="ko">')
    rows.append('<head>')
    rows.append('<meta charset="utf-8">')
    rows.append('<meta name="viewport" content="width=device-width,initial-scale=1">')
    rows.append('<title>%s</title>' % esc(page_title))
    rows.append('<meta name="description" content="%s">' % esc(desc))
    rows.append('<meta name="keywords" content="%s">' % esc(keywords))
    rows.append('<link rel="canonical" href="%s">' % esc(canonical))
    rows.append('<meta property="og:type" content="article">')
    rows.append('<meta property="og:title" content="%s">' % esc(og_title))
    rows.append('<meta property="og:description" content="%s">' % esc(short_desc))
    rows.append('<meta property="og:image" content="%s">' % esc(image))
    rows.append('<meta property="og:url" content="%s">' % esc(canonical))
    rows.append('<meta name="twitter:card" content="summary_large_image">')
    rows.append('<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">')
    rows.append('<link rel="stylesheet" href="seo.css">')
    rows.append('<link rel="stylesheet" href="/assets/lightbox.css">')
    rows.append('<link rel="icon" href="/favicon.svg" type="image/svg+xml">')
    rows.append('<script type="application/ld+json">%s</script>' % jsonld_text)
    rows.append('</head>')
    rows.append('<body>')
    rows.append('<header class="topbar"><a class="logo" href="/"><img class="logo-mark" src="/files/logo-kimclass.svg" alt="" width="32" height="32">김교실<span class="dot">.</span></a><a class="home-btn" href="%s">김교실 홈에서 보기</a></header>' % esc(home_url))
    rows.append('<main class="page">')
    rows.append('<article class="post">')
    rows.append('<header class="post-head">')

    meta_bits = []
    if category:
        meta_bits.append('<span class="cat">%s</span>' % esc(category))
    if date:
        meta_bits.append('<time datetime="%s">%s</time>' % (esc(date), esc(fmt_date(date))))
    if meta_bits:
        rows.append('<div class="meta">%s</div>' % "".join(meta_bits))
    rows.append('<h1>%s</h1>' % esc(title))
    tags = [re.sub(r"\s+", " ", str(t)).strip() for t in (p.get("tags") or []) if str(t).strip()]
    if tags:
        rows.append('<p class="tags">%s</p>' % " ".join("#%s" % esc(t.replace(" ", "\u00a0")) for t in tags))
    rows.append('</header>')

    cover = p.get("cover") or p.get("thumbnail") or p.get("image")
    if isinstance(cover, str) and cover.strip() and local_exists(cover):
        rows.append('<img class="cover" src="%s" alt="%s">' % (esc(site_path(cover)), esc(title)))

    body_html = render_body(p.get("body") or p.get("excerpt") or "")
    if not body_html:
        body_html = "<p>%s</p>" % inline_html(excerpt or "아직 본문이 없습니다.")
    rows.append('<div class="content">')
    rows.append(body_html)
    rows.append('</div>')

    previews = []
    prev_src = p.get("previews")
    if not isinstance(prev_src, list):
        prev_src = [p.get("preview")] if p.get("preview") else []
    for x in prev_src:
        if isinstance(x, str) and x.strip():
            previews.append(x.strip())
    if previews:
        rows.append('<section class="previews" aria-labelledby="previews-title"><h2 id="previews-title">자료 미리보기</h2><div class="pgrid">%s</div></section>' % "".join(
            '<img src="%s" alt="자료 미리보기 %d" loading="lazy">' % (esc(site_path(src)), i) for i, src in enumerate(previews, 1)))

    links = links_of(p)
    if links:
        rows.append('<section class="links" aria-labelledby="links-title"><h2 id="links-title">관련 링크</h2><ul class="linklist">%s</ul></section>' % "".join(
            '<li><a href="%s" target="_blank" rel="noopener noreferrer">%s ↗</a></li>' % (esc(l["url"]), esc(l["label"])) for l in links))

    files = files_of(p)
    if files:
        items = []
        for f in files:
            size = fmt_size(f["size"])
            url = site_path(f["path"])
            if is_audio(f["path"]):
                items.append(
                    '<li class="audio-item">'
                    '<div class="audio-row"><span class="audio-name">%s%s</span>'
                    '<a class="audio-dl" href="%s" download>MP3 다운로드</a></div>'
                    '<audio controls preload="metadata" src="%s"></audio>'
                    '</li>' % (esc(f["name"]),
                               ('<span class="fsize">%s</span>' % esc(size)) if size else "",
                               esc(url), esc(url)))
            else:
                items.append('<li><a href="%s" download>%s%s</a></li>' % (
                    esc(url), esc(f["name"]),
                    ('<span class="fsize">%s</span>' % esc(size)) if size else ""))
        rows.append('<section class="attachments" aria-labelledby="files-title"><h2 id="files-title">첨부 자료</h2><ul class="filelist">%s</ul></section>' % "".join(items))

    rows.append('<div class="cta-row"><a class="home-btn big" href="%s">김교실 홈에서 보기</a>'
                '<a class="kakao-cta" href="%s" target="_blank" rel="noopener noreferrer">%s1:1 문의하기</a></div>' % (
                    esc(home_url), esc(KAKAO_CHAT), KAKAO_BUBBLE_SVG))
    rows.append('</article>')
    rows.append('</main>')
    rows.append('<footer class="site-foot">© 김교실 · <a href="%s" target="_blank" rel="noopener noreferrer">💬 카카오톡 1:1 문의</a></footer>' % esc(KAKAO_CHAT))
    rows.append(KAKAO_FAB_HTML)
    rows.append('<script src="/assets/lightbox.js" defer></script>')
    rows.append('</body>')
    rows.append('</html>')
    return "\n".join(rows) + "\n"


# ──────────────────────────────────────────────────────────────
# 공용 스타일 (인디고 · 크림 파스텔 톤)
# ──────────────────────────────────────────────────────────────
SEO_CSS_TEXT = """:root{
  --bg:#FAF8F3; --card:#FFFFFF; --ink:#0F172A; --ink-2:#334155; --ink-3:#64748B; --ink-4:#94A3B8;
  --line:#E7E2D8; --accent:#4F46E5; --accent-2:#4338CA; --accent-soft:#EEF2FF; --accent-line:#C7D2FE;
  --cream:#F5F0E6; --radius:16px; --wrap:820px;
}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font-family:"Pretendard Variable",Pretendard,-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif;font-size:16.5px;line-height:1.8;letter-spacing:-0.012em;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}
.topbar{position:sticky;top:0;z-index:10;height:60px;padding:0 max(20px,calc((100% - var(--wrap))/2 + 20px));display:flex;align-items:center;justify-content:space-between;gap:12px;background:rgba(255,255,255,.92);backdrop-filter:saturate(180%) blur(14px);-webkit-backdrop-filter:saturate(180%) blur(14px);border-bottom:1px solid var(--line)}
.logo{display:inline-flex;align-items:center;gap:8px;font-size:20px;font-weight:800;letter-spacing:-0.045em;white-space:nowrap}
.logo-mark{width:30px;height:30px;border-radius:9px;box-shadow:0 2px 6px rgba(79,70,229,.22)}
.logo .dot{color:var(--accent)}
.home-btn{display:inline-flex;align-items:center;height:36px;padding:0 14px;border-radius:10px;background:var(--accent);color:#fff;font-size:13.5px;font-weight:700;white-space:nowrap;box-shadow:0 2px 10px rgba(79,70,229,.25);transition:background .16s ease,transform .16s ease}
.home-btn:hover{background:var(--accent-2);transform:translateY(-1px)}
.page{max-width:var(--wrap);margin:0 auto;padding:28px 20px 56px}
.post{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);padding:clamp(20px,4vw,40px);box-shadow:0 1px 2px rgba(15,23,42,.04),0 12px 30px rgba(79,70,229,.06)}
.post-head{margin-bottom:22px}
.meta{display:flex;flex-wrap:wrap;align-items:center;gap:10px;font-size:13px;color:var(--ink-3);margin-bottom:10px}
.cat{display:inline-flex;align-items:center;padding:3px 10px;border-radius:999px;background:var(--accent-soft);color:var(--accent);font-weight:700;border:1px solid var(--accent-line)}
h1{margin:0 0 14px;font-size:clamp(24px,4vw,34px);line-height:1.35;font-weight:800;letter-spacing:-0.03em;word-break:keep-all;overflow-wrap:anywhere}
.tags{margin:0;font-size:12.5px;color:var(--ink-3);font-weight:600;line-height:1.9;word-break:keep-all}
img.cover{display:block;width:100%;height:auto;max-height:520px;object-fit:cover;margin:0 0 26px;border-radius:14px;border:1px solid var(--line);background:var(--cream)}
.content{color:var(--ink-2)}
.content h2{margin:30px 0 10px;font-size:20px;line-height:1.4;color:var(--ink);font-weight:800;letter-spacing:-0.025em;padding-left:12px;border-left:4px solid var(--accent);word-break:keep-all}
.content h3{margin:20px 0 6px;font-size:16.5px;color:var(--accent-2);font-weight:800}
.content p{margin:0 0 16px;word-break:keep-all;overflow-wrap:anywhere}
.content strong{font-weight:700;color:var(--ink)}
.content a{color:var(--accent);text-decoration:underline;text-underline-offset:3px;word-break:break-all}
.content figure.body-img{margin:22px 0;padding:0}
.content figure.body-img a{display:block;border:1px solid var(--line);border-radius:14px;overflow:hidden;background:#fff;cursor:zoom-in}
.content figure.body-img img{display:block;width:100%;height:auto}
section{margin-top:34px;padding-top:24px;border-top:1px solid var(--line)}
section h2{margin:0 0 14px;font-size:18px;font-weight:800;letter-spacing:-0.02em;display:flex;align-items:center;gap:8px}
section h2::before{content:"";width:8px;height:8px;border-radius:999px;background:var(--accent)}
.pgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
.pgrid img{display:block;width:100%;height:auto;aspect-ratio:3/4;object-fit:cover;border:1px solid var(--line);border-radius:12px;background:var(--cream)}
.linklist,.filelist{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
.linklist a{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 14px;border:1px solid var(--accent-line);border-radius:12px;background:var(--accent-soft);color:var(--accent-2);font-weight:700;font-size:14.5px}
.linklist a:hover{background:#E0E7FF}
.filelist a{display:flex;align-items:center;gap:10px;padding:11px 13px;border:1px solid var(--line);border-radius:12px;background:#fff;font-weight:600;font-size:14.5px;overflow-wrap:anywhere;transition:border-color .16s ease,background .16s ease}
.filelist b{margin-left:auto}
.filelist a:hover{border-color:var(--accent-line);background:var(--accent-soft)}
.filelist a span{flex:1;min-width:0;font-weight:600;font-size:14.5px;overflow-wrap:anywhere}
.fsize{flex:0 0 auto !important;font-weight:500 !important;font-size:12.5px !important;color:var(--ink-4);white-space:nowrap}
.filelist b{font-size:12.5px;font-weight:700;color:var(--accent);white-space:nowrap}
.filelist .audio-item{padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:#fff}
.audio-row{display:flex;align-items:center;justify-content:space-between;gap:8px 12px;flex-wrap:wrap;margin-bottom:10px}
.audio-name{min-width:0;font-weight:700;font-size:14.5px;overflow-wrap:anywhere}
.audio-name .fsize{margin-left:8px}
.filelist .audio-dl{display:inline-flex;align-items:center;gap:6px;flex:0 0 auto;padding:8px 12px;border:1px solid transparent;border-radius:10px;background:var(--accent);color:#fff;font-size:13px;font-weight:700;white-space:nowrap}
.filelist .audio-dl:hover{background:var(--accent-2);border-color:transparent}
.audio-item audio{display:block;width:100%;height:46px;accent-color:var(--accent)}
.cta-row{margin-top:36px;text-align:center;display:flex;flex-wrap:wrap;justify-content:center;gap:10px}
.home-btn.big{height:48px;padding:0 26px;font-size:15.5px;border-radius:12px}
.kakao-cta{display:inline-flex;align-items:center;justify-content:center;gap:7px;height:48px;padding:0 22px;border-radius:12px;background:#FEE500;color:#3C1E1E;border:1px solid rgba(60,30,30,.12);font-size:15px;font-weight:800;letter-spacing:-.015em;white-space:nowrap;box-shadow:0 2px 10px rgba(60,30,30,.14);transition:background .16s ease,transform .16s ease}
.kakao-cta:hover{background:#F9DE00;transform:translateY(-1px)}
.kakao-cta svg{width:18px;height:18px;flex:0 0 auto;display:block}
.kakao-fab{position:fixed;right:22px;bottom:22px;z-index:55;display:inline-flex;align-items:center;gap:8px;height:52px;padding:0 18px 0 13px;border-radius:999px;background:#FEE500;color:#3C1E1E;border:1px solid rgba(60,30,30,.12);box-shadow:0 10px 24px rgba(60,30,30,.20),0 2px 6px rgba(60,30,30,.12);font-size:14px;font-weight:800;letter-spacing:-.02em;line-height:1;white-space:nowrap;transition:transform .16s ease,box-shadow .16s ease,background .16s ease}
.kakao-fab:hover{background:#F9DE00;transform:translateY(-2px);box-shadow:0 14px 30px rgba(60,30,30,.24),0 3px 8px rgba(60,30,30,.14);color:#3C1E1E}
.kakao-fab:active{transform:translateY(0) scale(.98)}
.kakao-fab:focus-visible{outline:2px solid #3C1E1E;outline-offset:3px}
.kakao-fab-ic{width:26px;height:26px;flex:0 0 auto;display:grid;place-items:center}
.kakao-fab-ic svg{width:26px;height:26px;display:block}
.site-foot{max-width:var(--wrap);margin:0 auto;padding:0 20px 40px;text-align:center;font-size:12.5px;color:var(--ink-4)}
.site-foot a{color:var(--accent);font-weight:600;text-decoration:underline;text-underline-offset:2px}
@media (max-width:640px){
  body{font-size:16px}
  .logo{font-size:18px}
  .home-btn{padding:0 11px;font-size:12.5px}
  .post{padding:20px 16px;border-radius:14px}
  .content h2{font-size:18.5px}
  .page{padding-bottom:24px}
  .site-foot{padding:0 20px 80px}
  .home-btn.big{padding:0 20px;font-size:14.5px}
  .kakao-cta{height:44px;padding:0 18px;font-size:14px}
  .kakao-fab{right:14px;bottom:calc(14px + env(safe-area-inset-bottom, 0px));height:46px;padding:0 15px 0 11px;gap:6px;font-size:13px;box-shadow:0 6px 18px rgba(60,30,30,.22),0 1px 4px rgba(60,30,30,.12)}
  .kakao-fab-ic,.kakao-fab-ic svg{width:22px;height:22px}
}
"""


# ──────────────────────────────────────────────────────────────
# sitemap / robots
# ──────────────────────────────────────────────────────────────
def xml_escape(s):
    return (str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            .replace('"', "&quot;").replace("'", "&apos;"))


def build_sitemap(items):
    """items: [(post, id), ...]"""
    lines = ['<?xml version="1.0" encoding="UTF-8"?>',
             '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    dates = [str(p.get("date") or "").strip() for p, _ in items if str(p.get("date") or "").strip()]
    root_lastmod = max(dates) if dates else ""
    lines.append("  <url>")
    lines.append("    <loc>%s/</loc>" % SITE)
    if root_lastmod:
        lines.append("    <lastmod>%s</lastmod>" % xml_escape(root_lastmod))
    lines.append("    <changefreq>daily</changefreq>")
    lines.append("    <priority>1.0</priority>")
    lines.append("  </url>")

    # 고정 페이지(항상 포함)
    for fixed_path, fixed_freq, fixed_priority in FIXED_PAGES:
        lines.append("  <url>")
        lines.append("    <loc>%s/%s</loc>" % (SITE, fixed_path))
        lines.append("    <changefreq>%s</changefreq>" % fixed_freq)
        lines.append("    <priority>%s</priority>" % fixed_priority)
        lines.append("  </url>")

    ordered = sorted(items, key=lambda t: (str(t[0].get("date") or ""), t[1]), reverse=True)
    seen = set()
    for p, pid in ordered:
        if pid in seen:
            continue
        seen.add(pid)
        d = str(p.get("date") or "").strip()
        lines.append("  <url>")
        lines.append("    <loc>%s/posts/%s.html</loc>" % (SITE, xml_escape(pid)))
        if d:
            lines.append("    <lastmod>%s</lastmod>" % xml_escape(d))
        lines.append("    <changefreq>monthly</changefreq>")
        lines.append("    <priority>0.8</priority>")
        lines.append("  </url>")
    lines.append("</urlset>")
    return "\n".join(lines) + "\n"


def ensure_robots():
    """robots.txt에 Sitemap 줄이 있고 /posts/가 허용되는지 확인·보정."""
    created = False
    if ROBOTS.exists():
        text = ROBOTS.read_text(encoding="utf-8")
    else:
        text = "User-agent: *\nAllow: /\nDisallow: /admin.html\n"
        created = True
    lines = text.splitlines()
    notes = []

    sm_url = "%s/sitemap.xml" % SITE
    has_sitemap = any(
        ln.strip().lower().startswith("sitemap:") and ln.strip().lower().endswith("/sitemap.xml") and SITE in ln
        for ln in lines)
    if not has_sitemap:
        lines = [ln for ln in lines if not ln.strip().lower().startswith("sitemap:")]
        while lines and not lines[-1].strip():
            lines.pop()
        if lines:
            lines.append("")
        lines.append("Sitemap: %s" % sm_url)
        notes.append("Sitemap 줄 추가")

    # /posts/ 차단 여부 확인
    disallows = []
    for ln in lines:
        m = re.match(r"^\s*Disallow:\s*(\S*)", ln, re.I)
        if m:
            disallows.append(m.group(1))
    blocked = any(d and "/posts".startswith(d.rstrip("*").rstrip("$")) for d in disallows)
    if blocked:
        # 첫 User-agent 줄 뒤에 Allow: /posts/ 삽입
        out, inserted = [], False
        for ln in lines:
            out.append(ln)
            if not inserted and re.match(r"^\s*User-agent:", ln, re.I):
                out.append("Allow: /posts/")
                inserted = True
        if not inserted:
            out = ["User-agent: *", "Allow: /posts/"] + out
        lines = out
        notes.append("/posts/ 허용 규칙 추가")

    new_text = "\n".join(lines).rstrip("\n") + "\n"
    if created or notes:
        ROBOTS.write_text(new_text, encoding="utf-8")
        return (", ".join(notes) if notes else "생성") + " (robots.txt 갱신)"
    return "OK — /posts/ 허용, Sitemap 포함"


# ──────────────────────────────────────────────────────────────
# main
# ──────────────────────────────────────────────────────────────
def main():
    if not POSTS_JSON.exists():
        print("posts.json 이 없습니다: %s" % POSTS_JSON, file=sys.stderr)
        return 1
    try:
        posts = json.loads(POSTS_JSON.read_text(encoding="utf-8"))
    except Exception as e:
        print("posts.json 을 읽지 못했습니다: %s" % e, file=sys.stderr)
        return 1
    if not isinstance(posts, list):
        print("posts.json 형식이 목록(list)이 아닙니다.", file=sys.stderr)
        return 1

    POSTS_DIR.mkdir(parents=True, exist_ok=True)

    # 공용 스타일
    css_changed = True
    if SEO_CSS.exists() and SEO_CSS.read_text(encoding="utf-8") == SEO_CSS_TEXT:
        css_changed = False
    else:
        SEO_CSS.write_text(SEO_CSS_TEXT, encoding="utf-8")

    items = []
    seen_ids = set()
    dup = []
    for p in posts:
        if not isinstance(p, dict):
            continue
        pid = post_id(p)
        if pid in seen_ids:
            dup.append(pid)
        seen_ids.add(pid)
        items.append((p, pid))

    # 페이지 쓰기 (내용이 같으면 그대로 두어 불필요한 diff 방지)
    written = 0
    total_bytes = 0
    for p, pid in items:
        page = build_page(p, pid)
        out = POSTS_DIR / ("%s.html" % pid)
        old = out.read_text(encoding="utf-8") if out.exists() else None
        if old != page:
            out.write_text(page, encoding="utf-8")
            written += 1
    # 고아 HTML 정리
    removed = []
    for f in sorted(POSTS_DIR.glob("*.html")):
        if f.stem not in seen_ids:
            f.unlink()
            removed.append(f.name)

    # sitemap
    sm_text = build_sitemap(items)
    old_sm = SITEMAP.read_text(encoding="utf-8") if SITEMAP.exists() else None
    if old_sm != sm_text:
        SITEMAP.write_text(sm_text, encoding="utf-8")

    robots_status = ensure_robots()

    for f in sorted(POSTS_DIR.iterdir()):
        if f.is_file():
            total_bytes += f.stat().st_size

    print("김교실 SEO 페이지 생성 완료")
    print("  글 수: %d편 (고유 ID %d개)" % (len(items), len(seen_ids)))
    print("  posts/*.html: %d개 (이번에 갱신 %d개), 고아 정리 %d개" % (len(seen_ids), written, len(removed)))
    if removed:
        print("    정리: %s" % ", ".join(removed))
    if dup:
        print("  경고: 중복 ID %s" % ", ".join(sorted(set(dup))))
    print("  posts/ 전체 용량: %.1f KB (%.2f MB)" % (total_bytes / 1024.0, total_bytes / (1024.0 * 1024.0)))
    print("  sitemap.xml: %d개 URL (%s)" % (1 + len(FIXED_PAGES) + len(seen_ids), "갱신" if old_sm != sm_text else "변경 없음"))
    print("  robots.txt: %s" % robots_status)
    print("  posts/seo.css: %s" % ("갱신" if css_changed else "변경 없음"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
