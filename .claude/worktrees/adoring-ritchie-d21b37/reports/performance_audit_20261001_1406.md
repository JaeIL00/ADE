# 성능 감사 보고서 — Claude ADE 전체

- 일시: 2026-10-01
- 범위: `src/` 전체 (main, preload, hosts/{rpc,pty,workspace,agent}, shared, renderer) + 빌드 설정
- 방식: **정적 코드 분석**. 5개 영역을 병렬로 전수 읽기 → 각 후보에 대해 반증 시도 → 상위 항목은 소스에서 재확인.
- 한계: 런타임 프로파일링은 하지 않았다. "확인"은 코드로 확인했다는 뜻이고, 체감 시간(ms)은 측정 전이다. 번들 크기는 기존 `out/` 빌드(10/1 13:57) 기준이다.
- 코드는 수정하지 않았다.
- **검수(2차)**: 모든 P1·P2 항목을 소스와 라이브러리 코드(`node_modules`)에서 다시 대조했고, 3·4·5번은 임시 스크립트로 실제 함수를 실행해 측정했다(Node 22.14, 렌더러가 아님). 검수에서 고친 내용은 맨 아래 "검수 결과"에 정리했다.

표기: 노력 = L(낮음)/M(중간)/H(높음). ✅ = 소스에서 직접 재확인한 항목.

---

## 요약

구조적으로 뜨거운 경로는 이미 잘 방어되어 있다 (토큰 rAF 배칭, 턴 단위 메모·가상화, PTY 16ms 배칭, git status/hunks 단일 실행, watcher 100ms 배칭, Monaco·shiki 지연 로딩, MessagePort 직결).

남은 문제는 네 가지 유형으로 묶인다.

1. **불변 스타일에서 생긴 O(n²)** — `reduce` 안에서 `[...acc, x]` / `{...acc}`를 쓰는 파서·변환기. 입력이 커질 때만 드러난다.
2. **중복·과잉 실행** — 이벤트를 두 번 받거나, 필요 없는 무효화로 git/네트워크 호출이 다시 도는 경우.
3. **메모 경계 부재** — 스트리밍 턴 내부, 에디터 키 입력, Workspace 셸.
4. **초기 로드** — 2.1MB 단일 엔트리 청크, 코드 캐시 없음.

---

## P1 — 먼저 고칠 것 (효과 큼, 대부분 노력 낮음)

### 1. `useHostPing`이 호스트마다 포트를 하나 더 열어 모든 스트림 이벤트가 두 번 전달됨 ✅
- 근거: `src/renderer/useHostPing.mts:19,41-45` (호스트 3개에 각각 `useHostClient`), 실제 연결은 `App.tsx:32`, `Workspace.tsx:112-113`에 따로 있음. 호스트는 붙은 모든 포트에 방송: `src/hosts/rpc/host.mts:16`.
- 영향: `pty.data`, `text.delta`, `fs.changed`, `ts.diagnostics`가 호스트에서 두 번 복제되고 렌더러 메인 스레드에서 두 번 역직렬화된다. 가장 뜨거운 두 스트림(터미널 출력, 채팅 스트리밍)에 비례.
- 권장: 기존 3개 클라이언트로 ping을 보내고 상태를 파생. 별도 연결 제거.
- 노력 L · 크기는 프로파일 필요.

### 2. 스트리밍 중인 턴이 매 프레임 내용 전체를 다시 계산 ✅
- 근거: `AssistantTurn.tsx:151`은 memo지만 자식은 아님. `Markdown.tsx:59-67`(매 렌더 `splitMarkdownBlocks`), `ToolCard.tsx:51,53`(렌더 중 `lineDiff`), `ToolCard.tsx:21`(`split("\n")`), `AssistantTurn.tsx:163`(`renderItems`).
- 영향: 프레임당 비용이 "턴에 이미 쌓인 것 전체"에 비례 → 도구 호출 수십~수백 개짜리 긴 에이전트 턴에서 응답 전체가 이차 비용. 스크롤로 턴이 다시 마운트될 때도 반복.
- 권장: `Markdown`, `ToolCard`, `ThinkingBlock`, `DiffPreview`를 `memo`로 감싸기(props는 이미 참조 안정). `lineDiff`·`renderItems`·`toLanes` 결과는 `useMemo`.
- 노력 L.

