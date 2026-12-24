import { z } from "zod";
import { createScoped } from "./scope.mts";

// DS 10.1 표 (px)
export const LAYOUT_SIZES = {
  activityBar: 44,
  side: { default: 240, xwideDefault: 280, min: 180, max: 480 },
  chat: { min: 420 },
  // 1920px 이상: 남는 폭을 대화(산문 열 고정)가 아닌 검토 패널이 쓰도록 비율로
  review: { default: 500, compactDefault: 480, xwideDefault: "38%", min: 360, usage: 760 },
  bottom: { defaultPercent: 35, minPx: 120, maxPercent: 80 },
} as const;

export type Pane = "side" | "review" | "bottom";
export type Activity = "explorer" | "search" | "git" | "sessions" | "rssh";
export type LayoutPreset = "chat" | "balanced" | "review";
export type BottomTab = "terminal" | "problems" | "jobs";

// react-resizable-panels의 그룹 레이아웃 (패널 id → 크기)
export type GroupLayout = Readonly<Record<string, number>>;

export type LayoutState = {
  readonly collapsed: Readonly<Record<Pane, boolean>>;
  readonly activity: Activity;
  // 대화 개요 열 (대화 오른쪽): 지금 대화 하나의 정보라 프로젝트 도구인 사이드 패널이 아니라 대화 곁에
  readonly overviewOpen: boolean;
  // 사용자가 직접 바꾸면 null
  readonly preset: LayoutPreset | null;
  readonly groups: Readonly<Partial<Record<"main" | "review", GroupLayout>>>;
  // 하단 패널 선택 탭 (세션 상태)
  readonly bottomTab: BottomTab;
  // 사용자가 검토 패널을 직접 접음: Claude의 파일 변경으로는 다시 펼치지 않음 (세션 상태)
  readonly reviewDismissed: boolean;
  // 열린 에디터 탭이 없음 (세션 상태): 하단 패널만 열려 있으면 에디터 영역을 접음
  readonly editorEmpty: boolean;
  // 하단 패널 최대화 (목업 09-04, 세션 상태): 에디터 카드를 숨기고 하단 패널이 검토 열 전체 — 에디터 상태는 유지
  readonly bottomMaximized: boolean;
  // AppShell이 에디터 영역을 접어 둘지 (editorHidden을 따르되 검토 열이 접힌 동안은 그대로, 세션 상태)
  readonly editorCollapsed: boolean;
  // 패널 크기 요청 (프리셋·초기화, LY-05): 접힘만이 아니라 폭까지 — AppShell이 token이 바뀌면 맞춤 (세션 상태)
  readonly sizeRequest: { readonly kind: LayoutPreset | "reset"; readonly token: number } | null;
  // 설정 › 레이아웃 (목업 12-10): 기억된 크기가 없을 때의 기본 프리셋 · 파일을 열면 검토 펼침
  readonly prefs: { readonly defaultPreset: LayoutPreset; readonly autoOpenReview: boolean };
  // 이 창에서 검토 패널을 처음 펼쳤는지 (기본 프리셋 "검토 집중"의 폭은 처음 펼칠 때만)
  readonly reviewSized: boolean;
};

export type LayoutAction =
  | { readonly type: "toggle"; readonly pane: Pane }
  | { readonly type: "fileOpened" }
  // 스플리터 드래그로 접힘 상태가 바뀜 (패널 → 스토어 동기화)
  | { readonly type: "collapsedChanged"; readonly pane: Pane; readonly collapsed: boolean }
  | { readonly type: "activity"; readonly activity: Activity }
  // 대화 개요 열기·닫기 (대화 헤더 버튼·⌘⇧O)
  | { readonly type: "toggleOverview" }
  // 탭 선택 (⌘⇧U 문제 패널 등): 접힌 하단 패널은 펼침
  | { readonly type: "bottomTab"; readonly tab: BottomTab; readonly reveal?: boolean }
  | { readonly type: "preset"; readonly preset: LayoutPreset }
  | { readonly type: "groupLayout"; readonly group: "main" | "review"; readonly layout: GroupLayout }
  // 에디터 탭 수 변화: 마지막 탭을 닫으면 빈 검토 패널을 남기지 않음
  | { readonly type: "editorTabs"; readonly count: number }
  | { readonly type: "restore"; readonly saved: unknown }
  // 레이아웃 초기화 (LY-05): 사이드·검토 폭을 기본값으로, 사이드는 펼침 (검토·하단의 열림은 그대로 — 보던 파일을 닫지 않음)
  | { readonly type: "resetLayout" }
  | { readonly type: "toggleBottomMaximize" }
  | { readonly type: "prefs"; readonly prefs: LayoutState["prefs"] };

