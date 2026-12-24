import { describe, expect, it } from "vitest";
import {
  LAYOUT_SIZES,
  claudeMayOpenReview,
  type LayoutState,
  compactTransition,
  fitToWidth,
  editorHidden,
  initialLayout,
  layoutReducer,
  toSavedLayout,
  responsiveMode,
  reviewDefaultFor,
  sideDefaultFor,
  usageReviewFit,
  presetSizes,
} from "./layout.mts";

const apply = (state: LayoutState, ...actions: Parameters<typeof layoutReducer>[1][]): LayoutState =>
  actions.reduce(layoutReducer, state);

describe("layoutReducer", () => {
  it("⌘B·⌘J·⌃`는 사이드·검토·하단 패널을 토글한다", () => {
    const state = apply(initialLayout, { type: "toggle", pane: "side" }, { type: "toggle", pane: "review" });
    expect(state.collapsed).toEqual({ side: true, review: false, bottom: true });
    expect(apply(state, { type: "toggle", pane: "bottom" }).collapsed.bottom).toBe(false);
  });

  it("하단 패널을 펼치면 그 패널을 담은 검토 패널도 펼친다", () => {
    expect(apply(initialLayout, { type: "toggle", pane: "bottom" }).collapsed).toEqual({
      side: false,
      review: false,
      bottom: false,
    });
    expect(apply(initialLayout, { type: "bottomTab", tab: "terminal", reveal: true }).collapsed.review).toBe(false);
  });

  it("문제 탭 선택: reveal이면 접힌 하단 패널을 펼치고, 탭만 바꾸면 접힘 유지", () => {
    const revealed = apply(initialLayout, { type: "bottomTab", tab: "problems", reveal: true });
    expect([revealed.bottomTab, revealed.collapsed.bottom]).toEqual(["problems", false]);
    const quiet = apply(initialLayout, { type: "bottomTab", tab: "problems" });
    expect([quiet.bottomTab, quiet.collapsed.bottom]).toEqual(["problems", true]);
  });

  it("검토 패널은 접힌 채 시작하고, 파일을 열면 펼쳐진다 (DS 10.1, LY-04)", () => {
    expect(initialLayout.collapsed.review).toBe(true);
    expect(apply(initialLayout, { type: "fileOpened" }).collapsed.review).toBe(false);
  });

  it("Claude가 바꾼 파일은 자동으로 열 수 있지만, 사용자가 접어 두었으면 열지 않는다", () => {
    expect(claudeMayOpenReview(initialLayout)).toBe(true);
    const dismissed = apply(initialLayout, { type: "toggle", pane: "review" }, { type: "toggle", pane: "review" });
    expect(dismissed.reviewDismissed).toBe(true);
    expect(claudeMayOpenReview(dismissed)).toBe(false);
    // 사용자가 파일을 열면 다시 Claude 변경에도 펼쳐짐
    expect(apply(dismissed, { type: "fileOpened" }).reviewDismissed).toBe(false);
  });

  it("같은 액티비티를 다시 누르면 사이드 패널을 접고, 다른 액티비티는 펼치며 전환한다", () => {
    const toGit = apply(initialLayout, { type: "activity", activity: "git" });
    expect(toGit).toMatchObject({ activity: "git", collapsed: { side: false } });
    expect(apply(toGit, { type: "activity", activity: "git" }).collapsed.side).toBe(true);
    const reopened = apply(toGit, { type: "activity", activity: "git" }, { type: "activity", activity: "explorer" });
    expect(reopened).toMatchObject({ activity: "explorer", collapsed: { side: false } });
  });

  it("대화 개요 열은 사이드 패널·액티비티와 따로 여닫고, 프로젝트별로 기억한다", () => {
    const opened = apply(initialLayout, { type: "toggleOverview" });
    expect(opened).toMatchObject({ overviewOpen: true, activity: "explorer", collapsed: initialLayout.collapsed });
    expect(apply(opened, { type: "toggleOverview" }).overviewOpen).toBe(false);
    expect(apply(opened, { type: "activity", activity: "git" }).overviewOpen).toBe(true);
    expect(toSavedLayout(opened)).toMatchObject({ overviewOpen: true });
    expect(apply(initialLayout, { type: "restore", saved: toSavedLayout(opened) }).overviewOpen).toBe(true);
    // 개요 값이 없던 옛 저장값은 닫힌 채
    expect(apply(initialLayout, { type: "restore", saved: { collapsed: {} } }).overviewOpen).toBe(false);
  });

  it("프리셋: 대화 집중은 검토 접힘, 균형은 기본, 검토 집중은 검토 펼침 + 대화 최소 (LY-05)", () => {
    expect(apply(initialLayout, { type: "preset", preset: "chat" }).collapsed.review).toBe(true);
    const review = apply(initialLayout, { type: "preset", preset: "review" });
    expect(review).toMatchObject({ preset: "review", collapsed: { review: false } });
    const balanced = apply(review, { type: "toggle", pane: "side" }, { type: "preset", preset: "balanced" });
    expect(balanced.collapsed).toEqual({ side: false, review: false, bottom: true });
  });

  it("드래그로 접힘·펼침이 바뀌면 상태를 맞추고, 같은 값이면 같은 참조를 돌려준다", () => {
    const dragged = apply(initialLayout, { type: "collapsedChanged", pane: "review", collapsed: true });
    expect(dragged.collapsed.review).toBe(true);
    expect(layoutReducer(dragged, { type: "collapsedChanged", pane: "review", collapsed: true })).toBe(dragged);
  });

  it("사용자가 패널을 직접 바꾸면 프리셋 표시가 사라진다", () => {
    const state = apply(initialLayout, { type: "preset", preset: "chat" }, { type: "toggle", pane: "side" });
    expect(state.preset).toBeNull();
  });

  it("그룹 레이아웃 저장값을 그대로 보관하고 restore로 복원한다 (LY-03)", () => {
    const changed = apply(initialLayout, {
      type: "groupLayout",
      group: "main",
      layout: { side: 20, chat: 45, review: 35 },
    });
    expect(changed.groups.main).toEqual({ side: 20, chat: 45, review: 35 });
    const restored = apply(initialLayout, {
      type: "restore",
      saved: { collapsed: { side: true }, groups: changed.groups },
    });
    // 검토 패널은 저장값과 무관하게 접힌 채 시작
    const withReview = apply(initialLayout, { type: "restore", saved: { collapsed: { review: false } } });
    expect(withReview.collapsed.review).toBe(true);
    expect(restored).toMatchObject({
      collapsed: { side: true, review: true, bottom: true },
      groups: { main: { side: 20, chat: 80, review: 0 } },
    });
  });

  it("하단은 검토 열과 함께 접힌 채 시작 (보이지 않는 터미널이 열림으로 남지 않게)", () => {
    const restored = apply(initialLayout, { type: "restore", saved: { collapsed: { review: false, bottom: false } } });
    expect(restored.collapsed).toMatchObject({ review: true, bottom: true });
  });

  it("에디터가 0인 세로 배치(터미널 사이드 열)는 이어받지 않음", () => {
    const sideColumn = apply(initialLayout, {
      type: "restore",
      saved: { groups: { main: { side: 15, chat: 85, review: 0 }, review: { editor: 0, bottom: 100 } } },
    });
    expect(sideColumn.groups.review).toBeUndefined();
    expect(sideColumn.groups.main).toEqual({ side: 15, chat: 85, review: 0 });
    const normal = apply(initialLayout, { type: "restore", saved: { groups: { review: { editor: 65, bottom: 35 } } } });
    expect(normal.groups.review).toEqual({ editor: 65, bottom: 35 });
  });

  it("손상된 저장값은 무시하고 기본값을 쓴다", () => {
    expect(apply(initialLayout, { type: "restore", saved: { collapsed: "x" } })).toEqual(initialLayout);
    expect(apply(initialLayout, { type: "restore", saved: null })).toEqual(initialLayout);
  });
});