### 3. `lineDiff`가 재귀 + 단계마다 배열 복사 ✅
- 근거: `src/renderer/features/chat/line-diff.mts:21-28`(`[row, ...rows]`), `:34-41`(`walk` 재귀, `[...out, …]`).
- 영향: O(L²) 복사. 재귀 깊이가 `a.length + b.length`이고, `Write`는 a가 비어 `MAX_CELLS`(25만) 검사를 약 25만 줄까지 통과한다.
- **측정(검수)**: 실제 `lineDiff("", text)`를 Node에서 실행 — 5,000줄 정상(78ms), **8,000줄부터 `RangeError: Maximum call stack size exceeded`**. 렌더 중 호출되므로 큰 Write 카드가 있는 턴은 렌더가 실패한다. 성능 문제이자 **정확성 버그**. (렌더러의 스택 한계는 Node와 다를 수 있어 임계 줄 수는 달라질 수 있다.)
- 권장: `walk`를 비재귀·선형 누적으로. 2번과 함께 처리.
- 노력 L.

### 4. 에이전트 호스트 프라미스 체인 누수 ✅
- 근거: `src/hosts/agent/claude-service.mts:80-83` — `forEachAsync`가 재귀 호출의 프라미스를 반환해, 반복자가 끝날 때까지 SDK 메시지마다 체인 링크 1개가 남는다. `commit-message.mts:44-58`도 같은 패턴. `includePartialMessages: true`(`sdk-adapter.mts:436`)라 토큰 델타마다 1건.
- **측정(검수에서 재현)**: 같은 함수를 50만 건으로 실행 → 마지막 항목 시점에 GC 후 48.0MB 유지(메시지당 약 96B). 체이닝 없는 펌프는 0.0MB.
- 권장: 체이닝 없는 펌프로 교체 (`iterator.next().then(step)` 형태).
- 노력 L.

### 5. git 파서 O(n²) — status, diff, numstat ✅
- 근거:
  - `src/hosts/workspace/git/status-parser.mts:76-84` — 레코드마다 `{...state, files: [...state.files, …]}`.
  - `src/hosts/workspace/git/diff-parser.mts:33,35` — hunk 안에서 줄마다 `[...acc.current.lines, …]`.
  - `src/hosts/workspace/git/parsers.mts:32,41` — `parseNumstat` 동일 패턴.
- 영향: `git.status`는 거의 모든 `fs.changed` 배치마다 재실행. `--untracked-files=all`(`status.mts:18`)에 상한이 없어 `.gitignore` 없는 폴더(`node_modules` 포함)에서 수만 레코드 → 5만 건이면 약 12억 요소 복사. `git diff -U0`은 파일 전체 재작성 시 하나의 거대 hunk가 된다.
- **측정(검수)**: 실제 파서를 Node에서 실행.

  | 입력 | 시간 |
  |---|---|
  | status 5,000 레코드 | 16ms |
  | status 20,000 레코드 | 413ms |
  | status 50,000 레코드 | 3,562ms |
  | diff 단일 hunk 10,000줄 | 48ms |
  | diff 단일 hunk 20,000줄 | 486ms |
  | diff 단일 hunk 40,000줄 | 2,152ms |

  호스트 이벤트 루프를 그 시간만큼 막는다(동기 파싱).
- 권장: 파서 내부 누적을 선형으로(`flatMap`, 또는 파서 지역 배열). status 결과에 상한 + `truncated` 플래그 검토.
- 노력 L(파서) / M(상한).

### 6. 에디터 키 입력마다 버퍼 전체 읽기 + EditorArea 리렌더 ✅
- 근거: `MonacoEditor.tsx:97-100`(`onChange`에서 `value !== tab.savedText` 비교), `EditorArea.tsx:79`(키마다 `edited` dispatch), `stores/editor.mts:93-96`(`updateTab`이 변화 없어도 새 `tabs` 배열 반환), `EditorArea.tsx:41`(`state.tabs` 구독), `MonacoEditor.tsx:81-90`(인라인 `options` → 매 렌더 `updateOptions`), `use-diagnostics.mts:46-63`(선택자 없는 `subscribe`).
- 영향: 키 입력당 O(파일 크기) (5MB까지 허용) + 에디터 영역 리렌더.
- 권장: 탭이 안 바뀌면 `state` 그대로 반환. dirty는 `getAlternativeVersionId()`로 판정하고 전환 시에만 dispatch. `options`는 모듈 상수로.
- 노력 L.