// 검토 패널은 비어 있으면 접힘 (DS 10.1): 파일을 열거나 Claude가 파일을 바꾸면 펼침. 하단 패널은 터미널을 처음 열 때 펼침
export const initialLayout: LayoutState = {
  collapsed: { side: false, review: true, bottom: true },
  activity: "explorer",
  overviewOpen: false,
  // 검토 패널이 접힌 시작 상태는 어느 프리셋과도 같지 않음
  preset: null,
  groups: {},
  bottomTab: "terminal",
  reviewDismissed: false,
  editorEmpty: true,
  bottomMaximized: false,
  editorCollapsed: false,
  sizeRequest: null,
  prefs: { defaultPreset: "balanced", autoOpenReview: true },
  reviewSized: false,
};

// 프리셋별 접힘 상태 (LY-05)
const PRESET_COLLAPSED: Readonly<Record<LayoutPreset, Readonly<Record<Pane, boolean>>>> = {
  chat: { side: false, review: true, bottom: true },
  balanced: { side: false, review: false, bottom: true },
  review: { side: false, review: false, bottom: true },
};

// 저장값 검증: config.json의 projects[root].layout (M1-04 스키마는 unknown으로 보관)
const SavedLayoutSchema = z.object({
  collapsed: z.object({ side: z.boolean(), review: z.boolean(), bottom: z.boolean() }).partial().optional(),
  groups: z
    .object({ main: z.record(z.string(), z.number()), review: z.record(z.string(), z.number()) })
    .partial()
    .optional(),
  overviewOpen: z.boolean().optional(),
});

// 저장할 형태 (activity·preset은 세션 상태라 저장하지 않음)
export const toSavedLayout = (state: LayoutState): Record<string, unknown> => ({
  collapsed: state.collapsed,
  groups: state.groups,
  overviewOpen: state.overviewOpen,
});

