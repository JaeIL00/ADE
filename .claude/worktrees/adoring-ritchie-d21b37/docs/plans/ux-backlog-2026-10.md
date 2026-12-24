# UX 백로그 구현 계획 (7항목)

- 작성일: 2026-10-15
- 상태: 계획. 코드 변경 없음.
- 범위: 아래 7항목. 각 항목은 **현재 구조 → 변경 방향 → 주요 파일 → 테스트 → 결정 필요** 순서로 적는다. 모든 변경 코드를 적지 않고, 개발자가 시작 지점과 설계 결정을 알 수 있을 정도만 적는다.

| # | 항목 | 크기 | 우선순위 |
|---|---|---|---|
| 1 | 변경사항 파일 목록 tree 보기 | M | 3 |
| 2 | 코드 검색 결과 우클릭 (경로 복사·Finder) | S | 2 |
| 3 | 보고 있는 파일·선택 코드를 프롬프트에 추가 | M | 2 (파일 부분은 작업 중) |
| 4 | 응답 중 자동 스크롤: 바닥일 때만 따라가기 | S | **1 (버그)** |
| 5 | bash UI 끝까지 자동 스크롤 안 됨 | S | **1 (버그)** |
| 6 | 집중 모드 (도구·bash UI 축소) | M | 3 |
| 7 | Claude가 만든 HTML을 기본 브라우저로 열기 | S~M | 2 |

4·5는 원인이 같은 곳(`ChatPanel`의 따라가기 로직)이라 **한 PR로 묶는다.**

---

## 1. 변경사항 파일 목록 tree 구조로 보기

### 현재 구조

- `src/renderer/features/git/GitPanel.tsx`: Merge Changes · Staged · Changes 세 섹션을 `Disclosure` + 평면 `<ul>`로 그림.
- `src/renderer/features/git/git-model.mts`: `splitGitFiles()`가 `GitFileRow { path, origPath?, name, dir, badge }[]` 세 목록을 만듦.
- `src/renderer/features/git/GitFileRow.tsx`: 행 하나 (이름 + 폴더 + 배지 + hover 동작).
- **재사용 가능한 트리 로직이 이미 있음**: `src/renderer/features/search/search-tree.mts`의 `buildLevel`·`compact`(한 자식 폴더 사슬 합치기)·`flattenSearchTree`·`allNodeKeys`. 다만 `CodeSearchFile`에 묶여 있음.

### 변경 방향

1. **트리 빌더를 제네릭으로 분리**
   - `src/renderer/lib/path-tree.mts` (신규): `buildPathTree<T>(items, pathOf: (t: T) => string)` → `PathTreeNode<T>` (dir: `path, name, count, children` / leaf: `path, name, value: T`), `compact` 포함.
   - `flattenPathTree(nodes, collapsed, depth)` → 화면 행. leaf의 하위 행(검색의 match 줄)은 호출 측에서 붙이도록 콜백 또는 search 쪽에서 래핑.
   - `search-tree.mts`는 이 모듈을 쓰도록 리팩터링 (기존 `search-tree.test.mts` 그대로 통과해야 함).
2. **보기 모드 토글**
   - GitPanel 헤더에 `IconButton` (목록 ↔ 트리). 아이콘은 `theme/icons.tsx`에 `listView`/`treeView` 개념 추가.
   - 상태는 UI 선호이므로 `stores/layout.mts`(이미 영속화되는 레이아웃 스토어)에 `gitViewMode: "list" | "tree"` 추가. 접힘 상태(`collapsed: Set<string>`)는 섹션별 키(`s:`, `c:`, `m:` 접두)로 GitPanel 로컬 state.