### 7. 코드 검색: JS 전체 스캔, 취소 없음, 패널 재진입 시 재실행 ✅
- 근거: `src/hosts/workspace/code-search.mts:47-60`(최대 2만 파일을 읽어 줄 단위 스캔), `handlers.mts:189-192`(세대 토큰·중단 없음), `SearchPanel.tsx:159-167`(`staleTime` 없음 → 패널 다시 열 때마다 재검색, 최소 글자 수 없음).
- 영향: 250ms 멈춤마다 전체 스캔이 겹쳐 돌고, 호스트 단일 스레드에서 git status·fs.list·LSP와 경쟁.
- 권장(효과 순): ① `staleTime: Infinity` + 최소 2글자 ② 호스트에 검색 세대 번호, 청크 사이에 확인 후 조기 종료 ③ 줄 분할 전에 버퍼 전체 `indexOf`로 사전 필터 ④ 장기적으로 `git grep`/ripgrep 위임.
- 노력 L(①~③) / M(④).

### 8. `app://` 스킴에 V8 코드 캐시 없음 ✅
- 근거: `src/main/protocol.mts:11-14` — `codeCache: true` 없음.
- 영향: 창을 열 때마다 엔트리(2.1MB)와 Monaco(2.6MB)를 처음부터 컴파일. 설정 파일에 "첫 화면 3초 목표"가 명시되어 있다(`electron.vite.config.mts:52`).
- 권장: `codeCache: true` 추가 후 측정. `protocol.handle` 경유에서도 캐시가 채워지는지는 런타임 확인 필요.
- 노력 L.

---

## P2 — 그다음 (효과 중간)

### 9. `git.changed`가 인덱스 변경과 HEAD/refs 변경을 구분하지 않음 ✅
- 근거: `watcher.mts:64-65`(`.git/index` 포함), `queries/workspace-events.mts:51-57`(status + 전체 hunks + 전체 blame + `prLookup` 무효화), `pr.mts:108-110`(git 3회 + `gh pr view` 네트워크 호출), `use-editor-controller.mts:117-121`(열린 diff 탭 전부 재조회).
- 영향: 파일 10개를 하나씩 stage하면 네트워크 CLI 10회 + blame 10회 + diff 탭 재조회. stage는 PR도 blame도 바꾸지 않는다.
- 권장: 이벤트에 `{head, index, refs}` 구분을 싣고, PR·blame은 head/refs일 때만 무효화. `pr.lookup`에 coalesced runner.
- 노력 L~M.

### 10. 새 `git.blame`이 coalesced runner를 거치지 않고 캐시도 없음 ✅ (미커밋 변경분)
- 근거: `handlers.mts:246`(직접 호출) vs `:243-245`(hunks는 runner 경유). `commands.mts:131-134`.
- 영향: 저장·외부 쓰기·인덱스 변경마다 파일 전체 blame. 에이전트가 열린 파일을 연속 편집하면 blame 프로세스가 겹친다(호스트는 이전 프로세스를 죽일 수 없음).
- 반증된 부분: 커서 이동마다 실행되지는 **않는다** (`BlameStatusItem.tsx:15`가 캐시 배열을 인덱싱, dirty면 비활성).
- 권장: 경로별 coalesced runner. `(path, HEAD oid, mtime)` 캐시. 9번과 함께.
- 노력 L(runner) / M(캐시).
- 관련: `Workspace.tsx:87-88`에서 blame을 구독해 탭 전환·dirty 전환마다 셸 전체가 리렌더 → `BlameStatusItem` 안으로 이동 권장.