describe("fitToWidth", () => {
  const wide = { side: 240, review: 500 };

  it("여유가 있으면 요청 크기를 그대로 쓴다", () => {
    expect(fitToWidth(wide, 1440)).toEqual({ side: 240, chat: 1440 - 44 - 240 - 500, review: 500 });
  });

  it("창이 줄면 검토 → 사이드 → 대화 순으로 최소 크기까지 줄인다 (DS 10.5)", () => {
    // 가용 = 창 − 액티비티 바. 검토부터 360까지
    expect(fitToWidth(wide, 44 + 240 + 420 + 400)).toEqual({ side: 240, chat: 420, review: 400 });
    // 검토가 최소에 닿으면 사이드
    expect(fitToWidth(wide, 44 + 200 + 420 + 360)).toEqual({ side: 200, chat: 420, review: 360 });
    // 둘 다 최소면 대화가 최소 아래로 (창 최소 1024에서는 발생하지 않음)
    expect(fitToWidth(wide, 44 + 180 + 300 + 360)).toEqual({ side: 180, chat: 300, review: 360 });
  });

  it("접힌 패널은 0으로 계산한다", () => {
    expect(fitToWidth({ side: 0, review: 500 }, 1024)).toEqual({ side: 0, chat: 1024 - 44 - 500, review: 500 });
  });
});

