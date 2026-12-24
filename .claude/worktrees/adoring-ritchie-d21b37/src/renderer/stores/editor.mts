import { create } from "zustand";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { FileContent } from "#shared/domain/fs.mts";

// 외부 변경 충돌: 디스크의 새 내용 또는 삭제
export type EditorConflict = { readonly text: string; readonly mtimeMs: number } | { readonly deleted: true };

// diff 탭 내용 (GT-03): staged면 HEAD ↔ 인덱스, 아니면 인덱스 ↔ 작업 트리. null은 그쪽에 파일 없음
export type EditorDiff = {
  readonly staged: boolean;
  readonly original: string | null;
  readonly modified: string | null;
  // 외부 변경 충돌 비교: 디스크(바뀐 내용) ↔ 저장하지 않은 내 변경, 연 순간의 사본 (갱신하지 않음)
  readonly conflict?: true;
  // 커밋 diff (최근 커밋의 변경 파일, 부모 ↔ 커밋): 그 커밋에 고정된 내용
  readonly commit?: { readonly hash: string; readonly shortHash: string };
};

export type EditorTab = {
  // 탭 식별자: 파일 탭은 경로, diff 탭은 "diff:staged|work:경로"
  readonly key: string;
  readonly path: ProjectPath;
  readonly diff: EditorDiff | null;
  readonly kind: FileContent["kind"];
  // 바이너리·용량 초과 크기 (ED-05)
  readonly size: number | null;
  // 마지막으로 디스크와 맞춘 내용·mtime (text 탭). mtime이 null이면 저장 시 새 파일
  readonly savedText: string;
  readonly mtimeMs: number | null;
  readonly dirty: boolean;
  readonly conflict: EditorConflict | null;
  // 모델 내용을 savedText로 바꿔야 할 때 증가 (본문은 Monaco 모델이 보유)
  readonly reloadToken: number;
  // 미리보기 탭 (목업 04): 탐색기 한 번 클릭으로 연 탭은 다음 한 번 클릭이 대체. 편집·두 번 클릭이면 고정
  readonly preview: boolean;
  // 마지막 저장이 실패한 이유 (원인 + 다음 행동). 저장에 성공하면 비움 (목업 04 "배너 / 저장 실패")
  readonly saveError: string | null;
  // 디스크에 쓰는 중 (목업 04-15 ②: 300ms를 넘기면 탭 점 대신 스피너)
  readonly saving: boolean;
};

export type EditorState = {
  readonly tabs: readonly EditorTab[];
  // 활성 탭 key
  readonly active: string | null;
  // 닫힌 파일 탭의 Monaco 모델 정리 대상 (diff 탭 모델은 DiffEditor가 정리)
  readonly disposeQueue: readonly ProjectPath[];
  // 문제 패널 등에서 요청한 위치 이동 (token으로 같은 위치 재요청 구분)
  readonly reveal: EditorReveal | null;
  // 커서는 그대로 두고 편집기에 포커스만 (팔레트로 연 파일 등, token으로 재요청 구분)
  readonly focusRequest: { readonly path: ProjectPath; readonly token: number } | null;
  // 활성 편집기의 커서 줄 (상태 바 작성자 표시)
  readonly cursor: EditorCursor | null;
  // 최근 연 파일 (최신 먼저, 파일 탭이 앞으로 올 때마다) — ⌘P 빈 검색의 "최근 연 파일" (목업 03-05b)
  readonly recent: readonly ProjectPath[];
  // 마지막 저장 성공 (목업 04-15 ③ 상태 바 "저장됨 · 14:32") — token으로 같은 분의 다시 저장도 새로 보임
  readonly lastSaved: { readonly path: ProjectPath; readonly at: number; readonly token: number } | null;
};

export type EditorCursor = { readonly path: ProjectPath; readonly line: number };

export type EditorReveal = {
  readonly path: ProjectPath;
  readonly line: number;
  readonly column: number;
  readonly token: number;
};

export const diffKeyOf = (path: ProjectPath, staged: boolean, conflict = false, commit: string | null = null): string =>
  `diff:${commit ? `commit-${commit}` : conflict ? "conflict" : staged ? "staged" : "work"}:${path}`;

