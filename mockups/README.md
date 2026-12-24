# Claude ADE UI/UX 목업

[DESIGN_SYSTEM.md](../DESIGN_SYSTEM.md) **v0.2**(대화 중심 레이아웃) 기반의 화면별 HTML 목업입니다. 피그마처럼 캔버스에서 확대·이동하며 보고, 요소를 클릭해 크기·간격·색·**토큰 이름**을 확인합니다.

## 보는 방법

```bash
python3 -m http.server 4173 --directory mockups
```

브라우저에서 `http://localhost:4173` 을 엽니다. (아이콘은 jsDelivr CDN의 Lucide를 사용하므로 인터넷 연결이 필요합니다.)

| 조작 | 방법 |
| --- | --- |
| 이동 | 스크롤, 빈 곳 드래그, `Space`+드래그 |
| 확대·축소 | `⌘`+스크롤, 핀치, `+` / `−` |
| 전체 맞춤 / 선택 맞춤 / 100% | `⇧1` / `⇧2` / `⇧0` |
| 요소 검사 | 클릭 → 오른쪽 Inspect 패널 (브레드크럼으로 부모 선택, `⇧Enter`) |
| 테마 전환 | `T` 또는 상단 Light/Dark |
| 주석 표시 | `N` |
| 프레임 링크 | 프레임 제목 클릭 → URL `#@프레임ID` 공유 |

## 파일 구성

| 파일 | 내용 |
| --- | --- |
| `index.html` | 화면 지도, 핵심 사용자 흐름, 코드 매핑 |
| `01-start.html` | 시작 · 프로젝트 열기 · 신뢰 확인 · CLI/로그인 확인 |
| `02-workspace.html` | 대화 중심 레이아웃, 떠 있는 패널, 마우스 크기 조절·스냅·프리셋, 창 비활성, 반응형, ⌘K |
| `03-explorer.html` | 파일 탐색기 |
| `04-editor.html` | 에디터 · 뷰어 · diff |
| `05-chat.html` | 채팅 대화 (스트리밍, 도구 카드, thinking, 오류) |
| `06-approval.html` | 권한 승인 |
| `07-composer.html` | 입력창 · 설정 바 · 스킬 · 첨부 |
| `08-git.html` | Git · 커밋 · 푸시 |
| `09-terminal.html` | 통합 터미널 |
| `10-sessions.html` | 대화 목록 |
| `11-usage.html` | 사용량 |
| `12-settings.html` | 설정 |
| `13-components.html` | 토큰 · 아이콘 사전 · 27 표현 요소 · 컴포넌트 전체 상태 |
| `14-agent.html` | (v0.2) 작업 목록, 턴 변경 요약, 체크포인트·되감기, 백그라운드 작업, hook, `!` `#` 모드, 보호 브랜치 |
| `15-typescript.html` | (v0.2) 문제 패널, 낡은 진단 감지, TS 서버 재시작 |
| `16-pr.html` | (v0.2) PR 만들기·수정 (GitHub · Gitea, Claude Code가 실행) |
| `17-workspaces.html` | (설계) 작업 공간(git worktree) 병렬 Claude 세션 — `docs/design/PARALLEL-WORKTREE-UX.md` |
| `shared/tokens.css` | 디자인 토큰 — 구현 시 그대로 이식 |
| `shared/components.css` | 공통 컴포넌트 스타일 |
| `shared/partials.js` | 공통 영역(`<x-titlebar>` 등) — React 컴포넌트 경계와 1:1 |
| `shared/viewer.*` | 뷰어 (구현 대상 아님) |
| `AUTHORING.md` | 목업 추가·수정 규칙 |
| `tools/check.py` | 정적 검사 |

## 구현할 때

- Inspect 패널의 보라색 **❖ 배지**가 React 컴포넌트 이름입니다.
- 픽셀 값 대신 **토큰 이름**으로 구현하세요. 다크 모드, 고대비, 창 비활성, Tinted 재질이 토큰으로만 동작합니다.
- 프레임 아래 주석에 상황(트리거), 동작, 수치, 다음 상태가 적혀 있습니다.