### 11. `useToast()`가 토스트 목록을 구독 → 토스트마다 셸 전체 리렌더 + 콜백 전부 재생성 ✅
- 근거: `Workspace.tsx:80-81,85`, `components/ui/Toast.tsx:8`(`useToastManager`는 `toasts`를 구독하고 목록이 바뀌면 새 객체 반환).
- 연쇄: `showError` 변경 → 에디터·채팅 컨트롤러 콜백 재생성 → `TurnActionsContext` 값 변경 → memo된 `AssistantTurn` 전부 리렌더 → 이벤트 리스너 재구독.
- 부수 버그 가능성(**코드로만 확인, 미실행**): `TerminalPanel`의 `create`가 `onError`(=`showError`)에 의존하고 자동 생성 효과가 `create`에 의존한다(`TerminalPanel.tsx:40-45,54-58`, `Workspace.tsx:271`). 하단 패널이 열려 있고 탭이 0개면 토스트가 뜨거나 사라질 때마다 터미널이 생성된다. `pty.create`가 실패하는 경우에는 실패 토스트가 다시 효과를 돌려 재시도가 반복될 수 있다.
- 권장: 모듈 수준 `createToastManager()`를 쓰거나 안정적인 `add`만 노출.
- 노력 L.

### 12. 엔트리 청크 2.1MB — `React.lazy` 없음 ✅
- 근거: `src/renderer`에 `lazy(`/`Suspense` 없음. `Workspace.tsx:5-37`이 모든 패널을 정적 import. `xterm-setup.mts:1-3`, `Markdown.tsx:2-3`.
- 구성(빌드 파일 오프셋 기준 근사 — 감사 에이전트 추정치, 검수에서 재계산하지 않음. 청크 총 크기 2,125,930B만 확인): xterm+webgl 약 470KB, 아이콘 매핑 약 550KB, react-markdown 계열 약 140KB, zod+계약 약 75KB.
- 권장(효과 순): ① `TerminalPanel` 지연(하단 패널은 기본 접힘) ② `CommandPalette`·Git/Search/Sessions 패널 지연 ③ `Markdown` 지연 ④ `App`/`SettingsApp` 분리(`main.tsx:3-4,31` — 설정 창이 전체 번들을 로드).
- 노력 L~M.

### 13. material-icon-theme 매핑이 엔트리의 약 1/4
- 근거: `features/explorer/FileIcon.tsx:6-14`(eager glob, 확인), `file-icons.mts:1`(매니페스트 전체 import, 확인). 크기(URL 상수 약 173KB, 매니페스트 약 375KB 잔존)는 감사 에이전트 추정치로 검수에서 재계산하지 않았다.
- 권장: 아이콘 폴더를 해시 없이 복사하고 URL을 문자열로 조립. 빌드 시 슬림 매니페스트 생성.
- 노력 M.

### 14. PTY 흐름 제어 없음 ✅
- 근거: `src/hosts/pty/batch.mts:27`(상한 없는 문자열 누적), `sessions.mts:83`, `XtermView.tsx:27`(`write`에 ack 없음).
- 영향: 16ms 배칭은 메시지 수만 제한. `yes`, 큰 파일 `cat` 같은 대량 출력에서 렌더러 메모리 증가, Ctrl+C 지연.
- 권장: ack 기반 워터마크(`pause`/`resume`).
- 노력 M · 심각도는 런타임 테스트 필요.

### 15. 터미널 리사이즈: ResizeObserver 틱마다 `pty.resize` ✅
- 근거: `XtermView.tsx:33-39` — rAF/디바운스 없음, cols/rows 변경 확인 없음.
- 영향: 스플리터 드래그 중 프레임마다 RPC + SIGWINCH.
- 권장: 마지막 cols/rows 기억, 변경 시에만 전송, 50~100ms 트레일링 디바운스.
- 노력 L.

### 16. `useDirEntries`가 매 렌더 새 Map 반환 → 탐색기 메모 무력화 ✅
- 근거: `queries/fs.mts:32-48` — `useQueries`에 `combine`이 없어 `results`가 매번 새 배열. `ExplorerPanel.tsx:57-58`의 `flattenTree`가 매 렌더 재계산. `tree-model.mts:106`.
- 영향: 트리에서 화살표 키 한 번마다 O(보이는 행 × 깊이). 전체 펼치기(최대 1000폴더)에서 더 심함.
- 권장: `useQueries`의 `combine`으로 Map 생성.
- 노력 L.

### 17. 탭 전환마다 Monaco 인스턴스 재생성 ✅ (검수에서 영향 범위 정정)
- 근거: `EditorArea.tsx:73,75-76`(`key={tab.path}`), `MonacoEditor.tsx:45,60-66`.
- 영향: 전환마다 에디터 폐기 → 로딩 플레이스홀더 → 재생성, 거터·마커·검색 강조 재적용. 스크롤·커서 위치는 **유지된다**(`path` + `keepCurrentModel`이라 monaco-react가 view state를 저장·복원 — 검수에서 라이브러리 코드로 확인).
- 권장: `<Editor>` 하나를 유지하고 `path`로 모델 전환.
- 노력 M.