export type EditorAction =
  | { readonly type: "opened"; readonly path: ProjectPath; readonly content: FileContent; readonly preview?: boolean }
  // 미리보기 탭 고정 (탭·탐색기 두 번 클릭, 이미 연 파일을 고정 열기로 다시 열 때)
  | { readonly type: "pin"; readonly key: string }
  | { readonly type: "activate"; readonly key: string }
  | { readonly type: "edited"; readonly path: ProjectPath; readonly dirty: boolean }
  | { readonly type: "saveStarted"; readonly path: ProjectPath }
  // 쓰기가 끝남 (성공·실패·충돌 모두): 스피너만 내림, 결과는 뒤따르는 액션이 반영
  | { readonly type: "saveEnded"; readonly path: ProjectPath }
  | {
      readonly type: "saved";
      readonly path: ProjectPath;
      readonly mtimeMs: number;
      readonly text: string;
      readonly at: number;
    }
  | { readonly type: "saveFailed"; readonly path: ProjectPath; readonly message: string }
  | { readonly type: "close"; readonly key: string }
  | { readonly type: "reveal"; readonly path: ProjectPath; readonly line: number; readonly column: number }
  | { readonly type: "focus"; readonly path: ProjectPath }
  | { readonly type: "cursor"; readonly path: ProjectPath; readonly line: number }
  // focus false: 파일 변경으로 내용만 갱신 (활성 탭 유지)
  | {
      readonly type: "diffOpened";
      readonly path: ProjectPath;
      readonly diff: EditorDiff;
      readonly focus?: boolean;
      // 이 탭 자리를 대신함 (diff 탭에서 stage → 같은 자리에서 비교 기준만 바뀜, 목업 08)
      readonly replace?: string;
    }
  | { readonly type: "externalChange"; readonly path: ProjectPath; readonly content: FileContent }
  | { readonly type: "externalDelete"; readonly path: ProjectPath }
  | { readonly type: "resolveConflict"; readonly path: ProjectPath; readonly choice: "reload" | "keep" }
  | { readonly type: "disposed"; readonly paths: readonly ProjectPath[] };

export const initialEditor: EditorState = {
  tabs: [],
  active: null,
  disposeQueue: [],
  reveal: null,
  focusRequest: null,
  cursor: null,
  recent: [],
  lastSaved: null,
};

// 최근 연 파일 최대 개수
const MAX_RECENT_FILES = 20;

// 파일 내용 → 새 탭
const tabFrom = (path: ProjectPath, content: FileContent): EditorTab => ({
  key: path,
  path,
  diff: null,
  kind: content.kind,
  size: content.kind === "text" ? null : content.size,
  savedText: content.kind === "text" ? content.text : "",
  mtimeMs: content.kind === "text" ? content.mtimeMs : null,
  dirty: false,
  conflict: null,
  reloadToken: 0,
  preview: false,
  saveError: null,
  saving: false,
});

// 디스크 내용으로 되돌림 (모델 교체)
const reloadFrom = (tab: EditorTab, content: FileContent): EditorTab => ({
  ...tabFrom(tab.path, content),
  reloadToken: tab.reloadToken + 1,
});

// 파일 탭만 갱신 (같은 경로의 diff 탭은 제외). 바뀐 탭이 없으면 상태 그대로 (구독자가 다시 그리지 않게)
const updateTab = (state: EditorState, path: ProjectPath, update: (tab: EditorTab) => EditorTab): EditorState => {
  const tabs = state.tabs.map((tab) => (tab.key === path ? update(tab) : tab));
  return tabs.some((tab, index) => tab !== state.tabs[index]) ? { ...state, tabs } : state;
};

const fileTab = (state: EditorState, path: ProjectPath): EditorTab | undefined =>
  state.tabs.find((tab) => tab.key === path);

