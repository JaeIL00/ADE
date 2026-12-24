import { DEFAULT_SCOPE, type WorkspaceScope, useScope } from "../../stores/scope.mts";
import type { ProjectSwitcherProps } from "../../features/titlebar/ProjectSwitcher.tsx";
import { useEffect, useRef } from "react";
import { Group, Panel, usePanelRef } from "react-resizable-panels";
import { ActivityBar, type ActivityBadges } from "../../features/activitybar/ActivityBar.tsx";
import { TitleBar } from "../../features/titlebar/TitleBar.tsx";
import { cn } from "../../lib/cn.mts";
import type { GitBranch } from "#shared/domain/git.mts";
import {
  LAYOUT_SIZES,
  type Pane as PaneName,
  type ResponsiveMode,
  compactTransition,
  reviewDefaultFor,
  sideDefaultFor,
  usageReviewFit,
  presetSizes,
  useLayoutStore,
} from "../../stores/layout.mts";
import { useResponsiveMode } from "./use-responsive.mts";
import { useUsageTabStore } from "../../stores/usage-tab.mts";
import { Pane } from "./Pane.tsx";
import { PanelBoundary } from "./PanelBoundary.tsx";
import { Splitter } from "./Splitter.tsx";
import { splitSizeText } from "./split-size.mts";
import { collapsedFocusTarget, overlayFocusTarget, shouldRestoreFocus } from "./overlay-focus.mts";
import { requestComposerFocus } from "../../stores/composer-focus.mts";

type AppShellProps = {
  readonly projectName?: string;
  // 타이틀 바 프로젝트 스위처 (UX 7)
  readonly switcher?: ProjectSwitcherProps;
  // 타이틀 바 검색 버튼: 커맨드 팔레트 열기 (UX 5B)
  readonly onOpenPalette?: () => void;
  // 지금 브랜치 (Git 저장소가 아니면 없음). 브랜치 전환은 탐색기에서만
  readonly branch?: GitBranch | undefined;
  // 톱니 버튼: 설정 창 열기
  readonly onOpenSettings?: () => void;
  // 액티비티 아이콘 숫자 배지 (예: Git 변경 파일 수)
  readonly activityBadges?: ActivityBadges;
  readonly side: React.ReactNode;
  readonly chat: React.ReactNode;
  readonly review: React.ReactNode;
  readonly bottom: React.ReactNode;
  // 상태 바 (항목 구독은 넘겨주는 쪽이 맡음)
  readonly status: React.ReactNode;
  // 작업 공간 레일 자리 (층 1, 설계 4.4): 액티비티 바 바깥 창 맨 왼쪽. 레일 자체는 App에 하나
  readonly rail?: React.ReactNode;
  // 맥락 색 선 (설계 4.8): 타이틀 바 바로 아래
  readonly contextLine?: React.ReactNode;
  // 모든 작업 공간 개요 (설계 4.7): 있으면 층 2(액티비티 바부터 오른쪽 전부)를 대신함
  readonly overview?: React.ReactNode;
};

// 스토어의 접힘 상태를 패널에 반영하고, 드래그로 바뀐 접힘은 스토어에 되돌림
// expand()는 "마지막 크기"로 여는데 처음부터 접혀 있던 패널은 그 값이 없어 최소 크기로 열리므로 기본 크기를 지정
// forceCollapsed: 오버레이 구간의 사이드 패널처럼 스토어와 무관하게 접어 둠 (스토어 값은 오버레이 열림)
const useCollapsiblePanel = (pane: PaneName, defaultSize: number | string, forceCollapsed = false) => {
  const ref = usePanelRef();
  const lastSize = useRef<number | null>(null);
  const stored = useLayoutStore((state) => state.collapsed[pane]);
  const collapsed = stored || forceCollapsed;
  const dispatch = useLayoutStore((state) => state.dispatch);
  useEffect(() => {
    const panel = ref.current;
    const expand = (): void => (lastSize.current === null ? panel?.resize(defaultSize) : panel?.expand());
    panel && panel.isCollapsed() !== collapsed && (collapsed ? panel.collapse() : expand());
  }, [collapsed, defaultSize, ref]);
  // 접힘↔펼침이 실제로 바뀐 때만 스토어에 알림: 관찰기는 다른 축(세로 패널의 폭 등)이 바뀌어도 불러
  // 접기에 실패한 패널(앞 패널이 모두 접힌 마지막 패널)이 열 폭 변화로 스토어를 "열림"으로 되돌리던 문제
  const onResize = (
    { inPixels }: { readonly inPixels: number },
    _id?: string | number,
    previous?: { readonly inPixels: number },
  ): void => {
    inPixels > 0 && (lastSize.current = inPixels);
    const changed = previous === undefined || (previous.inPixels === 0) !== (inPixels === 0);
    changed && !forceCollapsed && dispatch({ type: "collapsedChanged", pane, collapsed: inPixels === 0 });
  };
  // 경계 이동량만큼 크기 조절 (sign: 경계가 오른쪽·아래로 갈 때 이 패널이 커지면 +1)
  const step = (delta: number, sign: 1 | -1): void => {
    const panel = ref.current;
    panel && !panel.isCollapsed() && panel.resize(panel.getSize().inPixels + delta * sign);
  };
  return { panelRef: ref, onResize, step };
};

