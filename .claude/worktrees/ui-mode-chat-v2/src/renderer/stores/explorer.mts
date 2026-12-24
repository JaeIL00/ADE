import { createScoped } from "./scope.mts";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { type TreeEdit, remapPath } from "../features/explorer/file-ops.mts";
import { parentDirsOf } from "../features/explorer/tree-model.mts";
import { toggledSelection } from "../features/explorer/multi-select.mts";

type ExplorerState = {
  // 펼친 폴더 (이 폴더들만 fs.list, 폴링 대상도 이것으로 한정 — M1-05)
  readonly expanded: ReadonlySet<ProjectPath>;
  readonly selected: ProjectPath | null;
  // 고른 행 모두 (다중 선택, 목업 03-06b) — 그냥 클릭이면 selected 하나, selected는 ⇧클릭 범위의 기준
  readonly selection: readonly ProjectPath[];
  // ⌘클릭 더하기·빼기 (selected는 누른 행으로)
  readonly toggleSelection: (path: ProjectPath) => void;
  // ⇧클릭 범위 (기준 selected는 그대로)
  readonly setSelection: (paths: readonly ProjectPath[]) => void;
  readonly toggle: (dir: ProjectPath) => void;
  readonly setExpanded: (dir: ProjectPath, open: boolean) => void;
  // 전체 펼치기 진행 중 (폴더 목록이 도착할 때마다 한 단계씩 더 펼침)
  readonly expandingAll: boolean;
  readonly setExpandingAll: (on: boolean) => void;
  readonly expandMany: (dirs: readonly ProjectPath[]) => void;
  readonly collapseAll: () => void;
  // 이 폴더 안의 펼친 하위 폴더를 모두 접음 (폴더 자신은 그대로, 목업 03-06b "하위 모두 접기")
  readonly collapseChildren: (dir: ProjectPath) => void;
  readonly select: (path: ProjectPath | null) => void;
  // 열린 파일 드러내기: 조상 폴더를 모두 펼치고 선택
  readonly reveal: (path: ProjectPath) => void;
  // 인라인 이름 입력 (새 항목·이름 변경), 없으면 null
  readonly edit: TreeEdit | null;
  readonly setEdit: (edit: TreeEdit | null) => void;
  // 이동·이름 변경 후 펼침·선택 경로 갱신, to가 null이면 삭제로 보고 제거
  readonly moved: (from: ProjectPath, to: ProjectPath | null) => void;
  readonly reset: () => void;
};

// 폴더 안에 펼친 하위 폴더가 있는지 (우클릭 "하위 모두 접기" 활성 여부)
export const hasOpenChildren = (expanded: ReadonlySet<ProjectPath>, dir: ProjectPath): boolean =>
  [...expanded].some((path) => path.startsWith(`${dir}/`));

// 탐색기 상태 (프로젝트를 열 때 reset)
export const useExplorerStore = createScoped<ExplorerState>()((set) => ({
  expanded: new Set(),
  selected: null,
  selection: [],
  toggle: (dir) =>
    set((state) => {
      const next = new Set(state.expanded);
      state.expanded.has(dir) ? next.delete(dir) : next.add(dir);
      // 직접 토글하면 전체 펼치기 중단 (접은 폴더를 다시 펼치지 않게)
      return { expanded: next, expandingAll: false };
    }),
  setExpanded: (dir, open) =>
    set((state) => {
      const next = new Set(state.expanded);
      open ? next.add(dir) : next.delete(dir);
      return state.expanded.has(dir) === open ? state : { expanded: next };
    }),
  expandingAll: false,
  setExpandingAll: (on) => set({ expandingAll: on }),
  expandMany: (dirs) => set((state) => ({ expanded: new Set([...state.expanded, ...dirs]) })),
  collapseAll: () => set({ expanded: new Set(), expandingAll: false }),
  collapseChildren: (dir) =>
    set((state) => ({
      expanded: new Set([...state.expanded].filter((path) => !path.startsWith(`${dir}/`))),
      expandingAll: false,
    })),
  select: (path) => set({ selected: path, selection: path === null ? [] : [path] }),
  toggleSelection: (path) => set((state) => ({ selected: path, selection: toggledSelection(state.selection, path) })),
  setSelection: (paths) => set({ selection: paths }),
  reveal: (path) =>
    set((state) => {
      const closed = parentDirsOf(path).filter((dir) => !state.expanded.has(dir));
      return {
        // 이미 모두 펼쳐져 있으면 참조 유지 (불필요한 fs.list·다시 그리기 방지)
        expanded: closed.length === 0 ? state.expanded : new Set([...state.expanded, ...closed]),
        selected: path,
        // 이미 고른 것 중 하나면 여럿 고른 채 둠 (클릭한 파일이 늦게 열려도 ⇧↓·⌘클릭으로 늘린 선택을 지우지 않게)
        selection: state.selection.includes(path) ? state.selection : [path],
      };
    }),
  edit: null,
  setEdit: (edit) => set({ edit }),
  moved: (from, to) =>
    set((state) => {
      const inside = (path: ProjectPath) => path === from || path.startsWith(`${from}/`);
      const remap = (path: ProjectPath): ProjectPath | null =>
        to === null ? (inside(path) ? null : path) : remapPath(path, from, to);
      return {
        expanded: new Set([...state.expanded].flatMap((path) => remap(path) ?? [])),
        selected: state.selected === null ? null : remap(state.selected),
        selection: state.selection.flatMap((path) => remap(path) ?? []),
      };
    }),
  reset: () => set({ expanded: new Set(), selected: null, selection: [], edit: null, expandingAll: false }),
}));
