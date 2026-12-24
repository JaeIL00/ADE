# 채팅 영역 · 첨부 UX 최적화 리서치

> 작성일: 2026-10-15 · 상태: 리서치 · 계획 (코드 변경 없음)
> 계기: "채팅 영역이 넓은데 첨부 파일이 공간에 비해 작아서 답답하다" (사용자 캡처: 1440pt급 창, 좌 검색 · 가운데 채팅 · 우 에디터/터미널)
> 근거: 현재 코드(`src/renderer/**`), 디자인 토큰(`styles/tokens.css`, `styles/theme.css`), 외부 레퍼런스(맨 아래 출처)

---

## 0. 요약

| # | 문제 | 원인 (코드 근거) | 해결 방향 | 우선순위 |
|---|------|------------------|-----------|----------|
| 1 | 첨부가 작아서 무엇이 붙었는지 한눈에 안 보임 | 칩 높이 `--control-md` 28px, 이미지 썸네일 `--control-sm` 22px, 글자 `text-caption` 11px | **첨부 트레이 2단 표현**: 이미지 = 64px 타일, 파일 = 2줄 카드(이름 + 메타) | **P0** |
| 2 | 보낸 메시지에 첨부가 안 보임. 대신 `@경로`·코드 펜스가 말풍선에 날것으로 찍힘 | `use-chat-controller.mts` `send()`가 `toUserMessage()`로 직렬화한 **본문 전체**를 `local.sent`로 넣음. 이미지는 말풍선에 표시 안 됨 | 턴에 **구조화된 첨부 메타**를 저장, 말풍선 위에 첨부 줄 렌더 | **P0** |
| 3 | 넓은 패널에서 가운데 760px만 쓰고 양옆이 비어 있음 | `ChatPanel`의 스크롤·입력 영역 모두 `max-w-content-max`(760px) 한 가지 폭 | **브레이크아웃 열**: 산문은 읽기 폭 유지, 코드·diff·표·이미지는 넓은 폭까지 확장 (컨테이너 쿼리) | P1 |
| 4 | 첨부를 확인할 방법이 툴팁뿐 | `Tooltip`에 선택 영역 앞 8줄을 **문자열**로 넣음, 이미지 확대 없음 | 클릭/Space로 **미리보기 시트**(이미지 원본, 구문 강조 코드) | P1 |
| 5 | "보고 있는 파일" 칩이 꺼지면 취소선 → 오류처럼 보임 | `ActiveFileChip`의 꺼짐 스타일이 `line-through` + 점선 | **토글 칩**: 꺼짐 = 흐림 + 눈 꺼짐 아이콘, 취소선 제거 | P1 |
| 6 | 큰 텍스트 붙여넣기가 입력창을 덮음 | `onPaste`는 파일만 첨부로 바꾸고 텍스트는 그대로 | 일정 길이 이상 붙여넣기 → **텍스트 첨부 카드**로 변환 (Claude.ai 방식) | P2 |
| 7 | 넓은 창에서 폭을 사용자가 고를 수 없음 | 폭 토큰이 고정값 | 설정에 **대화 너비**(기본 · 넓게 · 꽉 채움) | P2 |

**한 줄 결론:** 산문 폭(760px)은 가독성 기준상 맞다. 답답함의 원인은 폭이 아니라 **첨부 표현이 "칩" 하나뿐이고 너무 작다는 점**, 그리고 **넓은 내용(코드·이미지)까지 산문 폭에 갇혀 있다는 점**이다. 열을 무작정 넓히지 말고, 첨부를 키우고 넓은 내용만 열 밖으로 꺼낸다.

---

## 1. 현재 상태 진단

### 1.1 측정값 (캡처 기준)

캡처의 채팅 패널은 약 1,470px, 입력창은 712px(760 − 좌우 패딩 24×2)로 **패널 폭의 약 48%** 만 쓴다.