3. **트리 렌더링**
   - 섹션마다 `buildPathTree(lists.staged, (r) => r.path)` → `flattenPathTree`.
   - 폴더 행: 들여쓰기 + 폴더 아이콘 + 이름 + 개수. hover 동작으로 **폴더 단위 stage/unstage/변경 취소** (폴더 하위 leaf 경로들을 기존 `git.stage(paths)`에 그대로 넘기면 됨).
   - 파일 행: `GitFileRow`에 `depth?: number` prop 추가, 트리 모드에서는 `row.dir` 표시 생략.
   - rename(`origPath`)은 새 경로 기준으로 트리에 배치.
4. 변경이 많은 저장소: Git 패널은 가상화가 없음(성능 계획 P3에서 보류). 트리 모드도 같은 상한(`omitted`)을 따르므로 추가 대응은 하지 않는다.

### 주요 파일

- `src/renderer/lib/path-tree.mts` (신규), `src/renderer/features/search/search-tree.mts`
- `src/renderer/features/git/GitPanel.tsx`, `GitFileRow.tsx`
- `src/renderer/stores/layout.mts`

### 테스트

- `path-tree.test.mts`: 폴더 먼저·이름순 정렬, compact 폴더, count 합산, 접힘 시 자식 제외.
- 기존 `search-tree.test.mts` 회귀 없음.
- e2e(`e2e/git*.e2e.mts`에 추가): 트리 토글 → 폴더 행 표시 → 폴더 stage.

### 결정 필요

- 트리 모드에서 폴더 행 클릭 동작: 접기만 (권장) vs 폴더 하위 diff 일괄 열기.

---

## 2. 코드 검색 결과 우클릭: 경로 복사·Finder 열기

### 현재 구조

- `src/renderer/features/search/SearchPanel.tsx`의 `ResultRow`: `onClick`만 있음. props는 `client`, `onOpenMatch`뿐이라 `root`가 없음.
- 탐색기에 같은 기능이 완성되어 있음:
  - 네이티브 메뉴: `window.ade.invoke("contextMenu.popup", { items })` (`src/main/file-actions.mts`의 `popupContextMenu`).
  - Finder: `fs.reveal` IPC, 경로 복사: `clipboard.writeText` IPC (`src/main/ipc.mts`).
  - 렌더러 동작: `src/renderer/features/explorer/use-file-actions.mts`의 `reveal`, `copyPath` (+ `file-ops.mts`의 `absolutePathOf`).

### 변경 방향

1. **경로 동작 훅 분리**: `use-file-actions.mts`에서 `reveal`·`copyPath`만 떼어 `src/renderer/features/explorer/use-path-actions.mts`(신규)로. 의존성은 `root`, `showError`, `notify`뿐. 탐색기는 이 훅을 감싸 쓰도록 변경.
2. **메뉴 항목 순수 함수**: `search-tree.mts`(또는 `search-menu.mts`)에 `searchMenuItems(row)`:
   - 공통: `Finder에서 보기`, `경로 복사`, `상대 경로 복사`
   - match 행: `경로:줄 복사` 추가 (`src/a.ts:42`)
   - dir 행: `SearchRow`의 dir 변형에 **`path` 필드가 없으므로 추가** (트리 노드에는 있음, flatten 시 누락).
3. `ResultRow`에 `onContextMenu` → `preventDefault` → 포커스 이동 → 메뉴 띄우고 고른 id 실행 (탐색기 `ExplorerPanel.openContextMenu`와 같은 패턴).
4. `SearchPanel` props에 `root`, `showError`, `notify` 추가 (`Workspace.tsx`에서 전달). 가능하면 같은 메뉴를 Git 패널 행에도 붙일 수 있게 훅을 일반화해 둔다(이번 범위는 아님).

### 주요 파일

- `src/renderer/features/search/SearchPanel.tsx`, `search-tree.mts`
- `src/renderer/features/explorer/use-file-actions.mts`, `use-path-actions.mts` (신규)
- `src/renderer/app/Workspace.tsx`

### 테스트