// 사용량 탭을 보는 동안 검토 패널을 넓힘 (목업 11-08): 나가면 원래 폭·사이드 패널로 되돌림
const useUsageReviewWidth = (
  reviewRef: ReturnType<typeof usePanelRef>,
  sideRef: ReturnType<typeof usePanelRef>,
): void => {
  const active = useUsageTabStore((state) => state.open && state.active);
  const layoutApi = useLayoutStore.useApi();
  const saved = useRef<{ readonly review: number; readonly sideClosed: boolean } | null>(null);
  useEffect(() => {
    const review = reviewRef.current;
    const side = sideRef.current;
    const entering = active && saved.current === null && review !== null && !review.isCollapsed();
    const fit = entering
      ? usageReviewFit(
          review.getSize().inPixels,
          side?.isCollapsed() ? 0 : (side?.getSize().inPixels ?? 0),
          window.innerWidth,
        )
      : null;
    // 접혀 있다 막 펼쳐지는 중이면 지금 폭이 0 근처 → 그대로 되돌리면 패널이 접혀 버림: 최소보다 작으면 기본 폭으로
    const before = review?.getSize().inPixels ?? 0;
    entering &&
      (saved.current = {
        review: before >= LAYOUT_SIZES.review.min ? before : LAYOUT_SIZES.review.default,
        sideClosed: fit?.collapseSide ?? false,
      });
    fit?.collapseSide && layoutApi.getState().dispatch({ type: "collapsedChanged", pane: "side", collapsed: true });
    fit && review?.resize(fit.review);
    const leaving = !active && saved.current !== null;
    const restore = leaving ? saved.current : null;
    leaving && (saved.current = null);
    restore && review && !review.isCollapsed() && review.resize(restore.review);
    restore?.sideClosed && layoutApi.getState().dispatch({ type: "collapsedChanged", pane: "side", collapsed: false });
  }, [active, reviewRef, sideRef, layoutApi]);
};

// 프리셋·초기화의 폭 적용 (LY-05): 접힘이 먼저 반영된 다음 프레임에 맞춤 (접힌 패널은 건드리지 않음)
const usePresetSizes = (sideRef: ReturnType<typeof usePanelRef>, reviewRef: ReturnType<typeof usePanelRef>): void => {
  const request = useLayoutStore((state) => state.sizeRequest);
  useEffect(() => {
    const frame = request
      ? requestAnimationFrame(() => {
          const sizes = presetSizes(request.kind, window.innerWidth);
          const side = sideRef.current;
          const review = reviewRef.current;
          side && !side.isCollapsed() && side.resize(sizes.side);
          sizes.review !== null && review && !review.isCollapsed() && review.resize(sizes.review);
        })
      : null;
    return () => {
      frame !== null && cancelAnimationFrame(frame);
    };
  }, [request, sideRef, reviewRef]);
};

// 패널 크기는 그룹 반올림으로 1~2px 흔들림: 최소 너비 판정 여유
const MIN_SLACK = 8;

/**
 * 하단 패널 최대화 (목업 09-04): 에디터 카드를 접어 하단 패널이 검토 열 전체 — 검토 열 폭·에디터 상태는 그대로
 * 풀면 에디터를 다시 펼치고 하단 패널을 기본 비율로 (탭이 없어 에디터가 원래 숨은 경우는 그대로)
 */