### 18. 세션 재개: 전체 트랜스크립트 일괄 처리 ✅
- 근거: `src/hosts/agent/replay.mts:96`(`[...started.items, …]` — O(n²)), `sdk-adapter.mts:228`(도구 결과 전문, 상한 없음), `stores/chat.mts:353-357`(동기 hydrate, `{...turn.tools}` 반복).
- 영향: 5천 메시지는 견딜 만, 2만 이상은 초 단위 + 수 MB 페이로드.
- 권장: 선형 누적(L). 도구 결과 텍스트 상한, 최근 K턴 먼저 로드(M).

### 19. 턴마다 스킬 재스캔 + 모델·출력 스타일 재조회 ✅
- 근거: `queries/skills.mts:14-15`, `use-chat-controller.mts:67-69` — `session.init`에 반응. `session.init`은 턴마다 발생한다: `turn.start`가 `onInit`에서만 나오고(`sdk-adapter.mts:112`), 가짜 쿼리도 턴마다 init을 보낸다(`fake/fake-query.mts:76`). 컨트롤러 주석의 의도는 "첫 턴 뒤 다시"다. `scanSkills`는 프로젝트·사용자·플러그인의 모든 `SKILL.md`를 읽는다.
- 권장: `sessionId`가 바뀔 때만 재조회. 디렉터리 mtime 캐시.
- 노력 L.

### 20. untracked 파일마다 git 프로세스 1개 ✅
- 근거: `git/commands.mts:141-154` — `Promise.all`로 동시 spawn, 상한 없음.
- 영향: 새 파일 100~300개를 만든 턴의 요약 카드가 그만큼 프로세스를 띄운다.
- 권장: untracked는 프로세스 내에서 줄 수 계산.
- 노력 L.

### 21. 코드 하이라이트·마크다운 캐시 없음
- 근거: `CodeBlock.tsx:56-76`(결과가 컴포넌트 state), `code-highlight.mts:46-55`(메모 없음, 접힌 24줄만 보여도 전체 토큰화). 스트리밍 중 열린 코드 펜스는 매 프레임 전체 재파싱(`Markdown.tsx:63-65`).
- 권장: `(language, code)` 키 모듈 수준 LRU. 접힌 블록은 앞 24줄만. 열린 펜스는 ReactMarkdown을 거치지 않고 직접 렌더.
- 노력 L~M.

### 22. 호스트 시작이 로그인 셸 env 해석에 묶임 + CLI 점검 순차 실행 ✅(CLI 부분)
- 근거: `shell-env.mts:85-91`(매 실행 `$SHELL -ilc`, 최대 3초, 캐시 없음), `main-windows.mts:87-108`. `cli-info.mts:56-60`(`--version` → `auth status` 순차, 캐시 없음, 창마다 실행).
- 권장: 마지막 env를 저장해 즉시 시작 + 백그라운드 갱신. CLI 점검은 `Promise.all` + 경로·mtime 메모.
- 노력 L(CLI) / M(env).

---

## P3 — 여유 있을 때