describe("responsiveMode (DS 10.2)", () => {
  it.each([
    [2560, "xwide"],
    [1920, "xwide"],
    [1600, "wide"],
    [1440, "wide"],
    [1300, "regular"],
    [1100, "compact"],
    [900, "narrow"],
  ] as const)("%d px → %s", (width, mode) => expect(responsiveMode(width)).toBe(mode));

  it("크기 상수는 DS 10.1 표와 같다", () => {
    expect(LAYOUT_SIZES).toMatchObject({
      activityBar: 44,
      side: { default: 240, min: 180, max: 480 },
      chat: { min: 420 },
      review: { default: 500, min: 360 },
    });
  });
});

describe("compactTransition · reviewDefaultFor (DS 10.2)", () => {
  it("오버레이 구간 진입·이탈만 알림", () => {
    expect(compactTransition("wide", "compact")).toBe("enter");
    expect(compactTransition("compact", "regular")).toBe("exit");
    expect(compactTransition("compact", "narrow")).toBeNull();
    expect(compactTransition("wide", "regular")).toBeNull();
  });

  it("1440px 미만은 검토 패널 기본 480px", () => {
    expect(reviewDefaultFor("wide")).toBe(500);
    expect(reviewDefaultFor("regular")).toBe(480);
  });

  it("1920px 이상은 검토 패널 38%, 사이드 패널 280px", () => {
    expect(reviewDefaultFor("xwide")).toBe("38%");
    expect(sideDefaultFor("xwide")).toBe(280);
    expect(sideDefaultFor("wide")).toBe(240);
  });
});