const useBottomMaximize = (
  maximized: boolean,
  hideEditor: boolean,
  editorRef: ReturnType<typeof usePanelRef>,
  bottomRef: ReturnType<typeof usePanelRef>,
): void => {
  const previous = useRef(maximized);
  useEffect(() => {
    const changed = previous.current !== maximized;
    previous.current = maximized;
    // 하단 패널이 같은 동작으로 막 펼쳐지는 중일 수 있어 다음 프레임에 맞춤
    const frame = changed
      ? requestAnimationFrame(() => {
          const editor = editorRef.current;
          const bottom = bottomRef.current;
          maximized && editor && !editor.isCollapsed() && editor.collapse();
          !maximized && !hideEditor && editor?.isCollapsed() && editor.expand();
          !maximized &&
            !hideEditor &&
            bottom &&
            !bottom.isCollapsed() &&
            bottom.resize(`${LAYOUT_SIZES.bottom.defaultPercent}%`);
        })
      : null;
    return () => {
      frame !== null && cancelAnimationFrame(frame);
    };
  }, [maximized, hideEditor, editorRef, bottomRef]);
};

/**
 * 탭이 없을 때 검토 열의 에디터 영역 (디자인 개선 P0-2): 하단 패널만 열려 있으면 접고 검토 열을 최소 너비로
 * 다시 보이면 검토 열을 기본 너비까지 되돌림 (사용자가 더 넓혀 두었으면 그대로)
 */
const useEditorPane = (
  hidden: boolean,
  reviewRef: ReturnType<typeof usePanelRef>,
  bottomRef: ReturnType<typeof usePanelRef>,
  reviewDefault: number | `${number}%`,
): ReturnType<typeof usePanelRef> => {
  const ref = usePanelRef();
  const layoutApi = useLayoutStore.useApi();
  const previous = useRef(hidden);
  useEffect(() => {
    const panel = ref.current;
    const review = reviewRef.current;
    const changed = previous.current !== hidden;
    previous.current = hidden;
    // 검토 열·하단 패널이 같은 동작으로 막 펼쳐지는 중일 수 있어 다음 프레임에 맞춤
    // 에디터를 다시 보이면 하단 패널을 기본 35%로 줄여 에디터가 나머지(65%)를 씀
    const frame = changed
      ? requestAnimationFrame(() => {
          const bottom = bottomRef.current;
          hidden && panel && !panel.isCollapsed() && panel.collapse();
          !hidden && panel?.isCollapsed() && panel.expand();
          !hidden && bottom && !bottom.isCollapsed() && bottom.resize(`${LAYOUT_SIZES.bottom.defaultPercent}%`);
          // 에디터가 접혀 있던 동안 하단은 접히지 못함(마지막 패널) — 스토어가 닫힘이면 에디터를 펼친 지금 접음
          // 기본 비율로 줄인 뒤 접음: 바로 접으면 다시 열 크기가 사이드 열 때의 100%로 남아 파일이 120px로 눌렸음
          const bottomClosed = layoutApi.getState().collapsed.bottom;
          !hidden && bottomClosed && bottom && !bottom.isCollapsed() && bottom.collapse();
          const width = review?.getSize().inPixels ?? 0;
          hidden && width > LAYOUT_SIZES.review.min && review?.resize(LAYOUT_SIZES.review.min);
          !hidden && width <= LAYOUT_SIZES.review.min + MIN_SLACK && review?.resize(reviewDefault);
        })
      : null;
    return () => {
      frame !== null && cancelAnimationFrame(frame);
    };
  }, [hidden, ref, reviewRef, bottomRef, reviewDefault, layoutApi]);
  return ref;
};

// 오버레이 구간 진입 시 사이드 패널을 접고, 벗어나면 진입 전 상태로 복원 (DS 10.2)
const useCompactSide = (mode: ResponsiveMode, sideOpen: boolean): void => {
  const dispatch = useLayoutStore((state) => state.dispatch);
  // 처음부터 좁은 창이면 진입으로 처리 (기준은 넓은 창)
  const previous = useRef<ResponsiveMode>("wide");
  const openBefore = useRef(sideOpen);
  useEffect(() => {
    const transition = compactTransition(previous.current, mode);
    previous.current = mode;
    transition === "enter" && (openBefore.current = sideOpen);
    transition === "enter" && dispatch({ type: "collapsedChanged", pane: "side", collapsed: true });
    transition === "exit" && dispatch({ type: "collapsedChanged", pane: "side", collapsed: !openBefore.current });
  }, [mode, sideOpen, dispatch]);
};