| 항목 | 근거 | 권장 | 노력 |
|---|---|---|---|
| 대형 watcher 배치가 경로 목록 그대로 전달됨 | `watcher.mts:209-213`, `handlers.mts:110-113` | 임계(500~1000) 초과 시 `fs.rescan`으로 축약 | L |
| `fs.changed` 무효화가 경로당 1회 호출, 내용 변경에도 `fs.list` 재조회 | `workspace-events.mts:34-42` | `predicate` 한 번으로 묶고 `update`는 `fsList` 제외 | L |
| `fs.list`마다 `git check-ignore` spawn | `fs.mts:46-62,82-88` | 디렉터리별 runner 또는 캐시 | M |
| 폴링 대상이 줄지 않음 | `handlers.mts:175,194`, `watcher.mts:267` | 접기·탭 닫기 시 해제 | M |
| LSP pull 중복·취소 없음, 모든 파일 변경에 반응 | `lsp-provider.mts:121-128,230-231` | 경로당 1개 진행, 확장자 필터 | M |
| 저장마다 파일 전체 재읽기(mtime 비교용) | `use-editor-controller.mts:103-114` | `FsChange`에 mtime 포함 또는 `fs.stat` | M |
| Git 패널 목록 비가상화 | `GitPanel.tsx:294-349` | `useVirtualizer` | M |
| Workspace 셸에 메모 경계 없음 | `Workspace.tsx:166-331` | 팔레트·상태바·git 배지를 하위 컴포넌트로 분리 | M |
| 상태 바 비용 합계 매 프레임 재계산 ✅ | `usage/ContextCost.tsx:24-25` | 끝난 턴 수 등 원시값 선택 | L |
| 창마다 호스트 3개 즉시 spawn(pty 포함) | `supervisor.mts:150-152` | pty 호스트 지연 생성 | M |
| 이미지 붙여넣기 base64 변환이 바이트당 배열 | `use-attachments.mts:9` | `FileReader.readAsDataURL` | L |
| 이미지가 base64로 IPC 두 홉 | `main/attachments.mts:35` | 경로 전달 | M |
| `gitShow` 3회 순차 spawn, `gitStagedDiff` 2회 순차 | `commands.mts:247-250,258-259` | 병합 / `Promise.all` | L |
| `streamed` Set이 세션 내내 증가·매 메시지 복사 | `sdk-adapter.mts:124` | 턴 시작 시 초기화 | L |
| `settings.get` 프로젝트 열 때 약 5회 | 여러 호출부 | 공유 스토어 | L |
| 신뢰 루트 중복 계산 | `main/index.mts:147-150,175-178` | 한 번 계산 후 공유 | L |
| 첫 창 전 직렬 await 3개 | `main/index.mts:132-135` | `Promise.all` | L |
| `electron-store` 미사용 의존성 ✅ | `package.json:45`, `src`에 import 없음 | 제거 | L |
| 패키징: `electronLanguages` 미설정, 타 플랫폼 node-pty prebuild 포함 | `electron-builder.yml` | 설정 추가 | L |

---

## 이미 효율적인 부분 (건드릴 필요 없음)

- **스트리밍**: 렌더러에서 rAF 단위 델타 병합(`ipc/delta-batcher.mts`), 프레임당 스토어 갱신 1회, 끝난 턴은 참조 유지, `AssistantTurn` memo, 트랜스크립트·세션 목록 가상화.
- **전송**: 호스트 ↔ 렌더러 MessagePort 직결(메인 프로세스 중계 없음). 렌더러에서 페이로드 zod 파싱 없음.
- **PTY**: 터미널별 16ms 병합, 단일 타이머.
- **Git**: `git.status`·`git.hunks` coalesced runner(단일 실행 + 최소 간격 + 백오프), `GIT_OPTIONAL_LOCKS=0`, `core.fsmonitor=false`, `git.log -n` 제한.
- **Watcher**: `node_modules`·`.git/objects`·gitignore 디렉터리 네이티브 제외, 100ms 배칭, 경로별 병합.
- **fs**: 전부 async, `readFile` 5MB 상한 + 바이너리 스니핑, 파일 인덱스 캐시(2만 상한).
- **쿼리**: `staleTime: Infinity` + 스트림 무효화, `refetchOnWindowFocus: false`, 폴링 없음.
- **Monaco/shiki**: 완전 지연 로딩, 언어 워커 미포함, 언어별 동적 import, 닫힌 탭 모델 폐기.
- **레이아웃**: 스플리터는 드래그 종료 시에만 저장, 300ms 디바운스, 리듀서가 변화 없으면 같은 참조 반환.
- **Blame**: 커서 이동마다 요청하지 않음(파일당 1회 조회, 커서는 캐시 인덱싱).
- **CSS**: `backdrop-filter`는 고정 크롬·팝업에만, 행 단위 사용 없음.

---

## 런타임 프로파일로 확인이 필요한 것

- 1번(이벤트 이중 전달)의 실제 CPU 비중
- 8번 코드 캐시가 `protocol.handle` 경유에서 채워지는지, 절감 시간
- 3번 스택 초과가 렌더러(Electron)에서 몇 줄부터 나는지 (Node에서는 8,000줄에서 재현)
- 11번 터미널 자동 생성 부수 효과
- 14번 PTY 대량 출력 시 메모리·입력 지연
- 22번 셸 env 해석 시간(`ADE_TRACE=1`로 이미 단계 로그 가능)
- 스크롤 추적의 레이아웃 비용(`ChatPanel.tsx:131-140`)
- `thinking.tokens`/`status` 이벤트가 프레임 배칭을 깨는 빈도(`delta-batcher.mts:38-39`)

