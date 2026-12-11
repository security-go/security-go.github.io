# 초안 폴더 (`_drafts/`)

아직 공개하지 않을 글을 Markdown으로 쓰는 곳입니다. 이 폴더의 글은 GitHub Pages에 발행되지 않습니다. Jekyll은 `_`로 시작하는 폴더를 기본으로 발행하지 않으므로, 직접 주소로도 열리지 않는 것이 정상입니다.

## 초안 작성

1. `_drafts/template.md`를 복사해 `_drafts/YYYY-MM-DD-제목.md`로 만듭니다.
2. front matter를 채웁니다.
   - `layout: post` — 글 레이아웃을 씁니다.
   - `draft: true` — 초안 표시입니다. 레이아웃이 자동으로 `noindex` 메타와 "초안 — 아직 공개되지 않은 글입니다" 배지를 붙입니다.
   - `title`, `date`, `tags`, `description` — 제목, 날짜, 태그, 홈페이지 카드에 나올 요약입니다.
   - `slug` — 발행될 때의 글 주소에 쓰입니다. 영문 소문자와 하이픈만 쓰세요. (예: `ai-agent-concept` → `/posts/2026-12-11-ai-agent-concept.html`)
   - `reading_time` — "약 5분" 같은 읽기 시간. 홈페이지 카드에 나옵니다. 초안에는 없어도 됩니다.
3. 본문은 Markdown으로 씁니다. 글 제목(`#`)은 적지 않습니다. `title`이 자동으로 제목이 됩니다.
4. 썸네일이 있으면, 본문 맨 앞에 썸네일 figure를 넣으세요.
   - 이미지 파일은 GitHub 연결로 올릴 수 없어서, base64 data URI로 글 안에 직접 넣습니다.
   - `<figure class="post-thumbnail"><img src="data:image/jpeg;base64,..." alt="썸네일 설명"></figure>`
   - 원본 이미지 파일은 로컬에만 보관합니다.

## 발행

1. 파일을 `_drafts/`에서 `_posts/`로 옮깁니다. 파일명은 `YYYY-MM-DD-제목.md` 형태를 유지합니다.
2. front matter에서 `draft: true` 줄을 지웁니다.
3. 커밋하고 푸시하면 홈페이지 목록에 자동으로 나옵니다. `index.html`에 카드를 따로 추가할 필요가 없습니다.

## 다시 숨기기

발행된 글을 다시 숨기려면 파일을 `_posts/`에서 `_drafts/`로 다시 옮기고, front matter에 `draft: true`를 다시 넣으세요.

## 주의

- `.nojekyll` 파일을 만들면 `_drafts/` 숨김 보호가 사라지니 만들지 마세요.
- 이 폴더에 HTML 파일(`.html`)을 두지 마세요. 초안은 Markdown(`.md`)으로만 씁니다.