// 부분 객체에서 undefined 값 제거 (exactOptionalPropertyTypes)
const defined = <T extends object>(value: T | undefined): { [K in keyof T]?: Exclude<T[K], undefined> } =>
  Object.fromEntries(Object.entries(value ?? {}).filter(([, item]) => item !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };

const setCollapsed = (state: LayoutState, pane: Pane, value: boolean): LayoutState => ({
  ...state,
  collapsed: { ...state.collapsed, [pane]: value },
  preset: null,
});

// 사용자 동작으로 접고 펼침: 검토 패널이면 접었는지 기억
// 하단 패널은 검토 패널 열 안에 있으므로 하단을 펼치면 검토 패널도 펼침 (DS 10.1)
/**
 * Claude가 바꾼 파일을 검토 패널에 자동으로 열어도 되는지: 사용자가 직접 접어 두었으면 안 됨
 * (펼침은 열기에 성공한 뒤 fileOpened로 — 못 열면 빈 패널을 펼치지 않음)
 */
export const claudeMayOpenReview = (state: LayoutState): boolean =>
  !(
    state.collapsed.review &&
    // 사용자가 접었거나, 기본 프리셋이 "대화 집중"이거나, 파일을 열어도 펼치지 않게 했으면 (설정 › 레이아웃)
    (state.reviewDismissed || state.prefs.defaultPreset === "chat" || !state.prefs.autoOpenReview)
  );

const userSetCollapsed = (state: LayoutState, pane: Pane, value: boolean): LayoutState => {
  // 하단 패널이나 그것을 담은 검토 열을 접으면 최대화도 풂 (다시 열면 평소 크기로)
  const unmaximize = value && pane !== "side" ? { bottomMaximized: false } : {};
  const next = {
    ...setCollapsed(state, pane, value),
    ...(pane === "review" ? { reviewDismissed: value } : {}),
    ...unmaximize,
  };
  // 탭 없이 하단만 담은 검토 열(터미널 사이드 열): 하단·열 중 하나를 닫으면 둘 다 닫음
  // 하단만 접으면 빈 에디터 안내가 열에 남고, 열만 접으면 보이지 않는 하단이 "열림"으로 남음
  const terminalColumn =
    value && pane !== "side" && state.editorEmpty && !state.collapsed.bottom && !state.collapsed.review;
  return terminalColumn
    ? setCollapsed(next, pane === "bottom" ? "review" : "bottom", true)
    : pane === "bottom" && !value && next.collapsed.review
      ? userSetCollapsed(next, "review", false)
      : next;
};

/**
 * 에디터 영역을 접을지: 탭이 없고 하단 패널이 열려 있으면 하단 패널이 검토 열 전체를 씀 (디자인 개선 P0-2)
 * 탭도 하단도 없이 검토 패널만 열린 경우(⌘J·프리셋)는 빈 상태 안내를 보여야 하므로 접지 않음
 */
export const editorHidden = (state: Pick<LayoutState, "editorEmpty" | "collapsed">): boolean =>
  state.editorEmpty && !state.collapsed.bottom;

// 에디터가 접힌 세로 배치(터미널 사이드 열)는 버림: 이어받으면 파일을 열어도 에디터가 0으로 시작
const withEditor = (groups: LayoutState["groups"]): LayoutState["groups"] =>
  groups.review && (groups.review["editor"] ?? 0) <= 0
    ? Object.fromEntries(Object.entries(groups).filter(([key]) => key !== "review"))
    : groups;

// 저장된 가로 비율에서 검토 패널 몫을 대화 패널로 넘김 (접힌 채 시작해도 그룹 기본값이 다시 펼치지 않게)
const withoutReview = (groups: LayoutState["groups"]): LayoutState["groups"] => {
  const main = groups.main;
  return main && (main["review"] ?? 0) > 0
    ? { ...groups, main: { ...main, chat: (main["chat"] ?? 0) + (main["review"] ?? 0), review: 0 } }
    : groups;
};

/**
 * 에디터 접힘을 editorHidden에 맞춤: 검토 열이 접힌 동안은 바꾸지 않음
 * 보이지 않는 열 안에서 에디터를 펼치고 접으면 하단 패널이 마지막 패널 제약(앞이 모두 접히면 줄지 않음)에 걸려 엉킴
 */
const settleEditor = (next: LayoutState): LayoutState => {
  const value = next.collapsed.review ? next.editorCollapsed : editorHidden(next);
  return value === next.editorCollapsed ? next : { ...next, editorCollapsed: value };
};

/**
 * 레이아웃 상태 전이 (순수 함수)
 * @returns 새 상태 (바뀌지 않으면 같은 참조)
 */
export const layoutReducer = (state: LayoutState, action: LayoutAction): LayoutState =>
  settleEditor(reduceLayout(state, action));

const reduceLayout = (state: LayoutState, action: LayoutAction): LayoutState => {
  switch (action.type) {
    case "toggle":
      return userSetCollapsed(state, action.pane, !state.collapsed[action.pane]);
    case "collapsedChanged":
      return state.collapsed[action.pane] === action.collapsed
        ? state
        : userSetCollapsed(state, action.pane, action.collapsed);
    case "toggleBottomMaximize":
      // 접혀 있으면 펼치면서 최대화
      return state.bottomMaximized
        ? { ...state, bottomMaximized: false }
        : { ...userSetCollapsed(state, "bottom", false), bottomMaximized: true };
    case "fileOpened": {
      // 하단 패널을 최대화한 채 파일을 열면 풀어서 편집기를 보임 (VS Code와 같음)
      const base = state.bottomMaximized ? { ...state, bottomMaximized: false } : state;
      // 설정 › 레이아웃 "파일을 열면 검토 패널 펼치기"를 끄면 접힌 채 (⌘J로 직접)
      const expand = base.collapsed.review && base.prefs.autoOpenReview;
      const opened = expand ? userSetCollapsed(base, "review", false) : base;
      // 기본 프리셋 "검토 집중": 처음 펼칠 때 검토를 최대 폭으로
      const sizeFirst = expand && !state.reviewSized && state.prefs.defaultPreset === "review";
      return expand
        ? {
            ...opened,
            reviewSized: true,
            ...(sizeFirst
              ? { sizeRequest: { kind: "review" as const, token: (state.sizeRequest?.token ?? 0) + 1 } }
              : {}),
          }
        : opened;
    }
    case "prefs":
      return { ...state, prefs: action.prefs };
    case "activity": {
      const same = action.activity === state.activity && !state.collapsed.side;
      return same
        ? setCollapsed(state, "side", true)
        : { ...setCollapsed(state, "side", false), activity: action.activity, preset: state.preset };
    }
    case "toggleOverview":
      return { ...state, overviewOpen: !state.overviewOpen };
    case "bottomTab": {
      const tabbed = state.bottomTab === action.tab ? state : { ...state, bottomTab: action.tab };
      return action.reveal && tabbed.collapsed.bottom ? userSetCollapsed(tabbed, "bottom", false) : tabbed;
    }
    case "preset":
      return {
        ...state,
        collapsed: PRESET_COLLAPSED[action.preset],
        preset: action.preset,
        reviewDismissed: PRESET_COLLAPSED[action.preset].review,
        sizeRequest: { kind: action.preset, token: (state.sizeRequest?.token ?? 0) + 1 },
      };
    case "resetLayout":
      return {
        ...state,
        collapsed: { ...state.collapsed, side: false },
        preset: null,
        sizeRequest: { kind: "reset", token: (state.sizeRequest?.token ?? 0) + 1 },
      };
    case "groupLayout":
      return { ...state, groups: { ...state.groups, [action.group]: action.layout } };
    case "editorTabs": {
      const empty = action.count === 0;
      // 마지막 탭을 닫았는데 하단도 닫혀 있으면 검토 패널에 남는 것이 없음: 접되 "사용자가 접음"으로 치지 않음
      const lastClosed = empty && !state.editorEmpty && state.collapsed.bottom && !state.collapsed.review;
      return empty === state.editorEmpty
        ? state
        : lastClosed
          ? setCollapsed({ ...state, editorEmpty: true }, "review", true)
          : { ...state, editorEmpty: empty };
    }
    case "restore": {
      const parsed = SavedLayoutSchema.safeParse(action.saved);
      return parsed.success
        ? {
            ...state,
            // 검토 패널은 저장값과 무관하게 접힌 채 시작 (열린 파일이 없으므로)
            // 하단은 검토 열 안에 있어 함께 접음: 열어 둔 채면 보이지 않는 터미널이 "열림"이라 첫 클릭이 닫기가 됨
            collapsed: { ...state.collapsed, ...defined(parsed.data.collapsed), review: true, bottom: true },
            groups: withEditor(withoutReview({ ...state.groups, ...defined(parsed.data.groups) })),
            overviewOpen: parsed.data.overviewOpen ?? state.overviewOpen,
          }
        : state;
    }
    default:
      return state;
  }
};

type PaneWidths = { readonly side: number; readonly review: number };

/**
 * 창 너비에 맞춘 가로 크기: 부족하면 검토 → 사이드 → 대화 순으로 최소까지 줄임 (DS 10.5)
 * @param requested - 사이드·검토 요청 크기 (접힘은 0)
 * @returns 세 패널의 px 크기
 */
export const fitToWidth = (requested: PaneWidths, windowWidth: number) => {
  const available = windowWidth - LAYOUT_SIZES.activityBar;
  const deficit = Math.max(0, requested.side + LAYOUT_SIZES.chat.min + requested.review - available);
  const reviewCut = requested.review > 0 ? Math.min(deficit, requested.review - LAYOUT_SIZES.review.min) : 0;
  const sideCut = requested.side > 0 ? Math.min(deficit - reviewCut, requested.side - LAYOUT_SIZES.side.min) : 0;
  const side = requested.side - Math.max(0, sideCut);
  const review = requested.review - Math.max(0, reviewCut);
  return { side, chat: available - side - review, review };
};

export type ResponsiveMode = "xwide" | "wide" | "regular" | "compact" | "narrow";

// DS 10.2 창 너비 구간
export const responsiveMode = (width: number): ResponsiveMode =>
  width >= 1920 ? "xwide" : width >= 1440 ? "wide" : width >= 1280 ? "regular" : width >= 1024 ? "compact" : "narrow";

// 오버레이 구간(compact) 진입·이탈 (사이드 패널 자동 접힘과 복원 시점)
export const compactTransition = (previous: ResponsiveMode, next: ResponsiveMode): "enter" | "exit" | null => {
  const was = previous === "compact" || previous === "narrow";
  const now = next === "compact" || next === "narrow";
  return was === now ? null : now ? "enter" : "exit";
};

// 구간별 검토 패널 기본 너비 (DS 10.2: 1280~1439px는 480px, 1920px 이상은 그룹 너비의 38%)
export const reviewDefaultFor = (mode: ResponsiveMode): number | `${number}%` =>
  mode === "xwide"
    ? LAYOUT_SIZES.review.xwideDefault
    : mode === "wide"
      ? LAYOUT_SIZES.review.default
      : LAYOUT_SIZES.review.compactDefault;

// 구간별 사이드 패널 기본 너비 (DS 10.2: 1920px 이상 280px)
export const sideDefaultFor = (mode: ResponsiveMode): number =>
  mode === "xwide" ? LAYOUT_SIZES.side.xwideDefault : LAYOUT_SIZES.side.default;

type LayoutStore = LayoutState & { readonly dispatch: (action: LayoutAction) => void };

// 레이아웃 스토어 (ARCH 10.1): 저장은 AppShell이 project.update로 디바운스
export const useLayoutStore = createScoped<LayoutStore>()((set) => ({
  ...initialLayout,
  dispatch: (action) => set((state) => layoutReducer(state, action)),
}));

/**
 * 사용량 탭을 볼 때의 크기 (목업 11-08): 검토 패널을 760px로, 창이 모자라면 사이드 패널을 접음 (대화는 최소 420 유지)
 * @param current - 지금 검토 패널 폭, side - 사이드 패널 폭 (접혀 있으면 0)
 * @returns 검토 목표 폭(이미 넓으면 그대로)과 사이드를 접어야 하는지
 */
export const usageReviewFit = (current: number, side: number, windowWidth: number) => {
  const target = Math.max(current, LAYOUT_SIZES.review.usage);
  const room = windowWidth - LAYOUT_SIZES.activityBar - LAYOUT_SIZES.chat.min;
  const collapseSide = side > 0 && side + target > room;
  return {
    review: Math.min(target, Math.max(LAYOUT_SIZES.review.min, room - (collapseSide ? 0 : side))),
    collapseSide,
  };
};

/**
 * 프리셋·초기화의 패널 폭 (LY-05, 목업 12-10): 대화 집중은 검토를 접으므로 사이드만, 균형·초기화는 기본 폭, 검토 집중은 대화를 최소(420)로
 * @returns 사이드·검토 목표 폭 (검토가 접히는 프리셋이면 null)
 */
export const presetSizes = (kind: LayoutPreset | "reset", windowWidth: number) => {
  const mode = responsiveMode(windowWidth);
  const side = sideDefaultFor(mode);
  const reviewMax = windowWidth - LAYOUT_SIZES.activityBar - side - LAYOUT_SIZES.chat.min;
  return {
    side,
    review:
      kind === "chat"
        ? null
        : kind === "review"
          ? Math.max(LAYOUT_SIZES.review.min, reviewMax)
          : reviewDefaultFor(mode),
  };
};