| 요소 | 토큰 / 클래스 | 값 | 비고 |
|------|---------------|-----|------|
| 대화·입력 열 최대 폭 | `--content-max` | 760px | 스크롤 영역·입력 영역 공통 (`ChatPanel.tsx`) |
| 열 좌우 패딩 | `--inset-content` | 24px | 스크롤 영역에서 바깥·안쪽 두 번 적용 → 본문 실제 폭 664px |
| 첨부 칩 높이 | `h-control-md` | 28px | |
| 첨부 칩 최대 폭 | `--attachment-chip-max` | 240px | 긴 경로는 앞부분만 보이고 잘림 |
| 이미지 썸네일 | `size-control-sm` | 22px | 무엇을 붙였는지 식별 불가 수준 |
| 칩 글자 | `text-caption` | 11px / 500 | 본문(`text-body` 13px)보다 2px 작음 |
| 칩 아이콘 | `size={12}` | 12px | |
| 대화 본문 | `text-body` | 13px / 20 | 채팅용 `text-chat` 14px/22 토큰이 있으나 미사용 (9월 리서치 #1과 동일) |

### 1.2 코드로 본 문제

- **첨부 표현이 한 종류**: `AttachmentChips.tsx`의 `Chip`이 이미지·프로젝트 파일·외부 파일·선택 영역·거부를 모두 같은 28px 칩으로 그린다. 종류별 정보(이미지 내용, 파일 크기, 줄 범위, 거부 이유)는 아이콘과 툴팁에만 있다.
- **이미지 렌더 비용**: 칩마다 `data:${mediaType};base64,${data}` 원본 문자열을 `<img src>`로 넣는다. 5MB 이미지면 렌더마다 수 MB 문자열이 DOM 속성으로 간다. 썸네일을 키우기 전에 **축소본(blob URL)** 으로 바꿔야 한다.
- **보낸 메시지 = 직렬화된 본문**: `send()` → `toUserMessage(text, attachments)` → `dispatch({ type: "local.sent", text: trimmed })`. 말풍선(`UserMessage`)은 이 문자열을 `whitespace-pre-wrap`으로 그대로 찍는다. 결과:
  - 프로젝트 파일 → 말풍선에 `@docs/a.mts` 줄이 그대로
  - 선택 영역 → 말풍선 안에 ```` ```ts … ``` ```` 펜스가 원문으로 (구문 강조 없음)
  - 이미지 → 아무 표시 없음, 텍스트가 없으면 `(이미지)`
- **확인 수단 부족**: 선택 영역 미리보기는 `Tooltip label`에 8줄 문자열. 이미지·파일은 열어 볼 방법이 없다.
- **폭이 하나뿐**: 코드 카드·diff·표도 664px 본문 폭에 갇혀 가로 스크롤이 생긴다. 넓은 패널의 양옆 여백은 쓰이지 않는다.

---

## 2. 레퍼런스

### 2.1 읽기 폭

| 근거 | 내용 | 시사점 |
|------|------|--------|
| Baymard Institute | 본문 최적 줄 길이 **50–75자**. 너무 길면 읽기 자체를 피함 | 산문 열은 넓히지 않는다 |
| WCAG 1.4.8 (AAA) | 한 줄 **80자 이하**, **한중일 40자 이하** | 한국어 14px 기준 40자 ≈ 560px. 현재 본문 664px은 영문·코드 혼합을 고려하면 상한선 |
| 타이포그래피 관행 | `max-width: 65ch` 근사 | 폭을 px보다 `ch`/글자 수 기준으로 설명 |

→ **대화 산문은 지금 폭이 맞다.** 넓은 공간은 산문이 아닌 요소(코드·이미지·첨부)에 써야 한다.

### 2.2 첨부 UI

| 제품 / 시스템 | 관찰된 패턴 | 배울 점 |
|---------------|-------------|---------|
| Claude.ai | 이미지는 **썸네일**, 파일은 입력창 위 카드, 각각 X로 제거. 큰 텍스트 붙여넣기는 **자동으로 파일 첨부로 변환** | 썸네일 = 식별성, 큰 붙여넣기 → 첨부 |
| Cursor | 입력창 위에 **컨텍스트 pill** 묶음. 누르면 내용 펼침, X로 제거. 이미지는 상단 고정, 일반 파일은 인라인 pill. "모델이 실제로 무엇을 보는지 불투명하다"는 사용자 불만이 포럼에 있음 | 첨부 목록 = **"모델에게 가는 것"의 투명한 요약** |
| VS Code Copilot Chat | `#` 또는 Add Context로 컨텍스트 추가, 이미지는 드래그 · 붙여넣기 · 에디터 스크린샷 | 첨부 진입로를 여러 개 (이미 구현: 드롭·붙여넣기·`@`·⌘L 선택) |
| Zed Agent Panel | 멘션·이미지를 입력 안의 **crease**(인라인 위젯)로 표시, 로딩 중 애니메이션, 이미지 멘션은 **hover 미리보기** | 상태(로딩·거부)를 첨부 자체에 표시, hover 미리보기 |
| Stream / HeroUI / MUI Chat 등 디자인 시스템 | 종류별 표현(이미지 썸네일 · 파일 아이콘 + 이름), 넘치면 **가로 스크롤 목록**, 보낸 메시지에서는 X 숨김, 데스크톱은 hover 카드, blob URL은 제거 시 해제 | 입력창 첨부와 보낸 메시지 첨부는 **같은 컴포넌트, 다른 모드** |
| macOS Finder · Mail | Space = Quick Look 미리보기 | 키보드로 첨부 미리보기 |

---

## 3. 디자인 원칙

1. **산문은 좁게, 내용물은 넓게** — 읽는 글은 읽기 폭, 보는 것(코드·이미지·표)은 공간이 허락하는 만큼.
2. **첨부 = 모델에게 가는 것의 요약** — 이름만이 아니라 "무엇이 얼마나" 가는지(줄 범위, 크기, 이미지 내용)가 보여야 한다.
3. **보낸 뒤에도 같은 모양** — 입력창에서 본 첨부가 말풍선에서도 같은 형태로 남아야 대화를 다시 읽을 때 맥락이 보인다.
4. **크기는 패널 폭에 반응** — 뷰포트가 아니라 **채팅 패널 폭**(컨테이너 쿼리) 기준. 사이드 패널을 열고 닫을 때마다 알맞게.

---

## 4. 해결안

### 4.1 [P0] 첨부 트레이 2단 표현

입력창 상단의 칩 줄을 **첨부 트레이**로 바꾼다. 종류별로 두 가지 모양.

```
┌─ Composer ─────────────────────────────────────────────────────────────┐
│ ┌──────┐ ┌──────┐   ┌─────────────────────────┐ ┌─────────────────────┐ │
│ │ 🖼   │ │ 🖼   │   │ 👁  append-part.mts     │ │ ⌗  ChatPanel.tsx    │ │ ← 트레이
│ │ 64px │ │ 64px │   │    보고 있는 파일 · 켬   │ │    120–148줄 · 29줄  │ │
│ └──────┘ └──────┘   └─────────────────────────┘ └─────────────────────┘ │
│  IMG_0757  IMG_0758   ┌─────────────────────────┐                        │
│                       │ 📄 spec.pdf  ✕           │                        │
│                       │    PDF · 2.3MB · 외부 파일 │                        │
│                       └─────────────────────────┘                        │
│ ─────────────────────────────────────────────────────────────────────── │
│ 메시지를 입력하세요. / 스킬 · @ 파일                                      │
│                                                                          │
│ 📎  Opus 5.5 ▾  high ▾  thinking  Auto ▾                     ↑ 보내기    │
└──────────────────────────────────────────────────────────────────────────┘
```

**이미지 타일 (`AttachmentTile`)**
- 64×64(`--attachment-tile`) 정사각 썸네일, `object-cover`, `rounded-md`, 1px `separator` 테두리.
- 우상단 X는 hover·포커스 시 표시(키보드 접근 시 항상 표시). 파일명은 타일 아래 1줄 `text-caption`, 잘림.
- 거부된 이미지: 썸네일 위 `danger` 오버레이 + 경고 아이콘, 아래 줄에 이유 요약.
- 썸네일은 첨부 시 한 번 **128px 축소본 blob URL**로 만들어 두고, 제거·전송·언마운트 시 `URL.revokeObjectURL`.

**파일 카드 (`AttachmentCard`)**
- 높이 44px(`--attachment-card-h`), 최소 180 · 최대 280px.
- 왼쪽 28px 아이콘 칸(파일 종류별 아이콘 = 탐색기와 같은 아이콘 세트), 오른쪽 2줄:
  - 1줄 `text-callout`(12px) **파일 이름**(경로 아님 — 경로는 툴팁·미리보기에)
  - 2줄 `text-caption` `fg-tertiary` **메타**: 종류별로 아래 표

| 종류 | 1줄 | 2줄 메타 |
|------|-----|----------|
| `project` | `ChatPanel.tsx` | `src/renderer/features/chat` (폴더, 앞쪽 생략) |
| `selection` | `ChatPanel.tsx` | `120–148줄 · 29줄` / 큰 선택은 `120–900줄 · 위치만 보냄` |
| `file` | `spec.pdf` | `PDF · 2.3MB · 프로젝트 밖` |
| `rejected` | `huge.mov` | 거부 이유 (`danger`), 카드 테두리 `danger` |
| 보고 있는 파일 | `append-part.mts` | `보고 있는 파일 · 함께 보냄` / `· 보내지 않음` |

**트레이 배치**
- 이미지 타일 묶음이 먼저, 이어서 카드. `flex-wrap`, **최대 2줄**. 넘치면 마지막 자리에 `+N` 카드 → 누르면 트레이를 펼침(입력창 `max-h` 안에서 스크롤).
- 트레이와 입력 사이 1px `separator` (첨부가 있을 때만).
- 첨부 수·총 크기 요약은 트레이를 펼쳤을 때만 상단에 `첨부 5개 · 6.1MB`.

**보고 있는 파일 토글 (P1이지만 같은 PR 권장)**
- 취소선 제거. 켬 = 일반 카드 + `watching` 아이콘, 끔 = 카드 전체 `opacity-60` + `watchingOff` 아이콘 + 메타 `보내지 않음`.
- `aria-pressed` 유지, 툴팁 대신 메타 줄이 상태를 말한다.

### 4.2 [P0] 보낸 메시지에 첨부 표시

```
                                   ┌──────┐ ┌──────┐ ┌───────────────────┐
                                   │ 🖼   │ │ 🖼   │ │ ⌗ ChatPanel.tsx   │  ← 첨부 줄 (X 없음, 누르면 미리보기)
                                   └──────┘ └──────┘ │   120–148줄        │
                                                     └───────────────────┘
                                   ┌──────────────────────────────────────┐
                                   │ 이 스크롤 버그 고쳐줘                  │  ← 말풍선: 사용자가 쓴 글만
                                   └──────────────────────────────────────┘
```

- **턴에 구조화 메타 저장**: `local.sent` 액션에 `attachments: SentAttachment[]` 추가. 말풍선 텍스트는 `toUserMessage` 결과가 아니라 **사용자가 입력한 `text`** 만.
  - `SentAttachment` = 화면용 요약 (`kind`, `name`, `path?`, `meta`, `thumbnail?`). 이미지 원본 base64는 저장하지 않고 **축소본만**(메모리).
- 첨부 줄은 4.1의 타일·카드를 **읽기 전용 모드**(`mode="sent"`)로 재사용. X 없음, 누르면 미리보기(4.4), 프로젝트 파일 카드는 ⌘클릭으로 에디터에서 열기.
- 되감기·수정(`MessageEditor`): 수정 시 첨부는 유지된다는 안내만 먼저(첨부 편집은 범위 밖).
- **이어가기(JSONL 복원) 턴**: SDK 기록의 user 메시지에는 직렬화된 본문만 있다. `@경로` 줄과 선택 영역 펜스를 파싱해 첨부 카드로 되돌리는 순수 함수(`parseSentBody`)를 두거나, 복원 턴은 지금처럼 텍스트로 둔다 → **결정 필요 D3**.

### 4.3 [P1] 브레이크아웃 열 (넓은 패널 활용)

스크롤 영역을 단일 `max-w` 박스에서 **이름 붙은 그리드 열**로 바꾼다.

```
| gutter |      wide (≤ 1040px)                         | gutter |
|        |   | prose (≤ 760px)                       |   |        |
|        |   | 사용자 말풍선 · 산문 · 도구 한 줄         |   |        |
|        | 코드 카드 · diff · 표 · 이미지 결과 (wide) ──────── |        |
```

```css
/* 채팅 스크롤 영역: 산문 열 + 넓은 열 */
.chat-grid {
  container-type: inline-size;
  display: grid;
  grid-template-columns:
    [full-start] minmax(var(--inset-content), 1fr)
    [wide-start] minmax(0, calc((var(--content-wide) - var(--content-max)) / 2))
    [prose-start] min(100% - 2 * var(--inset-content), var(--content-max)) [prose-end]
    minmax(0, calc((var(--content-wide) - var(--content-max)) / 2)) [wide-end]
    minmax(var(--inset-content), 1fr) [full-end];
}
.chat-grid > * { grid-column: prose; }
.chat-grid > [data-breakout] { grid-column: wide; }
```

- 넓은 열 대상: `CodeBlock`, diff 카드(`TurnChangeSummary`의 펼침), 마크다운 표, 이미지 결과. 산문·말풍선·도구 한 줄은 그대로 `prose`.
- 패널이 좁으면(`@container (width < 900px)`) 두 열이 같아져 지금과 동일.
- **가상 스크롤 주의**: `ChatPanel`은 턴을 `absolute` + `translateY`로 배치한다. 그리드는 **턴 안쪽**(`AssistantTurn` 루트)에 걸고, 바깥 래퍼의 `max-w-content-max`를 `max-w-(--content-wide)`로 넓힌다. 턴 높이 측정(`measureElement`)은 영향 없음.
- **입력창 폭**: 산문 열(760px)과 맞춘다. 입력창이 넓어지면 줄이 길어져 긴 프롬프트 작성이 오히려 불편하다. 대신 4.1로 트레이 밀도를 높인다.

### 4.4 [P1] 첨부 미리보기 시트

- 타일·카드 클릭, 또는 트레이에 포커스가 있을 때 **Space** → 미리보기 시트(`--sheet-w` 520px보다 넓은 `--preview-w` 720px, 최대 `80vh`).
  - 이미지: 원본 비율, 크기·해상도 메타, ←/→로 이전·다음 이미지.
  - 선택 영역: `CodeBlock`과 같은 구문 강조 + 실제 줄 번호(`startLine`부터).
  - 프로젝트 파일: 앞 200줄 읽기 전용 미리보기 + "에디터에서 열기".
  - 외부 파일: 메타 + "Finder에서 보기"(`fs.reveal` IPC 재사용).
- Esc 닫기, 포커스는 연 요소로 복귀. 기존 툴팁(8줄 문자열)은 **경로 전체** 표시용으로만 남긴다.

### 4.5 [P2] 큰 붙여넣기 → 텍스트 첨부

- `onPaste`에서 텍스트가 **2,000자 또는 40줄 이상**이면 확인 없이 `kind: "pasted"` 첨부로 바꾸고 입력창엔 넣지 않는다. 카드 메타 `붙여넣은 텍스트 · 132줄`. 미리보기에서 "입력창에 펼치기"로 되돌릴 수 있다.
- 전송 시 본문 끝에 펜스로 붙임(선택 영역과 같은 경로). 임계값은 `attachment.mts` 상수.

### 4.6 [P2] 대화 너비 설정

- 설정 → 화면: `대화 너비` = `기본(760)` · `넓게(960)` · `꽉 채움`. `--content-max`만 바꾼다(넓은 열은 `max(--content-max, --content-wide)`).
- 레퍼런스: Notion의 "전체 너비" 토글처럼 문서 단위가 아닌 앱 전역 선호. `stores/layout.mts`에 영속.

---

## 5. 토큰 변경안

| 토큰 | 현재 | 제안 | 용도 |
|------|------|------|------|
| `--attachment-chip-max` | 240px | (삭제 → 아래 두 토큰) | |
| `--attachment-tile` | — | 64px | 이미지 타일 |
| `--attachment-card-h` | — | 44px | 파일 카드 높이 |
| `--attachment-card-min` / `-max` | — | 180px / 280px | 파일 카드 폭 |
| `--attachment-tray-max-h` | — | 120px | 트레이 2줄 상한 (넘치면 `+N`) |
| `--content-wide` | — | 1040px | 브레이크아웃 열 |
| `--preview-w` | — | 720px | 미리보기 시트 |
| 카드 글자 | `text-caption` 11px | 이름 `text-callout` 12px · 메타 `text-caption` 11px | |

---

## 6. 구현 메모

| 파일 | 변경 |
|------|------|
| `src/shared/domain/attachment.mts` | 순수 함수 `attachmentMeta(attachment) → { title, detail }`, `toSentAttachment()` 추가. (P2) `kind: "pasted"` |
| `src/renderer/features/composer/AttachmentChips.tsx` | → `AttachmentTray.tsx`로 이름 변경, `AttachmentTile` · `AttachmentCard` 분리, `mode: "draft" \| "sent"` |
| `src/renderer/features/composer/use-attachments.mts` | 이미지 추가 시 축소본 blob URL 생성·해제 |
| `src/renderer/features/composer/Composer.tsx` | 트레이 배치, 구분선, Space 미리보기 |
| `src/renderer/features/chat/use-chat-controller.mts` | `local.sent`에 사용자 원문 `text` + `attachments` 전달 (전송 본문과 분리) |
| `src/renderer/stores/chat.mts` | 턴 타입에 `userAttachments` 추가, 리듀서 |
| `src/renderer/features/chat/AssistantTurn.tsx` | `UserMessage` 위 첨부 줄 |
| `src/renderer/features/chat/ChatPanel.tsx`, `CodeBlock.tsx`, `Markdown.tsx` | (P1) 브레이크아웃 그리드, `data-breakout` |
| `src/renderer/styles/tokens.css` | 5절 토큰 |

코딩 규칙: 화살표 함수, 반복문 대신 고차 함수, 메타 계산은 컴포넌트 밖 순수 함수로(단위 테스트 대상).

---

## 7. 수용 기준

- [ ] 이미지 첨부 시 64px 타일로 보이고, 같은 화면에서 어떤 이미지인지 구분된다.
- [ ] 선택 영역 카드에 파일 이름과 줄 범위·줄 수가 보인다. 큰 선택은 "위치만 보냄"이 카드에 보인다.
- [ ] 거부된 첨부는 툴팁 없이도 이유가 카드에 보인다.
- [ ] 보고 있는 파일을 끄면 취소선 없이 흐려지고 "보내지 않음"이 보인다.
- [ ] 보낸 말풍선에 `@경로` 줄·코드 펜스가 원문으로 찍히지 않고, 같은 첨부가 카드/타일로 보인다.
- [ ] 첨부 8개 이상에서 트레이가 2줄을 넘지 않고 `+N`으로 접힌다.
- [ ] (P1) 패널 폭 1,200px 이상에서 코드 카드는 넓은 열, 산문은 760px 유지. 900px 미만에서는 지금과 같다.
- [ ] (P1) Space · 클릭으로 미리보기, Esc로 닫고 포커스 복귀.
- [ ] 이미지 5장 첨부 후 제거 시 blob URL이 남지 않는다.

### 테스트

- 단위: `attachment.test.mts`에 `attachmentMeta` 종류별, `toSentAttachment`(원본 base64 미포함) 케이스.
- 단위: `chat.test.mts`에 `local.sent` 첨부 메타 저장.
- e2e(작업 끝에 한 번): `e2e/attachments.e2e.mts`에 타일·카드 렌더, 전송 후 말풍선 첨부 줄, `+N` 접힘.

---

## 8. 결정 필요

| # | 질문 | 선택지 | 권장 |
|---|------|--------|------|
| D1 | 트레이가 넘칠 때 | ① 2줄 + `+N` 펼침 ② 한 줄 가로 스크롤 | ① — 데스크톱에서 가로 스크롤은 발견성이 낮음 |
| D2 | 입력창 폭 | ① 산문 열(760) 유지 ② 넓은 열(1040)까지 | ① — 긴 프롬프트 줄 길이 유지 |
| D3 | 이어가기(JSONL) 턴의 첨부 | ① 본문 파싱해 카드로 복원 ② 텍스트 그대로 | ② 먼저, ①은 후속 |
| D4 | 보낸 이미지 썸네일 보관 | ① 축소본 data URL을 턴에 저장 ② 업로드 폴더 파일 경로만 | ① — 단순, 128px JPEG면 장당 수 KB |
| D5 | 대화 너비 설정 노출 | ① P2로 추가 ② 브레이크아웃만으로 충분하면 생략 | 브레이크아웃 적용 후 판단 |

---

## 9. 우선순위 · 작업 묶음

| PR | 범위 | 크기 |
|----|------|------|
| A | 4.1 트레이 + 보고 있는 파일 토글 + 토큰 + blob 썸네일 | M |
| B | 4.2 보낸 메시지 첨부 (턴 메타, 말풍선 원문 분리) | M |
| C | 4.3 브레이크아웃 열 + 4.4 미리보기 시트 | M |
| D | 4.5 큰 붙여넣기 · 4.6 대화 너비 설정 | S |

A → B 순서가 중요하다(B가 A의 타일·카드를 `sent` 모드로 재사용).

---

## 출처

- [Baymard Institute — Readability: The Optimal Line Length](https://baymard.com/blog/line-length-readability)
- [Oregon State — Line width in digital typography for accessibility](https://blogs.oregonstate.edu/calverta/line-width-in-digital-typography-for-accessibility-and-comprehension/)
- [UXPin — Optimal Line Length for Readability](https://www.uxpin.com/studio/blog/optimal-line-length-for-readability/)
- [Anthropic Support — Uploading files to Claude](https://support.claude.com/en/articles/8241126-uploading-files-to-claude-ai)
- [Simon Willison — Claude.ai pasted file editor (2026-06-02)](https://simonwillison.net/2026/Jun/2/pasted-file-editor/)
- [Cursor Docs — Prompting / attaching images](https://cursor.com/docs/agent/prompting)
- [Cursor Docs — @ Mentions](https://cursor.com/docs/context/mentions)
- [Cursor Forum — Composer doesn't keep files in context (pill 투명성)](https://forum.cursor.com/t/cursor-composer-and-chat-doesnt-keep-files-in-context/49610)
- [Cursor Forum — Images as inline file tokens 제안](https://forum.cursor.com/t/suggestion-allow-dragging-images-as-inline-file-tokens-like-files-instead-of-forcing-them-as-vision-input/164609)
- [VS Code Docs — Manage context for AI](https://code.visualstudio.com/docs/copilot/chat/copilot-chat-context)
- [GitHub Changelog — Copilot Chat vision input (2025-03-05)](https://github.blog/changelog/2025-03-05-copilot-chat-users-can-now-use-the-vision-input-in-vs-code-and-visual-studio-public-preview/)
- [Zed Docs — Agent Panel](https://zed.dev/docs/ai/agent-panel.html)
- [Zed commit — Animate loading context creases](https://git.secluded.site/zed/commit/19764794b77c08e828fd7170c7539a9ca9c2b3de)
- [Stream Chat — Attachment previews in message composer](https://getstream.io/chat/docs/sdk/react/guides/message-composer/attachment-previews.md)
- [HeroUI Pro — Chat Attachment](https://heroui.pro/docs/react/components/chat-attachment)
- [MUI X Chat — Files and images](https://mui.com/x/react-chat/display/message-parts/files-and-images/)
- 내부: [UX-RESEARCH-2026-09.md](UX-RESEARCH-2026-09.md) (3레인 위계 · `text-chat` 미사용 지적)