describe("빈 검토 패널 (디자인 개선 P0-2)", () => {
  const terminalOnly = apply(initialLayout, { type: "toggle", pane: "bottom" });

  it("탭 없이 터미널을 열면 에디터 영역을 접고 하단이 검토 열 전체를 씀", () => {
    expect(terminalOnly.collapsed.review).toBe(false);
    expect(editorHidden(terminalOnly)).toBe(true);
  });

  it("파일을 열면 에디터 영역이 다시 보임", () => {
    expect(editorHidden(apply(terminalOnly, { type: "editorTabs", count: 1 }))).toBe(false);
  });

  it("탭도 하단도 없이 검토 패널만 열면 빈 상태 안내를 위해 에디터를 접지 않음", () => {
    expect(editorHidden(apply(initialLayout, { type: "toggle", pane: "review" }))).toBe(false);
  });

  it("마지막 탭을 닫고 하단도 닫혀 있으면 검토 패널을 접되 사용자 접음으로 치지 않음", () => {
    const opened = apply(initialLayout, { type: "fileOpened" }, { type: "editorTabs", count: 1 });
    const closed = apply(opened, { type: "editorTabs", count: 0 });
    expect(closed.collapsed.review).toBe(true);
    expect(closed.reviewDismissed).toBe(false);
    expect(claudeMayOpenReview(closed)).toBe(true);
  });

  it("마지막 탭을 닫아도 하단이 열려 있으면 검토 패널 유지 (하단이 열 전체로)", () => {
    const opened = apply(terminalOnly, { type: "editorTabs", count: 2 });
    const closed = apply(opened, { type: "editorTabs", count: 0 });
    expect(closed.collapsed.review).toBe(false);
    expect(editorHidden(closed)).toBe(true);
  });

  it("터미널 사이드 열에서 하단을 닫으면 열도 접음 (사용자가 검토를 접은 것은 아님), 다시 열면 둘 다", () => {
    const closed = apply(terminalOnly, { type: "toggle", pane: "bottom" });
    expect(closed.collapsed).toMatchObject({ review: true, bottom: true });
    expect(closed.reviewDismissed).toBe(false);
    expect(apply(closed, { type: "toggle", pane: "bottom" }).collapsed).toMatchObject({ review: false, bottom: false });
  });

  it("터미널 사이드 열에서 검토 열을 닫으면 하단도 닫음 (보이지 않는 터미널이 열림으로 남지 않게)", () => {
    const closed = apply(terminalOnly, { type: "toggle", pane: "review" });
    expect(closed.collapsed).toMatchObject({ review: true, bottom: true });
  });

  it("파일이 열려 있으면 하단만 닫음", () => {
    const withFile = apply(terminalOnly, { type: "editorTabs", count: 1 });
    expect(apply(withFile, { type: "toggle", pane: "bottom" }).collapsed).toMatchObject({
      review: false,
      bottom: true,
    });
  });

  it("에디터 접힘은 검토 열이 접힌 동안 바뀌지 않음 (보이지 않는 열에서 패널을 접고 펴지 않게)", () => {
    expect(terminalOnly.editorCollapsed).toBe(true);
    const closed = apply(terminalOnly, { type: "toggle", pane: "bottom" });
    expect(editorHidden(closed)).toBe(false);
    expect(closed.editorCollapsed).toBe(true);
    // 파일을 열어 열이 펼쳐지면 에디터를 보임
    const opened = apply(closed, { type: "editorTabs", count: 1 }, { type: "fileOpened" });
    expect(opened.editorCollapsed).toBe(false);
  });

  it("탭 수가 바뀌어도 비었는지가 같으면 같은 참조", () => {
    const opened = apply(initialLayout, { type: "editorTabs", count: 1 });
    expect(layoutReducer(opened, { type: "editorTabs", count: 3 })).toBe(opened);
  });
});

describe("usageReviewFit (목업 11-08)", () => {
  it("검토를 760으로, 창이 모자라면 사이드를 접고, 그래도 모자라면 대화 최소 420을 지키는 만큼만", () => {
    // 1440: 44 + 240 + 420 + 760 > 1440 → 사이드 접고 760
    expect(usageReviewFit(500, 240, 1440)).toEqual({ review: 760, collapseSide: true });
    // 1920: 넉넉하면 사이드 그대로
    expect(usageReviewFit(500, 240, 1920)).toEqual({ review: 760, collapseSide: false });
    // 이미 더 넓으면 그대로
    expect(usageReviewFit(900, 0, 1920)).toEqual({ review: 900, collapseSide: false });
    // 1100: 사이드 접어도 760은 안 됨 → 1100 − 44 − 420 = 636
    expect(usageReviewFit(480, 240, 1100)).toEqual({ review: 636, collapseSide: true });
  });
});

