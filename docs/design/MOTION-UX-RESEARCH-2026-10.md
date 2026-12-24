# 애니메이션(모션) UX 리서치

- 작성일: 2026-10-22
- 상태: **리서치 완료. 레일은 C안 + A안 적용 (2026-10-22)** — `workspace-rail-enter` 삭제, 레일을 `App`에 하나로 올리고 틀에는 자리(`WorkspaceRailSlot`)만, CSS 앵커 위치로 들어간 틀의 자리에 붙임. 레일 배지 Glow 재시작도 같이 해소. 나머지는 7장 결정 대기
- 계기: 작업 공간 레일에서 작업 공간을 오갈 때마다 레일이 사라졌다 왼쪽에서 다시 밀려 나옴. 거슬리고 불편하다는 피드백
- 범위: `src/renderer` 전체 모션 (CSS `transition`·`@keyframes`, Base UI `data-starting-style`/`data-ending-style`, 표시 지연 타이머). JS 애니메이션 라이브러리·View Transitions·`element.animate`는 쓰지 않음

## 1. 레일 깜빡임: 원인

### 증상

레일에서 다른 작업 공간을 누르면 레일이 한 프레임 비었다가 360ms 동안 왼쪽에서 밀려 들어오며 나타남. 작업 공간을 바꿀 때마다 반복됨.

### 원인 (코드 확인 + 실측)

1. **레일이 작업 공간마다 하나씩 있음.** `WorkspaceRail`은 `Workspace.tsx:654`에서 `AppShell`의 `rail`로 들어가고, `Workspace`는 작업 공간마다 `ScopeFrame`(`App.tsx:59-75`) 안에 따로 마운트됨. 설계(PARALLEL-WORKTREE-UX D3)는 레일을 **층 1(작업 공간 밖)** 으로 정했지만 구현은 층 2 안에 들어가 있음
2. **들어가기 = 틀 바꾸기.** 안 보이는 틀은 `hidden`(`display:none`). 들어가면 지금 틀이 사라지고 다른 틀(과 그 안의 다른 레일)이 보임
3. **`display:none`에서 풀리면 CSS 애니메이션은 처음부터 다시 돎** (CSS Animations 명세). 레일의 `workspace-rail-enter`(`theme.css:616-631`, `translateX(-100%)`·opacity 0 → 1, `--duration-slow` 360ms)가 들어갈 때마다 재생됨
4. 설계 의도는 **"두 번째 작업 공간이 생기는 순간" 한 번만**(PARALLEL-WORKTREE-UX 4.2). 구현은 "그 요소가 보이게 될 때마다"라서 의도와 다름

실측: 이 앱의 Electron(Chrome 156)에서 같은 keyframe을 가진 요소의 부모를 `display:none` → 표시로 바꾸자 애니메이션이 `running`, 13ms 시점, opacity 0.014로 처음부터 다시 시작함 (창 없는 BrowserWindow로 측정).

### 같은 원리로 작업 공간 전환마다 다시 도는 것

| 요소 | 위치 | 모션 | 전환 때 증상 |
| --- | --- | --- | --- |
| 레일 등장 | `WorkspaceRail.tsx:95`, `theme.css:616` | slide + fade 360ms | **이번 불만의 원인** |
| 레일 승인 배지 Approval Glow | `WorkspaceTile.tsx:14` (`data-approval-glow`) | box-shadow 2s × 3회 = 6s | 들어갈 때마다 3회가 처음부터. "남은 횟수를 이어서" 명세(DS 8.3)와 어긋남 |
| 승인 카드 Approval Glow | `ApprovalCard.tsx:292` | 같음 | 대기 중인 작업 공간에 돌아오면 다시 3회 |
| 보관함 개수 깜빡임 | `SessionsPanel.tsx:283-284` | 색 1.24s | 속성이 남아 있어 보일 때마다 재생 |
| 첨부 깜빡임 | `AttachmentTray.tsx:31` | box-shadow 440ms | 같음 |
| Tree Flash | `TreeRow.tsx:264-271` | 배경 1.44s | 깜빡임 시간 안에 돌아오면 다시 |