// 패널을 접을 때 그 안에 남은 포커스를 들어오기 전 자리로 (목업 09-01 "다시 ⌃` = 닫고 이전 포커스로")
// 접힌 패널은 DOM에 남아(터미널 keepMounted) 포커스도 남음 — 보이지 않는 셸·편집기에 글자가 들어가고 ⏎면 실행됐음
const useFocusReturnOnCollapse = (ref: React.RefObject<HTMLElement | null>, collapsed: boolean): void => {
  const back = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const record = (event: FocusEvent): void => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      target && !ref.current?.contains(target) && (back.current = target);
    };
    document.addEventListener("focusin", record);
    return () => document.removeEventListener("focusin", record);
  }, [ref]);
  useEffect(() => {
    const target = collapsed ? collapsedFocusTarget(document.activeElement, ref.current, back.current) : null;
    target === "back" && back.current?.focus();
    target === "composer" && requestComposerFocus();
  }, [collapsed, ref]);
};

/**
 * 패널 그룹 id (화면 하나에 작업 공간 여러 개): react-resizable-panels는 그룹을 문서 전체에서 id로 찾으므로
 * 작업 공간마다 달라야 함 — 같으면 숨긴 작업 공간의 그룹을 잡아 하단 패널이 0 높이로 열렸음. 저장소 폴더 작업 공간은 그대로
 */
const groupIdOf = (name: "main" | "review", scope: WorkspaceScope): string =>
  scope === DEFAULT_SCOPE ? name : `${name}:${scope.id}`;

// 접히는 넘침 = 최소의 절반 (react-resizable-panels가 접는 지점) — 대화는 접히지 않음
const SIDE_COLLAPSE = { before: LAYOUT_SIZES.side.min / 2 } as const;
const REVIEW_COLLAPSE = { after: LAYOUT_SIZES.review.min / 2 } as const;
// 위 = 에디터, 아래 = 하단 패널 (둘 다 최소 120)
const BOTTOM_COLLAPSE = { before: LAYOUT_SIZES.bottom.minPx / 2, after: LAYOUT_SIZES.bottom.minPx / 2 } as const;

// 좁은 창의 사이드 패널: 대화 위에 떠서 열림, 바깥 클릭·Esc로 닫힘
const SideOverlay: React.FC<{ readonly onClose: () => void; readonly children: React.ReactNode }> = ({
  onClose,
  children,
}) => {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => void (event.key === "Escape" && onClose());
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const panelRef = useRef<HTMLElement>(null);
  // 열면 안으로 포커스, 닫히면 연 자리로 — 키보드로 열면 Tab이 제목 표시줄로 새고, 닫으면 포커스가 body로 사라졌음
  useEffect(() => {
    const panel = panelRef.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // 열림 전환과 같은 프레임에 옮기면 내용이 아직 그려지지 않았을 수 있음
    const frame = requestAnimationFrame(() => panel && overlayFocusTarget(panel)?.focus());
    return () => {
      cancelAnimationFrame(frame);
      shouldRestoreFocus(document.activeElement, document.body, panel) && opener?.isConnected && opener.focus();
    };
  }, []);
  return (
    <>
      <button
        type="button"
        aria-label="사이드 패널 닫기"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-y-0 right-0 left-(--activitybar-w) z-10 cursor-default"
      />
      <aside
        ref={panelRef}
        data-component="SidePanel"
        data-overlay
        className={cn(
          "absolute inset-y-0 left-(--activitybar-w) z-20 flex min-h-0 w-(--side-overlay-w) flex-col rounded-r-pane glass-l3",
          // 왼쪽에서 살짝 밀려 나옴 (튀어나오지 않게, 동작 줄이기면 a11y.css가 즉시로)
          "transition duration-(--duration-base) ease-standard starting:-translate-x-2 starting:opacity-0",
        )}
      >
        {children}
      </aside>
    </>
  );
};

/**
 * 대화 중심 앱 셸 (DS 10.1): 액티비티 바 · 사이드 · 대화 · 검토(에디터 + 하단)
 * 크기는 px (react-resizable-panels 숫자 = px), 그룹 레이아웃은 스토어가 보관
 */