describe("프리셋·초기화 폭 (LY-05)", () => {
  it("프리셋·초기화는 폭 요청 번호를 올리고, 초기화는 사이드를 펼치되 검토·하단 열림은 그대로", () => {
    const opened = layoutReducer(
      { ...initialLayout, collapsed: { side: true, review: false, bottom: false } },
      {
        type: "preset",
        preset: "review",
      },
    );
    expect(opened.sizeRequest).toEqual({ kind: "review", token: 1 });
    const reset = layoutReducer(
      { ...opened, collapsed: { side: true, review: false, bottom: false } },
      { type: "resetLayout" },
    );
    expect(reset.collapsed).toEqual({ side: false, review: false, bottom: false });
    expect([reset.preset, reset.sizeRequest]).toEqual([null, { kind: "reset", token: 2 }]);
  });

  it("1440 창: 검토 집중은 대화 최소 420을 남기고, 균형·초기화는 기본 500, 대화 집중은 검토를 건드리지 않음", () => {
    expect(presetSizes("review", 1440)).toEqual({ side: 240, review: 1440 - 44 - 240 - 420 });
    expect(presetSizes("balanced", 1440)).toEqual({ side: 240, review: 500 });
    expect(presetSizes("reset", 1440)).toEqual({ side: 240, review: 500 });
    expect(presetSizes("chat", 1440)).toEqual({ side: 240, review: null });
  });
});

describe("설정 › 레이아웃 (목업 12-10)", () => {
  const withPrefs = (prefs: Partial<typeof initialLayout.prefs>) =>
    layoutReducer(initialLayout, { type: "prefs", prefs: { ...initialLayout.prefs, ...prefs } });

  it("파일을 열면 검토 펼치기를 끄면 접힌 채, Claude도 자동으로 열지 않음", () => {
    const off = withPrefs({ autoOpenReview: false });
    expect(layoutReducer(off, { type: "fileOpened" }).collapsed.review).toBe(true);
    expect(claudeMayOpenReview(off)).toBe(false);
    expect(layoutReducer(withPrefs({}), { type: "fileOpened" }).collapsed.review).toBe(false);
  });

  it("기본 프리셋 대화 집중이면 Claude가 검토를 열지 않고, 검토 집중이면 처음 펼칠 때만 최대 폭 요청", () => {
    expect(claudeMayOpenReview(withPrefs({ defaultPreset: "chat" }))).toBe(false);
    expect(claudeMayOpenReview(withPrefs({ defaultPreset: "balanced" }))).toBe(true);
    const first = layoutReducer(withPrefs({ defaultPreset: "review" }), { type: "fileOpened" });
    expect(first.sizeRequest).toEqual({ kind: "review", token: 1 });
    const again = layoutReducer(layoutReducer(first, { type: "toggle", pane: "review" }), { type: "fileOpened" });
    expect(again.sizeRequest).toEqual({ kind: "review", token: 1 });
  });
});

describe("하단 패널 최대화 (목업 09-04)", () => {
  const max = (state: LayoutState): LayoutState => layoutReducer(state, { type: "toggleBottomMaximize" });

  it("토글: 접혀 있으면 펼치면서 최대화, 다시 누르면 풂", () => {
    const opened = max(initialLayout);
    expect(opened.bottomMaximized).toBe(true);
    expect(opened.collapsed.bottom).toBe(false);
    expect(max(opened).bottomMaximized).toBe(false);
  });

  it("하단 패널·검토 열을 접거나 파일을 열면 풂", () => {
    const opened = max(initialLayout);
    expect(layoutReducer(opened, { type: "toggle", pane: "bottom" }).bottomMaximized).toBe(false);
    expect(layoutReducer(opened, { type: "toggle", pane: "review" }).bottomMaximized).toBe(false);
    expect(layoutReducer(opened, { type: "fileOpened" }).bottomMaximized).toBe(false);
    // 사이드 패널은 상관없음
    expect(layoutReducer(opened, { type: "toggle", pane: "side" }).bottomMaximized).toBe(true);
  });
});