> 레일 외 층 1 요소(타이틀 바 캡슐, 맥락 색 선, 상태 바)도 작업 공간마다 따로 그려지지만 등장 애니메이션이 없어 내용만 바뀜. 레일만 눈에 띄는 이유.

## 2. 외부 기준

| 출처 | 요지 | 우리에게 |
| --- | --- | --- |
| Apple HIG — Motion | 앱에서는 **자주 일어나는 상호작용에 모션을 더하지 말 것**. 사용자가 애니메이션이 끝나길 기다리게 하지 말 것. 과한 모션은 주의를 흩고 불편감을 줌. Reduce Motion에서는 줄이거나 없앨 것 | 작업 공간 전환(⌃Tab·⌃1~9·레일 클릭)은 하루 수십~수백 번. 전환에 움직임을 붙이면 안 됨 |
| Emil Kowalski (Sonner·Vaul 저자)의 빈도 기준 | 하루 100회+ (단축키·팔레트) = **애니메이션 없음**, 수십 회 (hover·탐색) = 줄이거나 없앰, 가끔 (모달) = 표준 모션 300ms 미만, 드묾 (온보딩) = 꾸며도 됨. 키보드로 연 것은 애니메이션하지 않음 (Raycast 팔레트 예) | 등급표로 채택 (3장) |
| NN/g 응답 시간 | 100ms 안이면 즉각으로 느낌, 단순 피드백은 약 100ms | `--duration-instant` 80ms는 맞음. 360ms는 "기다림"으로 느껴지는 구간 |
| VS Code·Slack·Solo 작업 공간 전환 (제품 관찰, 문서 출처 없음) | 전환은 즉시 바뀌고 움직이지 않음. 레일·사이드바는 그 자리에 그대로 | 우리 설계(D10 "즉시·무확인")도 같음. 구현만 어긋남 |
| CSS Animations 명세 | `display:none`이 되면 애니메이션 취소, 풀리면 재시작 | 숨겨 두는 틀(B안) 안에 **한 번만 도는 모션을 두면 안 됨** |

## 3. 원칙 (DS 8.1 보강안)

1. **빈도로 정한다.**

   | 등급 | 예 | 모션 |
   | --- | --- | --- |
   | 매우 잦음 (100+/일) | 작업 공간 전환, 명령 팔레트·프롬프트 목록(⌘K 등 키보드), 탭 전환, 패널 토글 단축키 | **없음** |
   | 잦음 (수십/일) | hover 카드·메뉴·툴팁, 접기/펼치기, 토스트 | 불투명도만, `--duration-fast` 이하 |
   | 가끔 | 시트·확인 대화상자, 새 작업 공간 만들기 | `--duration-base`(240ms) 이하 |
   | 드묾 | 두 번째 작업 공간이 처음 생김, 온보딩 | `--duration-slow`(360ms)까지 허용 |

2. **"층 1은 움직이지 않는다."** 작업 공간 밖 요소(레일·캡슐·상태 바 요약)는 들어가도 그 자리에 그대로. 바뀌는 것은 내용과 활성 표시뿐
3. **한 번만 도는 모션은 사건에 묶는다, 표시에 묶지 않는다.** "보이기 시작함"이 아니라 "개수가 바뀜·파일이 수정됨" 같은 사건에서만 재생. 끝나면(`animationend`) 속성을 걷어서 다시 보일 때 재생되지 않게
4. **숨겨 두는 틀(ScopeFrame) 안에서는 등장 애니메이션 금지.** 등장 모션이 필요한 요소는 틀 밖(층 1)에 두거나 사건으로 켬
5. **레이아웃 속성(width·height)은 애니메이션하지 않는다.** transform·opacity만. 접기는 높이 전환 대신 즉시 + 내용 fade
6. **나갈 때는 `--ease-exit`, 들어올 때보다 짧게.** 지금은 토큰만 있고 쓰는 곳이 없음

## 4. 앱 전체 모션 판정

### 그대로 둠 (원칙에 맞음)