- `searchMenuItems` 단위 테스트 (행 종류별 항목 id).
- e2e: 검색 → 결과 우클릭 → 경로 복사 → 클립보드 확인 (탐색기 e2e의 메뉴 모킹 방식 재사용).

---

## 3. 현재 보고 있는 파일·선택 코드를 프롬프트에 추가

### 현재 상태 (작업 중, 미커밋)

"보고 있는 파일"은 이미 구현 중이다.

- `src/renderer/features/composer/use-active-file.mts`: 에디터 활성 탭 경로 + 켜기/끄기.
- `src/shared/domain/attachment.mts`의 `withActiveFile()`: 전송 시 `@경로`를 첨부 맨 앞에 합침 (이미 첨부했거나, 본문에 `@경로`가 있거나, `/` 스킬 명령이면 생략).
- `AttachmentChips.tsx`의 `ActiveFileChip`, `Composer.tsx`·`Workspace.tsx` 연결, 단위/e2e 테스트 추가됨.

→ 이 변경을 먼저 마무리·커밋하고, 아래 **선택 코드**를 이어서 한다.

### 선택 코드: 변경 방향

자동 첨부(활성 파일처럼 따라가기)는 사용자가 의도하지 않은 코드가 들어가기 쉬우므로 **명시적 추가**를 권장한다.

1. **도메인**: `Attachment` 유니온에 선택 영역 추가
   ```ts
   | { readonly kind: "selection"; readonly id: string; readonly path: string;
       readonly startLine: number; readonly endLine: number; readonly text: string }
   ```
   - `toUserMessage()`: 본문 끝에 `` `path:start-end` `` 제목 + 펜스 코드 블록(언어는 확장자로)으로 덧붙임.
   - 크기 상한(예: 400줄 또는 20KB). 넘으면 코드 없이 `@path` + 줄 범위만 넣고 칩에 경고 툴팁.
   - `withActiveFile()`: 같은 파일의 selection이 있으면 활성 파일 칩은 중복이므로 생략할지 결정(아래 결정 필요).
2. **에디터 → 선택 영역 읽기**
   - `src/renderer/features/editor/use-cursor-line.mts`와 같은 패턴으로 `use-selection.mts` 신규: `editor.onDidChangeCursorSelection` → 에디터 스토어에 `selection: { path, startLine, endLine } | null` (빈 선택이면 null). 텍스트는 스토어에 넣지 않고 **추가하는 순간** `model.getValueInRange()`로 읽음 (스토어 갱신 비용 최소화).
   - 텍스트를 읽으려면 에디터 인스턴스 접근이 필요: `MonacoEditor.tsx`에서 `editor.addAction({ id: "ade.addSelectionToChat", label: "선택 영역을 대화에 추가", contextMenuGroupId: "navigation", keybindings: [...] })`로 에디터 안에서 처리하는 것이 가장 단순.
3. **추가 트리거**
   - 에디터 우클릭 메뉴 "선택 영역을 대화에 추가" (위 `addAction`).
   - ⌘L (`chat.focusComposer`, `src/shared/shortcuts.mts`): 메뉴 accelerator가 먼저 받으므로 `Composer.tsx:118`의 `menu.command` 처리에서 "에디터에 선택이 있으면 선택 첨부 후 포커스"로 확장 (Cursor·VS Code Copilot과 같은 동작).
   - 추가는 `use-attachments.mts`에 `addSelection(...)`을 두고, 렌더러 이벤트(예: 에디터 스토어의 1회성 요청 큐 또는 `CustomEvent`)로 Composer 쪽에 전달.
4. **칩**: `AttachmentChips.tsx`의 `Chip`에 selection 라벨 `@a.ts:10-24`, 툴팁에 코드 앞부분 미리보기.

### 주요 파일

- `src/shared/domain/attachment.mts` (+ `attachment.test.mts`)
- `src/renderer/features/editor/MonacoEditor.tsx`, `use-selection.mts` (신규), `src/renderer/stores/editor.mts`
- `src/renderer/features/composer/use-attachments.mts`, `AttachmentChips.tsx`, `Composer.tsx`