// 탭 닫기: 정리 목록에 넣고, 활성 탭이면 오른쪽(없으면 왼쪽) 이웃을 활성으로
const closeTab = (state: EditorState, key: string): EditorState => {
  const index = state.tabs.findIndex((tab) => tab.key === key);
  const closed = state.tabs[index];
  const tabs = state.tabs.filter((tab) => tab.key !== key);
  const neighbor = tabs[Math.min(index, tabs.length - 1)]?.key ?? null;
  return !closed
    ? state
    : {
        ...state,
        tabs,
        active: state.active === key ? neighbor : state.active,
        disposeQueue: closed.diff ? state.disposeQueue : [...state.disposeQueue, closed.path],
      };
};

const updateTabByKey = (state: EditorState, key: string, update: (tab: EditorTab) => EditorTab): EditorState => {
  const tabs = state.tabs.map((tab) => (tab.key === key ? update(tab) : tab));
  return tabs.some((tab, index) => tab !== state.tabs[index]) ? { ...state, tabs } : state;
};

// 새 탭 열기: 미리보기 탭이면 기존 미리보기 탭(고치지 않은 것)을 그 자리에서 대체, 아니면 끝에 추가
const openTab = (state: EditorState, tab: EditorTab): EditorState => {
  const replaced = tab.preview ? state.tabs.find((item) => item.preview && !item.dirty && !item.diff) : undefined;
  return replaced
    ? {
        ...state,
        tabs: state.tabs.map((item) => (item === replaced ? tab : item)),
        active: tab.key,
        disposeQueue: [...state.disposeQueue, replaced.path],
      }
    : { ...state, tabs: [...state.tabs, tab], active: tab.key };
};

// 활성 탭이 파일 탭으로 바뀌면 최근 목록 맨 앞으로 (diff 탭은 제외), 디스크에서 지워진 파일은 뺌
const withRecent = (before: EditorState, after: EditorState, action: EditorAction): EditorState => {
  // diff 탭 key도 경로처럼 생길 수 있어(작업 트리 diff) 탭 종류로 거름
  const active = after.active !== before.active ? after.tabs.find((tab) => tab.key === after.active) : undefined;
  const tab = active && !active.diff ? active : undefined;
  const touched = tab
    ? [tab.path, ...after.recent.filter((path) => path !== tab.path)].slice(0, MAX_RECENT_FILES)
    : after.recent;
  const recent = action.type === "externalDelete" ? touched.filter((path) => path !== action.path) : touched;
  return recent === after.recent ? after : { ...after, recent };
};

/**
 * 에디터 탭 상태 전이 (순수 함수, ED-01~03·05)
 */
export const editorReducer = (state: EditorState, action: EditorAction): EditorState =>
  withRecent(state, reduce(state, action), action);