- hover·눌림 색 전환 80ms (Button·ActivityBar·Tabs·Segmented 등)
- Switch 손잡이 160ms, 꺾쇠 회전 160ms (Disclosure·TreeRow·Git·Search)
- 툴팁 500ms 지연 + 전환 없음, HoverCard 300ms 지연
- 토스트 translateY 8px + opacity 240ms (`Toast.tsx:45`)
- Thinking Pulse·스트리밍 캐럿·스피너 (상태 신호), `DelayedLoading` 500ms (빠른 응답에 깜빡임 방지)
- Tree Flash·reveal-flash·preview sync-flash 1.44s, SavedNotice 2.24s (사건에 묶여 있고 대부분 opacity·배경) — 단 3장 3번(재생 조건)은 손봄
- 전역 동작 줄이기 규칙 (`a11y.css:24-35`, 스피너만 예외)

### 고침

| 우선 | 요소 | 위치 | 지금 | 제안 |
| --- | --- | --- | --- | --- |
| **P0** | 레일 등장 | `WorkspaceRail.tsx:95` | 전환마다 360ms slide | 5장 |
| **P0** | 레일 배지 Approval Glow | `WorkspaceTile.tsx:14` | 전환마다 6s 재시작 | 배지는 정적(색·숫자로 충분). Glow는 승인 카드에만 |
| P1 | 명령 팔레트·프롬프트 목록 | `SpotlightDialog.tsx:44` | scale 0.98 + opacity 240ms spring. 부모가 조건부 렌더(`Workspace.tsx:1036`)라 닫힘 전환은 실제로 안 보임 | 키보드로 여는 표면 → **모션 없음** (Raycast·Linear와 같음). UX-RESEARCH-2026-09 명세 160ms와도 불일치 |
| P1 | 접기/펼치기 | `Disclosure.tsx:52-53` | `transition-all`로 **height** 160ms (생각 블록·작업 목록·Git·문제 등 다수) | `transition-all` 금지. 높이 즉시 + 내용 opacity만, 또는 그대로 즉시 |
| P1 | 시트·확인 대화상자 | `Sheet.tsx:41,49`, `AlertDialog.tsx:52,59` | 배경·본문 360ms | 240ms 이하, 닫힘은 `--ease-exit` 160ms |
| P1 | 깜빡임 재생 조건 | `SessionsPanel.tsx:284`, `AttachmentTray.tsx:31`, `ApprovalCard.tsx:292` | 속성이 남아 다시 보일 때 재생 | 끝나면 속성 제거(3장 3번) |
| P2 | 파일 아이콘 컬러 | `FileIcon.tsx:41`, `theme.css:262-273` | `filter` 240ms(들어옴)/360ms(나감) | 큰 트리에서 filter 페인트 비용. 나감 160ms로 |
| P2 | 작업 공간 진입 캡슐 깜빡임 | `theme.css:598-613` | **죽은 CSS** (`data-entered-flash`를 켜는 코드 없음) | 지울 것 권장. 매우 잦은 동작에 0.6s 깜빡임은 1등급 원칙에 어긋나고, "다른 곳에 왔다"는 맥락 색 선·범위 머리·레일 활성 표시가 이미 정적으로 알림 |
| P2 | 동작 줄이기 = 즉시 | `a11y.css:30` | 이동·크기 전환을 1ms로 | DS 8.3은 "크로스페이드로 바꿈". 문서를 구현에 맞출지(즉시) 정해야 함 |
| P2 | `--ease-exit` 미사용 | `theme.css:59` | 나감도 `ease-standard` | 토스트·시트·메뉴 닫힘에 적용 |

### 문서와 코드 불일치 (정리만)

- DS 8.4 패널 너비 360ms 전환, 슬래시 팔레트 scaleY spring, 보내기↔멈춤·승인→미니 카드 morph: **구현 없음.** 패널 토글은 잦은 동작이라 3장 기준으론 넣지 않는 쪽이 맞음 → 문서에서 빼는 것을 권장
- Thinking Pulse 최저 불투명도: 문서 0.3, 코드 0.45 (`theme.css:71-77`)
- 고정 프롬프트 160ms 크로스페이드(STICKY-PROMPT-RESEARCH): 구현 안 함(그 문서에 이미 기록)