export const AppShell: React.FC<AppShellProps> = ({
  projectName,
  switcher,
  onOpenPalette,
  branch,
  onOpenSettings,
  activityBadges,
  side,
  chat,
  review,
  bottom,
  status,
  rail,
  contextLine,
  overview,
}) => {
  const scope = useScope();
  const groups = useLayoutStore((state) => state.groups);
  const dispatch = useLayoutStore((state) => state.dispatch);
  const mode = useResponsiveMode();
  const compact = mode === "compact" || mode === "narrow";
  const sideOpen = !useLayoutStore((state) => state.collapsed.side);
  const reviewCollapsed = useLayoutStore((state) => state.collapsed.review);
  const bottomCollapsed = useLayoutStore((state) => state.collapsed.bottom);
  useCompactSide(mode, sideOpen);
  const sideRef = useRef<HTMLElement>(null);
  const reviewRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  useFocusReturnOnCollapse(sideRef, !sideOpen);
  useFocusReturnOnCollapse(reviewRef, reviewCollapsed);
  useFocusReturnOnCollapse(bottomRef, bottomCollapsed);
  const sidePanel = useCollapsiblePanel("side", sideDefaultFor(mode), compact);
  const hideEditor = useLayoutStore((state) => state.editorCollapsed);
  // 탭 없이 하단만 열면 검토 열은 최소 너비로 펼침 (DS 10.1)
  const reviewPanel = useCollapsiblePanel("review", hideEditor ? LAYOUT_SIZES.review.min : reviewDefaultFor(mode));
  const bottomPanel = useCollapsiblePanel("bottom", `${LAYOUT_SIZES.bottom.defaultPercent}%`);
  const editorPanel = useEditorPane(hideEditor, reviewPanel.panelRef, bottomPanel.panelRef, reviewDefaultFor(mode));
  const bottomMaximized = useLayoutStore((state) => state.bottomMaximized);
  useBottomMaximize(bottomMaximized, hideEditor, editorPanel, bottomPanel.panelRef);
  useUsageReviewWidth(reviewPanel.panelRef, sidePanel.panelRef);
  usePresetSizes(sidePanel.panelRef, reviewPanel.panelRef);
  // 끄는 동안 크기 툴팁 (목업 02-03): 대화 열은 접히지 않아 크기만 읽음
  const chatPanel = usePanelRef();
  const px = (ref: ReturnType<typeof usePanelRef>): number => ref.current?.getSize().inPixels ?? 0;
  const sideSizes = (): string =>
    splitSizeText(
      { label: "사이드", px: px(sidePanel.panelRef), min: LAYOUT_SIZES.side.min },
      { label: "대화", px: px(chatPanel), min: LAYOUT_SIZES.chat.min },
    );
  const reviewSizes = (): string =>
    splitSizeText(
      { label: "대화", px: px(chatPanel), min: LAYOUT_SIZES.chat.min },
      { label: "검토", px: px(reviewPanel.panelRef), min: LAYOUT_SIZES.review.min },
    );
  const bottomSizes = (): string =>
    splitSizeText(
      { label: "에디터", px: px(editorPanel), min: LAYOUT_SIZES.bottom.minPx },
      { label: "하단 패널", px: px(bottomPanel.panelRef), min: LAYOUT_SIZES.bottom.minPx },
    );

  return (
    <div data-component="AppShell" data-responsive={mode} className="flex min-h-0 flex-1 flex-col">
      <TitleBar
        {...(projectName ? { projectName } : {})}
        {...(switcher ? { switcher } : {})}
        {...(onOpenPalette ? { onOpenPalette } : {})}
        {...(branch ? { branch } : {})}
      />
      {contextLine}
      <div className="relative flex min-h-0 flex-1">
        {rail}
        {overview}
        <div className={cn("relative flex min-h-0 min-w-0 flex-1", overview ? "hidden" : "")}>
          <ActivityBar
            {...(onOpenSettings ? { onOpenSettings } : {})}
            {...(activityBadges ? { badges: activityBadges } : {})}
          />
          {compact && sideOpen && (
            <SideOverlay onClose={() => dispatch({ type: "toggle", pane: "side" })}>
              <PanelBoundary area="사이드 패널">{side}</PanelBoundary>
            </SideOverlay>
          )}
          <Group
            id={groupIdOf("main", scope)}
            orientation="horizontal"
            // 검토 패널이 접히면 남는 스플리터(6px)가 오른쪽 여백을 대신함: 왼쪽 간격과 같은 6px
            className={cn("min-w-0 flex-1 py-pane-gap", !reviewCollapsed && "pr-pane-gap")}
            {...(groups.main ? { defaultLayout: groups.main } : {})}
            onLayoutChanged={(layout) => dispatch({ type: "groupLayout", group: "main", layout })}
          >
            <Panel
              id="side"
              collapsible
              collapsedSize={0}
              defaultSize={sideDefaultFor(mode)}
              minSize={LAYOUT_SIZES.side.min}
              maxSize={LAYOUT_SIZES.side.max}
              groupResizeBehavior="preserve-pixel-size"
              panelRef={sidePanel.panelRef}
              onResize={sidePanel.onResize}
            >
              {/* L0: 창 vibrancy가 비치는 사이드 패널 (가장자리에 붙음) */}
              <aside ref={sideRef} data-component="SidePanel" className="flex size-full min-h-0 flex-col">
                {!compact && <PanelBoundary area="사이드 패널">{side}</PanelBoundary>}
              </aside>
            </Panel>
            <Splitter
              label="사이드 패널 크기"
              onStep={(delta) => sidePanel.step(delta, 1)}
              sizeText={sideSizes}
              collapse={SIDE_COLLAPSE}
            />
            <Panel id="chat" minSize={LAYOUT_SIZES.chat.min} panelRef={chatPanel}>
              <Pane label="대화">
                <PanelBoundary area="대화">{chat}</PanelBoundary>
              </Pane>
            </Panel>
            <Splitter
              label="검토 패널 크기"
              onStep={(delta) => reviewPanel.step(delta, -1)}
              sizeText={reviewSizes}
              collapse={REVIEW_COLLAPSE}
            />
            <Panel
              id="review"
              collapsible
              collapsedSize={0}
              defaultSize={reviewDefaultFor(mode)}
              minSize={LAYOUT_SIZES.review.min}
              groupResizeBehavior="preserve-pixel-size"
              panelRef={reviewPanel.panelRef}
              onResize={reviewPanel.onResize}
            >
              <div ref={reviewRef} className="size-full">
                <Group
                  id={groupIdOf("review", scope)}
                  orientation="vertical"
                  className="size-full"
                  {...(groups.review ? { defaultLayout: groups.review } : {})}
                  // 최대화·터미널 사이드 열 배치는 기억하지 않음 (다시 열면 에디터가 접힌 채 시작하지 않게)
                  onLayoutChanged={(layout) =>
                    bottomMaximized || hideEditor || dispatch({ type: "groupLayout", group: "review", layout })
                  }
                >
                  <Panel
                    id="editor"
                    collapsible
                    collapsedSize={0}
                    minSize={LAYOUT_SIZES.bottom.minPx}
                    panelRef={editorPanel}
                  >
                    <Pane label="검토">
                      <PanelBoundary area="검토">{review}</PanelBoundary>
                    </Pane>
                  </Panel>
                  {/* 에디터를 접으면 하단 패널 위에 간격이 남지 않게 스플리터도 뺌 (대화 패널과 윗선을 맞춤) */}
                  {!hideEditor && !bottomMaximized && (
                    <Splitter
                      orientation="vertical"
                      label="하단 패널 크기"
                      onStep={(delta) => bottomPanel.step(delta, -1)}
                      sizeText={bottomSizes}
                      collapse={BOTTOM_COLLAPSE}
                    />
                  )}
                  <Panel
                    id="bottom"
                    collapsible
                    collapsedSize={0}
                    defaultSize={`${LAYOUT_SIZES.bottom.defaultPercent}`}
                    minSize={LAYOUT_SIZES.bottom.minPx}
                    // 에디터를 접으면 하단 패널이 열 전체를 씀 (80% 제한이 남으면 나머지를 에디터가 다시 차지)
                    maxSize={hideEditor || bottomMaximized ? "100" : `${LAYOUT_SIZES.bottom.maxPercent}`}
                    panelRef={bottomPanel.panelRef}
                    onResize={bottomPanel.onResize}
                  >
                    <div ref={bottomRef} className="size-full">
                      <Pane label="하단 패널">
                        <PanelBoundary area="하단 패널">{bottom}</PanelBoundary>
                      </Pane>
                    </div>
                  </Panel>
                </Group>
              </div>
            </Panel>
          </Group>
        </div>
      </div>
      {status}
    </div>
  );
};