### 테스트

- `toUserMessage` selection 직렬화, 상한 초과 시 대체 문구, 중복 규칙.
- e2e: 파일 열기 → 범위 선택 → ⌘L → 칩 표시 → 전송된 메시지 본문 확인 (fake agent).

### 결정 필요

- 선택 영역을 **명시적 추가만** 할지(권장), 활성 파일처럼 **자동 첨부**도 할지.
- 같은 파일 selection이 있을 때 활성 파일 `@경로`를 함께 보낼지.
- diff 탭(Monaco diff editor)에서의 선택도 지원할지 — 1차는 일반 에디터만 권장.

---

## 4·5. 채팅 자동 스크롤 (한 PR)

> 4: 응답 중 바닥이면 따라가고, 바닥이 아니면 따라가지 않기
> 5: bash UI가 끝까지 자동 스크롤되지 않음

### 현재 구조와 원인

`src/renderer/features/chat/ChatPanel.tsx`:

```ts
const contentKey = `${turns.length}:${last?.items.length}:${블록 텍스트 길이 합}`;
useEffect(() => {
  atBottom && virtualizer.scrollToIndex(turns.length - 1, { align: "end" });
}, [contentKey, atBottom, ...]);
const onScroll = () => setAtBottom(남은 거리 < 48px);
```

**원인 A (항목 5)**: `contentKey`가 블록 텍스트와 항목 수만 본다. 다음은 높이가 늘어도 키가 그대로라 따라가지 않는다.
- 도구 **결과 도착** (`turn.tools[id].result` — bash 출력이 이때 붙음)
- ToolCard "전체 보기" 펼침, 서브에이전트 하위 줄 추가, TurnChangeSummary 통계 로드, ThinkingBlock 등
- 결과적으로 bash 카드가 나타난 뒤 출력이 붙으면 카드 아래쪽이 화면 밖에 남는다.

**원인 B (항목 4)**: `atBottom`이 "사용자 의도"가 아니라 "현재 위치"로만 정해진다.
- 프로그램이 일으킨 스크롤(`scrollToIndex`, TanStack Virtual의 측정 보정)과 사용자 스크롤을 구분하지 못함.
- 사용자가 조금 올려도(48px 이내) 여전히 바닥으로 판정되어 끌려 내려감.
- `scrollToIndex`는 동적 높이에서 측정이 안정될 때까지 여러 프레임 재시도하므로, 그 사이 사용자가 올린 스크롤을 덮어씀.
- 위 두 가설은 아래 재현 절차로 먼저 확인한다.

### 변경 방향

1. **따라가기 로직을 훅으로 분리**: `src/renderer/features/chat/use-follow-scroll.mts` (신규)
   - 상태: `following` (ref + 버튼 표시용 state).
   - **해제는 사용자 의도로만**: 스크롤 컨테이너의 `wheel`(deltaY < 0), `keydown`(PageUp·ArrowUp·Home·⇧Space), `pointerdown`(스크롤바 드래그), `touchmove` 직후 바닥이 아니면 `following = false`.
   - **재개는 위치로**: `scroll` 이벤트에서 바닥 근처(임계값 이내)에 도달하면 `following = true`. `scroll` 핸들러는 절대 `false`로 바꾸지 않는다 → 프로그램 스크롤과의 경쟁이 사라짐.
   - "최신으로" 버튼: `following = true` + 바닥으로 이동.
   - 판단 로직은 순수 함수 `nextFollow(state, event)`로 두고 단위 테스트.