## 5. 레일 고치는 방법 비교

| | A. 레일을 층 1로 올림 (권장) | B. 처음 생길 때만 재생 | C. 등장 애니메이션 제거 |
| --- | --- | --- | --- |
| 방법 | `WorkspaceRail`을 `Workspace`/`AppShell`에서 빼서 `App.tsx`에서 모든 `ScopeFrame` 왼쪽에 **하나만** 그림. 클래스는 B처럼 처음 생길 때만 | 작업 공간 수가 1 → 2가 되는 사건을 전역에서 기억하고, 그 순간 마운트된 레일에만 클래스 | `workspace-rail-enter` 클래스 삭제 |
| 전환 때 깜빡임 | 없음 (요소가 그대로 있음) | 없음 | 없음 |
| 덤 | 레일 스크롤 위치·끌기 상태·hover 카드가 전환 후에도 이어짐. 배지 Glow 재시작도 같이 사라짐. 설계 D3(층 1)와 구조가 일치 | — | — |
| 설계 4.2 "밀려 나옴" | 지킴 | 지킴 | 버림 |
| 비용 | 중: `AppShell` 레이아웃에서 rail 슬롯 제거, 레일 안 동작(설정 열기·새 작업 공간 시트)이 지금 들어간 범위로 가는지 확인, e2e(`layout`·`windows`) 영향 | 소 | 최소 (한 줄) |
| 위험 | 레일이 범위 컨텍스트(`ScopeContext`)를 쓰는 곳이 있으면 지금 들어간 범위로 연결해야 함 | 숨긴 틀 안에 있는 구조는 그대로라 비슷한 버그가 다시 생기기 쉬움 | 처음 등장이 툭 나타남 (드문 사건이라 영향 작음) |

**권장: 당장은 C(한 줄)로 불편을 없애고, 이어서 A.** A가 근본 해결이고 구조를 설계와 맞추지만 손이 가므로, 체감 문제부터 바로 끄는 것이 낫다. A를 할 때 등장 애니메이션을 되살릴지(B 방식)는 그때 정한다.

## 6. 검증 방법 (구현 시)

- e2e: 작업 공간 2개에서 레일 클릭·⌃Tab 전환 직후 `getAnimations()`가 레일에 없어야 함 (투명 모드, 작업 끝에 한 번)
- 단위: 깜빡임 속성이 `animationend` 뒤 제거되는지
- 수동: 동작 줄이기 켜고 끈 상태에서 전환·팔레트·시트

## 7. 결정할 것

1. 레일: C 먼저 → A 순서로 갈지
2. 키보드로 여는 팔레트(⌘K 등)를 모션 없음으로 바꿀지
3. 죽은 진입 깜빡임 CSS와 DS 8.4의 미구현 morph를 문서·코드에서 뺄지
4. 동작 줄이기: "즉시"(지금 구현)와 "크로스페이드"(문서) 중 어느 쪽으로 맞출지

## 출처

- [Apple HIG — Motion](https://developer.apple.com/design/human-interface-guidelines/motion)
- [Emil Kowalski — 빈도에 따른 애니메이션 결정 (요약)](https://instagit.com/emilkowalski/skills/how-frequency-of-use-should-drive-animation-decisions.md)
- [Emil Kowalski — 키보드로 시작한 동작은 애니메이션하지 않기 (요약)](https://instagit.com/emilkowalski/skills/when-to-avoid-animating-keyboard-initiated-actions/)
- [Val Head — How fast should your UI animations be?](https://valhead.com/?p=2978)
- [Mozilla Bug 1151861 — display 복귀 시 CSS 애니메이션 재시작 (명세 해석)](https://bugzilla.mozilla.org/show_bug.cgi?id=1151861)
- [WPT — display:none 해제 시 애니메이션 재시작 테스트](https://arai.searchfox.org/firefox-main/source/testing/web-platform/tests/web-animations/responsive/animation-on-pseudo-to-display-none.html)