const reduce = (state: EditorState, action: EditorAction): EditorState => {
  switch (action.type) {
    case "opened":
      // 이미 있으면 활성만, 단 고정 열기면 고정 (두 번 클릭의 클릭·클릭·두 번 클릭이 비동기로 겹쳐 미리보기가 나중에 끝나도)
      return fileTab(state, action.path)
        ? updateTabByKey({ ...state, active: action.path }, action.path, (tab) =>
            tab.preview && action.preview !== true ? { ...tab, preview: false } : tab,
          )
        : openTab(state, { ...tabFrom(action.path, action.content), preview: action.preview === true });
    case "pin":
      return updateTabByKey(state, action.key, (tab) => (tab.preview ? { ...tab, preview: false } : tab));
    case "diffOpened": {
      const key = diffKeyOf(
        action.path,
        action.diff.staged,
        action.diff.conflict === true,
        action.diff.commit?.hash ?? null,
      );
      const tab: EditorTab = {
        ...tabFrom(action.path, { kind: "text", text: "", mtimeMs: 0 }),
        key,
        diff: action.diff,
      };
      const exists = state.tabs.some((item) => item.key === key);
      const replace = action.replace !== key ? action.replace : undefined;
      const replaced = !exists && state.tabs.some((item) => item.key === replace);
      // 뒤에서 하는 갱신(focus false)은 있는 탭만: 갱신이 도착하기 전에 닫히거나 바뀐 탭을 되살리지 않음
      return !exists && !replaced && action.focus === false
        ? state
        : {
            ...state,
            tabs: exists
              ? state.tabs.filter((item) => item.key !== replace).map((item) => (item.key === key ? tab : item))
              : replaced
                ? state.tabs.map((item) => (item.key === replace ? tab : item))
                : [...state.tabs, tab],
            active: action.focus === false && state.active !== replace ? state.active : key,
          };
    }
    case "activate":
      return { ...state, active: action.key };
    case "edited":
      // 고치기 시작하면 미리보기가 아님 (다음 한 번 클릭이 편집 중인 탭을 대체하지 않게)
      return updateTab(state, action.path, (tab) =>
        tab.dirty === action.dirty ? tab : { ...tab, dirty: action.dirty, preview: action.dirty ? false : tab.preview },
      );
    case "saveStarted":
    case "saveEnded":
      return updateTab(state, action.path, (tab) => ({ ...tab, saving: action.type === "saveStarted" }));
    case "saved":
      return {
        ...updateTab(state, action.path, (tab) => ({
          ...tab,
          dirty: false,
          savedText: action.text,
          mtimeMs: action.mtimeMs,
          conflict: null,
          saveError: null,
          saving: false,
        })),
        lastSaved: { path: action.path, at: action.at, token: (state.lastSaved?.token ?? 0) + 1 },
      };
    case "saveFailed":
      // 변경은 그대로 (저장 안 됨 점 유지), 이유만 기억
      return updateTab(state, action.path, (tab) => ({ ...tab, saveError: action.message, preview: false }));
    case "close":
      return closeTab(state, action.key);
    case "externalChange":
      return updateTab(state, action.path, (tab) =>
        tab.dirty && action.content.kind === "text"
          ? { ...tab, conflict: { text: action.content.text, mtimeMs: action.content.mtimeMs } }
          : reloadFrom(tab, action.content),
      );
    case "externalDelete": {
      const tab = fileTab(state, action.path);
      return tab?.dirty
        ? updateTab(state, action.path, (item) => ({ ...item, conflict: { deleted: true } }))
        : closeTab(state, action.path);
    }
    case "resolveConflict": {
      const tab = fileTab(state, action.path);
      const conflict = tab?.conflict;
      const resolved =
        !tab || !conflict
          ? state
          : "deleted" in conflict
            ? action.choice === "reload"
              ? closeTab(state, action.path)
              : updateTab(state, action.path, (item) => ({ ...item, conflict: null, mtimeMs: null }))
            : action.choice === "reload"
              ? updateTab(state, action.path, (item) =>
                  reloadFrom(item, { kind: "text", text: conflict.text, mtimeMs: conflict.mtimeMs }),
                )
              : // 내 변경 유지: 디스크 mtime을 기준으로 삼아 다음 저장이 덮어쓰게
                updateTab(state, action.path, (item) => ({ ...item, conflict: null, mtimeMs: conflict.mtimeMs }));
      // 고른 뒤엔 비교 탭이 낡은 충돌을 보여 주므로 닫고, 비교 중이었으면 그 파일 탭으로 (목업 04-05 "선택 → 일반 에디터")
      const compareKey = diffKeyOf(action.path, false, true);
      const closed = resolved === state ? state : closeTab(resolved, compareKey);
      return closed !== resolved && state.active === compareKey && fileTab(closed, action.path)
        ? { ...closed, active: action.path }
        : closed;
    }
    case "reveal":
      return {
        ...state,
        reveal: { path: action.path, line: action.line, column: action.column, token: (state.reveal?.token ?? 0) + 1 },
      };
    case "focus":
      return { ...state, focusRequest: { path: action.path, token: (state.focusRequest?.token ?? 0) + 1 } };
    case "cursor":
      return state.cursor?.path === action.path && state.cursor.line === action.line
        ? state
        : { ...state, cursor: { path: action.path, line: action.line } };
    case "disposed":
      return { ...state, disposeQueue: state.disposeQueue.filter((path) => !action.paths.includes(path)) };
    default:
      return state;
  }
};

type EditorStore = EditorState & { readonly dispatch: (action: EditorAction) => void };

// 에디터 스토어 (ARCH 10.1)
export const useEditorStore = create<EditorStore>()((set) => ({
  ...initialEditor,
  dispatch: (action) => set((state) => editorReducer(state, action)),
}));