2. **따라가는 트리거를 높이 변화로**
   - `contentKey` 대신 `virtualizer.getTotalSize()`를 의존성으로 사용 (TanStack이 `measureElement`의 ResizeObserver로 항목 높이 변화를 이미 감지하므로 도구 결과·펼침·요약 카드 모두 포함됨).
   - 이동은 `scrollToIndex` 대신 `el.scrollTop = el.scrollHeight` (측정 재시도 루프 없음, 한 번에 바닥). 필요하면 `requestAnimationFrame` 한 번 뒤 재확인.
3. **측정 보정과의 충돌**: 따라가지 않는 중에 위쪽 턴 높이가 바뀌면 TanStack의 `shouldAdjustScrollPositionOnItemSizeChange` 기본 동작이 보는 위치를 유지해 준다. 기본값 유지, 회귀만 확인.
4. **(선택) bash 출력 보기 개선**: `ToolCard.tsx`의 `Output`은 **앞 20줄**을 보여준다. 명령 출력은 끝부분(오류·요약)이 중요하므로 bash는 **마지막 20줄 + "앞부분 N줄 더 보기"**로 바꾸는 것을 권장. 결정 필요.

### 재현·검증 절차

- fake agent 시나리오(`src/hosts/agent/fake/scenarios.mts`)에 "긴 텍스트 스트리밍 + 100줄 bash 결과" 시나리오 추가.
- 확인 항목:
  1. 바닥에서 시작 → bash 결과 도착 후 카드 하단까지 보임 (5)
  2. 스트리밍 중 휠로 한 칸 올림 → 이후 `scrollTop` 변하지 않음, "최신으로" 버튼 표시 (4)
  3. 다시 바닥까지 내림 → 따라가기 재개
  4. "최신으로" 클릭 → 바닥 + 따라가기 재개

### 주요 파일

- `src/renderer/features/chat/ChatPanel.tsx`, `use-follow-scroll.mts` (신규)
- `src/renderer/features/chat/ToolCard.tsx` (선택 사항 4)
- `src/hosts/agent/fake/scenarios.mts`

### 테스트

- `nextFollow` 단위 테스트 (사용자 위로 스크롤 → 해제, 프로그램 스크롤 → 유지, 바닥 도달 → 재개).
- e2e 위 4개 시나리오 (`e2e/chat-scroll.e2e.mts` 신규). e2e는 작업 마지막에 한 번 실행.

---

## 6. 집중 모드: 도구·bash UI 축소, AI 응답에 집중

### 현재 구조

- `src/renderer/features/chat/tool-groups.mts`: `renderItems()`(연속 조회 3개 이상은 한 줄), `toLanes()`(연속 도구 → 활동 레인 하나).
- `src/renderer/features/chat/AssistantTurn.tsx`: 레인별로 `ToolCard`/`ToolLine`/`ThinkingBlock`/`Markdown` 렌더.
- **이름 충돌 주의**: `view.focusChat`("대화 집중", `src/shared/shortcuts.mts:31`)이 이미 있고 레이아웃(패널 최대화) 동작이다. 새 기능은 **"간결히 보기"** 등 다른 이름과 id(`chat.compactView`)를 쓴다.

### 변경 방향

1. **상태**: `stores/appearance.mts`(또는 `layout.mts`)에 `chatCompact: boolean` 추가, 영속화. 토글 액션 `toggleChatCompact`.
2. **레인 요약 순수 함수**: `tool-groups.mts`에 `summarizeLane(entries, tools)` → `{ total, byKind: { bash, edit, read, ... }, failed, running }`.
3. **렌더링 규칙 (간결히 보기 켜짐)**
   - 활동 레인 → 한 줄 `ActivitySummary`: "도구 12개 · 명령 3 · 편집 2 ▸" (클릭하면 그 레인만 펼침, 로컬 state).
   - 진행 중인 레인: 요약 줄 + **마지막 도구 한 줄**(spinner)만 표시해 진행감 유지.
   - **항상 보이는 것**: 실패한 도구 줄, 승인 대기 안내, R3 도구, `TurnChangeSummary`, 오류·중단 표시.
   - `ThinkingBlock`: 접힌 한 줄로.
   - 본문 `Markdown`은 그대로.
