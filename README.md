# 김교실

수업 자료와 놀이 아이디어, 교실 이야기를 모아 두는 공간입니다.
GitHub Pages로 서비스되며, 주소는 **https://kimclass92.github.io** 입니다.

## 폴더 구조

```
index.html   화면(디자인·검색·분류·글 보기·첨부 다운로드)
admin.html   관리자 페이지(글·자료 올리기, 탭/사이트 설정) — PC 브라우저용
posts.json   글 목록 데이터 (지금은 비어 있음: [])
config.json  사이트 제목·소개 문구·카테고리 탭
files/       활동지·문서·사진 등 첨부 파일을 두는 폴더
```

## 글 올리는 방법 (권장: 관리자 페이지)

PC 브라우저에서 **https://kimclass92.github.io/admin.html** 을 엽니다. (홈페이지 푸터의 `관리` 링크)

1. 처음 한 번만 GitHub 토큰을 연결합니다.
   - <https://github.com/settings/tokens?type=beta> → **Generate new token**
   - Repository access: **Only select repositories** → `kimclass92.github.io`
   - Repository permissions → **Contents: Read and write**
   - 나온 토큰(`github_pat_…`)을 관리자 페이지에 붙여넣고 **연결하기**
   - 토큰은 그 브라우저의 localStorage에만 저장되고 페이지·저장소에는 남지 않습니다.
2. **새 글 올리기**에서 분류·제목·본문을 적고, 첨부 파일을 선택하거나 끌어다 놓은 뒤 **올리기**.
   - 파일은 `files/` 에, 글은 `posts.json` 에 자동으로 커밋됩니다.
   - GitHub Pages 반영까지 보통 30초~1분 걸립니다.
3. **탭 & 사이트 설정**에서 사이트 제목·소개 문구와 카테고리 탭(추가·이름 변경·순서·삭제)을 바꿀 수 있습니다. → `config.json`
4. **등록된 글**에서 글을 지울 수 있습니다. 첨부 파일은 저장소에 남습니다.

공용 PC에서는 사용 후 **로그아웃**해 주세요.

## 글 형식 (직접 수정할 때)

`posts.json`을 열어 아래 형식의 항목을 배열에 추가하면 홈페이지에 바로 나타납니다.

```json
[
  {
    "title": "가을 관찰 활동지",
    "category": "수업 자료",
    "date": "2026-12-15",
    "excerpt": "목록에 보이는 한두 줄 요약",
    "body": "본문입니다.\n\n빈 줄로 문단을 나눌 수 있어요.",
    "tags": ["가을", "과학", "2학년"],
    "files": [
      { "name": "가을 관찰 활동지.hwp", "path": "files/가을 관찰 활동지.hwp", "size": 248832 }
    ]
  }
]
```

- `category`는 `config.json`의 `categories` 중 하나를 씁니다(기본: `수업 자료`, `놀이 아이디어`, `교실 기록`, `공지·안내`).
- `files`는 없어도 됩니다. `path`는 `files/` 안에 올린 파일 이름과 같아야 합니다.
- `size`는 바이트 단위(선택). 없으면 용량이 표시되지 않습니다.
- 첨부 파일은 글을 열고 파일 이름을 누르면 브라우저에서 바로 내려받아집니다.

## 사이트 설정 (config.json)

```json
{
  "title": "김교실",
  "subtitle": "수업 자료와 놀이 아이디어, 교실 이야기를 기록하고 나누는 아카이브",
  "categories": ["수업 자료", "놀이 아이디어", "교실 기록", "공지·안내"]
}
```

`index.html`은 이 파일을 읽어 제목·소개 문구·카테고리 탭을 그립니다. 파일을 읽지 못하면 기본값으로 표시됩니다.

## 파일 올릴 때

GitHub 웹에서 `files` 폴더로 들어가 **Add file → Upload files** 로 올려도 됩니다.
개별 파일은 **100MB 이하**를 권장합니다(관리자 페이지는 90MB까지 받습니다. 그보다 큰 파일은
GitHub이 거부하며, 그런 경우에는 글 본문에 외부 링크로 걸어 두는 편이 좋습니다).

## 색과 글꼴

흰색(`#FFFFFF`)·쿨그레이(`#F8FAFC`) 바탕에 차콜 텍스트(`#0F172A`), 인디고(`#4F46E5`)
포인트를 쓰고, 글꼴은 Pretendard(웹폰트)입니다. 색은 `index.html` 위쪽 `:root` 값만
바꾸면 전체에 반영됩니다.