---

## 권장 작업 묶음

1. **한 줄~소규모 수정 묶음**: 8(codeCache), 1(ping 포트), 4(프라미스 체인), 15(resize), 19(session.init 재조회), 7-①(staleTime·최소 글자).
2. **O(n²) 제거 묶음**: 5(git 파서 3종), 3(lineDiff), 18의 선형화, `markdown-blocks`·`tool-groups`의 reduce-spread. 프로젝트 규칙(함수형·불변)을 지키면서 `flatMap`이나 함수 내부 지역 누적으로 선형화.
3. **메모 경계 묶음**: 2(스트리밍 턴), 6(에디터 키 입력), 11(토스트), 16(탐색기).
4. **Git 이벤트 정리**: 9 + 10 (blame 변경분 커밋 전에 같이 처리 권장).
5. **번들 분할**: 12 + 13.

---

## 검수 결과 (2차)

**방법**: P1·P2 전 항목과 P3 일부를 소스에서 다시 읽어 대조. 라이브러리 동작 주장은 `node_modules`의 실제 코드로 확인. 3·4·5번은 임시 스크립트로 실행.

**오류로 확인되어 고친 것**
- 17번: "탭 전환 시 스크롤·커서 위치 소실"은 **틀렸다**. `@monaco-editor/react`는 `keepCurrentModel` + `path`일 때 언마운트에서 view state를 저장하고 생성 시 복원한다. 인스턴스 재생성 비용만 남는다.

**추정에서 측정으로 바뀐 것**
- 3번: 스택 초과가 Node에서 8,000줄 Write로 재현됨(이전 표기 "약 1만 줄, 추정"). 정확성 버그로 격상.
- 4번: 프라미스 체인 유지 메모리 재현(50만 건 48.0MB).
- 5번: 파서 시간 측정값 추가.

**보강한 것**
- 11번: 터미널 자동 생성 경로를 코드로 추적, 생성 실패 시 재시도 반복 가능성 추가(여전히 미실행).
- 19번: `session.init`이 턴마다 발생한다는 전제를 코드로 확인.
- 12·13번: 번들 구성 크기는 재계산하지 않은 추정치임을 명시.

**라이브러리 코드로 확인된 주장**
- Electron: 커스텀 스킴은 `codeCache: true` + `standard: true`여야 코드 캐시 사용 (`electron.d.ts`).
- base-ui `useToastManager`: `toasts`를 구독하고 목록이 바뀌면 새 객체 반환.
- monaco-react: 내용 변경마다 `getValue()` 호출, `options` 참조가 바뀌면 `updateOptions`.
- TanStack `useQueries`: `combine`이 없으면 매 렌더 새 배열 반환.

**감사 에이전트 보고서 간 불일치 (최종 보고서에는 영향 없음)**
- 한 에이전트는 "렌더러에 `memo`가 전혀 없다"고 했으나 틀렸다. `AssistantTurn`(`AssistantTurn.tsx:151`)과 `MarkdownBlock`(`Markdown.tsx:49`)이 `memo`다. 본 보고서는 처음부터 이 두 개를 전제로 썼다.

**검수하지 못한 것**
- P3 표의 항목 중 직접 다시 읽은 것은 일부다(watcher 배치, `fs.changed` 무효화, check-ignore, LSP pull, 저장 후 재읽기, Git 패널 비가상화, base64 변환, `gitShow`/`gitStagedDiff`, `streamed` Set, 첫 창 전 직렬 await, `electron-store`). 나머지(폴링 대상 증가, 이미지 IPC 두 홉, `settings.get` 횟수, 신뢰 루트, 패키징)는 감사 에이전트 보고 그대로다.
- "이미 효율적인 부분" 목록은 일부만 재확인했다(델타 배칭, 턴 메모, coalesced runner, `GIT_OPTIONAL_LOCKS`, 쿼리 기본값, 지연 import, 하단 패널 기본 접힘).
- 런타임(실제 앱) 검증은 여전히 없다.