4. **토글 위치**: `src/renderer/features/composer/ConfigBar.tsx`에 아이콘 토글 + `shared/shortcuts.mts`에 `chat.compactView` 등록(메뉴·커맨드 팔레트 자동 노출, 아이콘은 `palette/command-icons.mts`). 단축키 후보는 기존 키와 충돌 검사 후 결정.
5. 성능: `AssistantTurn`은 `memo`라 토글 시 전 턴이 다시 그려지지만 1회성이므로 허용. 스트리밍 중 재계산을 늘리지 않도록 요약은 `useMemo([entries, tools])`.
6. 레인 높이가 크게 바뀌므로 4·5의 따라가기 훅과 함께 확인.

### 주요 파일

- `src/renderer/features/chat/tool-groups.mts`, `AssistantTurn.tsx`, `ActivitySummary.tsx` (신규)
- `src/renderer/stores/appearance.mts`, `src/shared/shortcuts.mts`, `src/renderer/features/composer/ConfigBar.tsx`

### 테스트

- `summarizeLane` 단위 테스트 (종류별 집계, 실패·진행 중).
- 컴포넌트 테스트: 간결히 보기에서 실패 도구·승인 안내는 보이고 일반 ToolCard는 숨김.
- e2e: 토글 → 요약 줄 → 펼치기.

### 결정 필요

- 기본값 꺼짐(권장) vs 켜짐.
- 서브에이전트(`task`) 카드도 요약에 포함할지.

---

## 7. Claude가 만든 HTML을 기본 브라우저로 열기

### 현재 구조

- 링크: `src/renderer/features/chat/Markdown.tsx`의 `a`는 `target="_blank"`, Main의 `setWindowOpenHandler`(`src/main/security.mts`)가 **https만** `shell.openExternal`. 상대 경로·`file://` 링크는 아무 일도 안 일어나거나 `will-navigate`에서 막힘. → (2026-10 design-polish DF·DG) 루프백 http는 브라우저로, 프로젝트 파일 링크는 편집기에서 그 줄로.
- Write/Edit 도구: `src/shared/domain/tool.mts`의 `{ kind: "write" | "edit", path }` (path는 **절대 경로**).
- Main 경로 검증: `src/main/file-actions.mts`의 `resolveProjectPath(knownRoots, root, path)` (프로젝트 밖 차단).

### 변경 방향

1. **Main IPC 추가**: `src/shared/ipc/main.contract.mts`에 `fs.openInBrowser: { root, path(ProjectPath) }`.
   - `src/main/ipc.mts`: `resolveProjectPath`로 검증 → 확장자 `.html`/`.htm`만 허용 → 파일 존재 확인 → `shell.openExternal(pathToFileURL(abs).href)`.
   - 그 외 확장자·프로젝트 밖 경로는 `PATH_OUTSIDE_WORKSPACE`/검증 오류.
   - 참고: macOS에서 `file://`은 `.html`의 **기본 앱**으로 열린다. 대부분 브라우저지만, 사용자가 `.html` 기본 앱을 에디터로 바꿨다면 에디터가 열림. 확실히 브라우저로 열려면 `app.getApplicationInfoForProtocol("https://")`로 기본 브라우저를 찾아 `open -a` 하는 방법이 있음 → 결정 필요.
2. **진입점 (렌더러)**
   - **ToolCard**: Write/Edit 도구가 성공했고 경로가 `.html`이면 헤더 끝에 "브라우저에서 열기" 버튼 (`ToolLine` 옆). 절대 경로 → 프로젝트 경로 변환은 기존 유틸(`claude-changes.mts` 등에서 쓰는 방식) 재사용.
   - **TurnChangeSummary**: `.html` 행에 같은 버튼.
   - **Markdown 링크**: `a`의 `href`가 http(s)가 아니고 `.html`로 끝나면(상대 경로·`file://`·절대 경로) `onClick` 가로채서 `fs.openInBrowser` 호출. 인라인 코드 `` `out/index.html` ``은 1차 범위 밖.
3. 공통 훅 `useOpenInBrowser(root, showError)`를 두고 세 진입점이 공유.

### 주요 파일

- `src/shared/ipc/main.contract.mts`, `src/main/ipc.mts` (+ `ipc.test.mts`)
- `src/renderer/features/chat/ToolCard.tsx`, `TurnChangeSummary.tsx`, `Markdown.tsx`

### 테스트

- `ipc.test.mts`: 프로젝트 밖 경로 거부, `.html` 외 확장자 거부, 정상 경로는 `shell.openExternal` 호출(이미 `shell` 모킹 있음).
- 링크 판별 순수 함수(`htmlLinkTarget(href, root)`) 단위 테스트.
- e2e: fake 시나리오에서 Write `demo.html` → 버튼 클릭 → `openExternal` 호출 확인(Main 모킹).

### 결정 필요

- 기본 앱(`file://` openExternal, 권장·단순) vs 기본 **브라우저** 강제.
- 프로젝트 밖 `.html`(예: `/tmp/report.html`)도 확인 대화상자를 거쳐 열 수 있게 할지.

---

## 진행 순서 제안

1. ✅ **3(파일 부분)** 미커밋 작업 마무리 (typecheck·lint 통과, 커밋 전)
2. ✅ **4·5** 자동 스크롤 (버그, 한 PR) — `use-follow-scroll.mts` + 단위 테스트, e2e `chat-scroll.e2e.mts`, fake 시나리오 "긴 명령". bash 출력 꼬리 보기(선택 사항 4)는 미적용
3. ✅ **2** 검색 우클릭 — `use-path-actions.mts` 분리, `searchMenuItems`·`locationOf` + 단위 테스트, e2e `search.e2e.mts`
4. ✅ **7** HTML 브라우저 열기 — `fs.openInBrowser` IPC(프로젝트 안 .html·.htm, `file://` openExternal), 도구 카드·변경 요약·본문 링크 버튼, `html-preview.mts` + 단위 테스트, e2e `open-in-browser.e2e.mts`
5. ✅ **3(선택 코드)** — 명시적 추가 방식: 에디터 우클릭 "선택 영역을 대화에 추가" + ⌘L(에디터 포커스 중). `selection` 첨부 종류(400줄·20KB 넘으면 위치만), 같은 파일 선택이 있으면 보고 있는 파일 생략, `selection-bridge.mts`로 에디터↔입력창 연결
6. ✅ **1** Git 트리 보기 — `lib/path-tree.mts` 공용 트리 빌더(검색 트리도 이 모듈 사용), `gitTreeRows`, 폴더 행 일괄 stage·unstage·변경 취소. 보기 선호는 앱 설정 `view.gitTree`에 저장(`stores/view-prefs.mts`)
7. ✅ **6** 간결히 보기 — `chat.compactView`(⌘⇧., 메뉴·팔레트), 입력창 설정 바 토글, `CompactLane`(요약 한 줄, 실패·승인 대기·진행 중 도구는 계속 표시, 눌러서 레인 펼침), `summarizeLane` + 단위 테스트, e2e `compact-view.e2e.mts`. 기본값 꺼짐, 설정 `view.chatCompact`에 저장. thinking은 원래 접힌 한 줄이라 그대로 둠

공통: 각 단계마다 `npm run typecheck`·`npm test`, Playwright e2e는 마지막에 한 번.

> 진행 메모: Claude 작업 환경의 샌드박스가 rollup 네이티브 모듈 로드를 막아 `npm test`(vitest)를 실행하지 못함. 완료 표시는 typecheck·eslint·prettier 기준이며, 단위 테스트는 로컬에서 별도 실행 필요.
