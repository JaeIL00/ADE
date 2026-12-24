import { describe, expect, it } from "vitest";
import { previewTargets } from "#shared/domain/preview.mts";
import { createScope } from "../../stores/scope.mts";
import { useLayoutStore } from "../../stores/layout.mts";
import type { ChatApproval, ChatQuestion } from "../../stores/chat.mts";
import {
  INPUT_HEIGHT,
  type PickResult,
  capsuleStatusOf,
  captureRect,
  effectiveTarget,
  enterLayoutActions,
  exitLayoutActions,
  appAccepted,
  initialPreview,
  probePortsOf,
  dragOverlaySize,
  overlayDock,
  overlayHeightOf,
  overlayRectOf,
  overlaySizeText,
  overlayTitleOf,
  openTabsMatching,
  overlayWidthOf,
  pickActionOf,
  pickChipOf,
  pickHintOf,
  hintActionOf,
  sameScreen,
  uiTargetOfPick,
  pickModeOnLoad,
  placeInput,
  previewReducer,
  rectsOverlap,
  screenshotAttachment,
  seeThroughOf,
  previewTargetOfUrl,
  targetOfInput,
  turnEventOf,
  endedPins,
  toggleUiMode,
  usePreviewStore,
} from "./preview-model.mts";

describe("previewReducer", () => {
  it("켜면 레이아웃을 기억하고, 끄면 선택 상태도 끔", () => {
    const on = previewReducer(initialPreview, { type: "toggle", layout: { reviewCollapsed: false, activity: "git" } });
    expect(on.on).toBe(true);
    expect(on.saved).toEqual({ reviewCollapsed: false, activity: "git" });
    expect(exitLayoutActions(on.saved ?? { reviewCollapsed: true, activity: "explorer" })).toContainEqual({
      type: "activity",
      activity: "git",
    });
    const picking = previewReducer(previewReducer(on, { type: "overlay", open: true }), {
      type: "pickMode",
      on: true,
    });
    const off = previewReducer(picking, { type: "toggle", layout: { reviewCollapsed: true, activity: "explorer" } });
    expect(off.on).toBe(false);
    expect(off.overlay).toBe("closed");
    expect(off.pickMode).toBe(false);
    expect(off.saved).toBeNull();
  });

  it("죽은 포트는 한 번만 기록", () => {
    const on = previewReducer(initialPreview, { type: "toggle", layout: { reviewCollapsed: true, activity: "git" } });
    const dead = previewReducer(on, { type: "portDead", port: 5173 });
    expect(dead.dead).toEqual([5173]);
    expect(previewReducer(dead, { type: "portDead", port: 5173 }).dead).toEqual([5173]);
  });

  it("navigate는 대상을 바꿈", () => {
    expect(
      previewReducer(initialPreview, { type: "navigate", target: { kind: "web", port: 5173, path: "/" } }).target,
    ).toEqual({
      kind: "web",
      port: 5173,
      path: "/",
    });
  });

  it("다시 고른 포트는 죽은 목록에서 뺌", () => {
    const dead = previewReducer(initialPreview, { type: "portDead", port: 5173 });
    expect(
      previewReducer(dead, { type: "navigate", target: { kind: "electron", port: 5173, pageId: null } }).dead,
    ).toEqual([]);
  });

  it("UI 모드가 아니면 선택 상태를 켜지 않음", () => {
    expect(previewReducer(initialPreview, { type: "pickMode", on: true }).pickMode).toBe(false);
  });

  it("보내면·답이 필요하면 펼치고, 끝나도 그대로 (C16 자동 접힘 없음)", () => {
    const sent = previewReducer({ ...initialPreview, on: true }, { type: "turn", event: "sent" });
    expect(sent.overlay).toBe("open");
    expect(previewReducer(sent, { type: "turn", event: "ended" }).overlay).toBe("open");
    expect(previewReducer(initialPreview, { type: "turn", event: "needsAnswer" }).overlay).toBe("open");
    const closed = previewReducer(sent, { type: "overlay", open: false });
    expect(closed.overlay).toBe("closed");
    // 접혀 있었으면 끝나도 접힌 채 (캡슐 "완료")
    expect(previewReducer(closed, { type: "turn", event: "ended" }).overlay).toBe("closed");
  });

  it("새로 뜬 페이지에 보낼 선택 상태는 UI 모드일 때만", () => {
    const on = previewReducer(initialPreview, { type: "toggle", layout: { reviewCollapsed: true, activity: "git" } });
    expect(pickModeOnLoad(previewReducer(on, { type: "pickMode", on: true }))).toBe(true);
    expect(pickModeOnLoad(on)).toBe(false);
  });
});

describe("고른 대상", () => {
  const RECT = { x: 10, y: 20, width: 80, height: 30 };
  const ELEMENT = {
    tag: "button",
    classes: ["primary"],
    text: "로그인",
    path: "main > form > button",
    source: null,
    rect: RECT,
  };
  const on = previewReducer(initialPreview, { type: "toggle", layout: { reviewCollapsed: true, activity: "git" } });

  it("element·area를 기억하고 위치는 대상 사각형에서 시작", () => {
    const picked = previewReducer(on, pickActionOf({ kind: "element", element: ELEMENT }));
    expect(picked.pick).toEqual({ message: { kind: "element", element: ELEMENT }, stale: false, rect: RECT });
    const area = { x: 0, y: 0, width: 320, height: 160 };
    expect(previewReducer(on, pickActionOf({ kind: "area", rect: area, elements: [ELEMENT] })).pick?.rect).toEqual(
      area,
    );
  });

  it("moved는 위치만, stale은 표시만 바꾸고, 고른 게 없으면 그대로", () => {
    const picked = previewReducer(on, pickActionOf({ kind: "element", element: ELEMENT }));
    const moved = previewReducer(picked, pickActionOf({ kind: "moved", rect: { ...RECT, y: 5 } }));
    expect(moved.pick?.rect.y).toBe(5);
    expect(moved.pick?.message).toEqual(picked.pick?.message);
    expect(previewReducer(moved, pickActionOf({ kind: "stale" })).pick?.stale).toBe(true);
    expect(previewReducer(on, pickActionOf({ kind: "stale" }))).toBe(on);
    expect(previewReducer(on, pickActionOf({ kind: "moved", rect: RECT }))).toBe(on);
  });

  it("해제·UI 모드 끄기는 지우고, UI 모드가 아니면 받지 않음", () => {
    const picked = previewReducer(on, pickActionOf({ kind: "element", element: ELEMENT }));
    expect(previewReducer(picked, { type: "pickCleared" }).pick).toBeNull();
    expect(
      previewReducer(picked, { type: "toggle", layout: { reviewCollapsed: true, activity: "git" } }).pick,
    ).toBeNull();
    expect(previewReducer(initialPreview, pickActionOf({ kind: "element", element: ELEMENT })).pick).toBeNull();
  });

  it("마지막으로 고른 대상의 소스 연결 여부 (모르면 null, 영역은 하나라도 있으면 연결)", () => {
    expect(on.sourceLinked).toBeNull();
    const none = previewReducer(on, pickActionOf({ kind: "element", element: ELEMENT }));
    expect(none.sourceLinked).toBe(false);
    const linked = { ...ELEMENT, source: "src/App.tsx:12:3" };
    expect(previewReducer(none, pickActionOf({ kind: "element", element: linked })).sourceLinked).toBe(true);
    const rect = { x: 0, y: 0, width: 10, height: 10 };
    expect(previewReducer(on, pickActionOf({ kind: "area", rect, elements: [ELEMENT, linked] })).sourceLinked).toBe(
      true,
    );
    expect(previewReducer(on, pickActionOf({ kind: "area", rect, elements: [ELEMENT] })).sourceLinked).toBe(false);
    // 요소 없는 영역은 알 수 없음 → 그대로
    expect(previewReducer(none, pickActionOf({ kind: "area", rect, elements: [] })).sourceLinked).toBe(false);
    expect(previewReducer(none, { type: "pickCleared" }).sourceLinked).toBe(false);
  });

  it("mode 메시지는 선택 상태로", () => {
    expect(pickActionOf({ kind: "mode", on: false })).toEqual({ type: "pickMode", on: false });
    expect(previewReducer(on, pickActionOf({ kind: "mode", on: true })).pickMode).toBe(true);
  });
});

describe("레이아웃 동작", () => {
  it("들어가면 탐색기 + 검토 열 접음, 나가면 기억한 대로", () => {
    expect(enterLayoutActions()).toEqual([
      { type: "activity", activity: "explorer" },
      { type: "collapsedChanged", pane: "review", collapsed: true },
    ]);
    expect(exitLayoutActions({ reviewCollapsed: false, activity: "git" })).toEqual([
      { type: "activity", activity: "git" },
      { type: "collapsedChanged", pane: "review", collapsed: false },
    ]);
  });

  it("toggleUiMode: 탐색기가 이미 열려 있어도 사이드 패널을 닫지 않고, 나가면 원래대로", () => {
    const scope = createScope("ui-mode-test");
    const layout = useLayoutStore.of(scope);
    layout.getState().dispatch({ type: "collapsedChanged", pane: "review", collapsed: false });
    toggleUiMode(scope);
    expect(usePreviewStore.of(scope).getState().on).toBe(true);
    expect(layout.getState().activity).toBe("explorer");
    expect(layout.getState().collapsed.side).toBe(false);
    expect(layout.getState().collapsed.review).toBe(true);
    toggleUiMode(scope);
    expect(usePreviewStore.of(scope).getState().on).toBe(false);
    expect(layout.getState().collapsed.side).toBe(false);
    expect(layout.getState().collapsed.review).toBe(false);
  });
});

describe("프리뷰 대상", () => {
  it("주소 칸 입력을 루프백 대상으로", () => {
    expect(targetOfInput("5173", null)).toEqual({ kind: "web", port: 5173, path: "/" });
    expect(targetOfInput(" localhost:3000/login?a=1 ", null)).toEqual({ kind: "web", port: 3000, path: "/login?a=1" });
    expect(targetOfInput("http://127.0.0.1:8080/x#y", null)).toEqual({ kind: "web", port: 8080, path: "/x#y" });
    expect(targetOfInput("/dashboard", { kind: "web", port: 5173, path: "/" })).toEqual({
      kind: "web",
      port: 5173,
      path: "/dashboard",
    });
    expect(targetOfInput("/dashboard", null)).toBeNull();
    expect(targetOfInput("https://example.com", null)).toBeNull();
    expect(targetOfInput("file:///etc/passwd", null)).toBeNull();
    expect(previewTargetOfUrl("https://accounts.example.com/login")).toBeNull();
  });

  it("죽은 대상은 살아 있는 최근 후보로, 없으면 null (Review Focus 2)", () => {
    const target = { kind: "web", port: 5173, path: "/login" } as const;
    const web = (ports: readonly number[]) => previewTargets({ webPorts: ports, debugPorts: [], hiddenWebPorts: [] });
    expect(effectiveTarget({ target, dead: [] }, web([3000]))).toEqual(target);
    expect(effectiveTarget({ target, dead: [5173] }, web([3000, 5173]))).toEqual({
      kind: "web",
      port: 3000,
      path: "/",
    });
    expect(effectiveTarget({ target: null, dead: [3000] }, web([3000]))).toBeNull();
  });

  it("Electron 후보가 있으면 그것이 우선 (E10)", () => {
    const candidates = previewTargets({ webPorts: [5173], debugPorts: [9222], hiddenWebPorts: [] });
    expect(effectiveTarget({ target: null, dead: [] }, candidates)).toEqual({
      kind: "electron",
      port: 9222,
      pageId: null,
    });
  });

  it("죽은 Electron 포트면 웹으로", () =>
    expect(
      effectiveTarget(
        { target: null, dead: [9222] },
        previewTargets({ webPorts: [5173], debugPorts: [9222], hiddenWebPorts: [] }),
      )?.kind,
    ).toBe("web"));

  it("고른 웹 대상이 살아 있으면 Electron 후보보다 우선", () => {
    const target = { kind: "web", port: 5173, path: "/" } as const;
    expect(
      effectiveTarget(
        { target, dead: [] },
        previewTargets({ webPorts: [5173], debugPorts: [9222], hiddenWebPorts: [] }),
      ),
    ).toEqual(target);
  });
});

describe("Electron 앱 찾기 (빈 화면 고침)", () => {
  it("고른 웹 대상이 Electron 앱의 화면 서버면 앱으로", () => {
    const target = { kind: "web", port: 5173, path: "/" } as const;
    expect(
      effectiveTarget(
        { target, dead: [] },
        previewTargets({ webPorts: [5173], debugPorts: [9222], hiddenWebPorts: [5173] }),
        [5173],
      ),
    ).toEqual({ kind: "electron", port: 9222, pageId: null });
  });

  it("물어볼 포트: 터미널에서 본 것, Electron 흔적이 있으면 흔한 포트도", () => {
    expect(probePortsOf([9555], false)).toEqual([9555]);
    expect(probePortsOf([9222], true)).toEqual([9222, 9339]);
  });

  it("흔한 포트의 앱은 이 작업 공간 dev 서버 화면을 띄울 때만", () => {
    expect(appAccepted({ port: 9222, urls: ["http://localhost:5173/"], debugPorts: [], webPorts: [5173] })).toBe(true);
    expect(appAccepted({ port: 9222, urls: ["http://localhost:3000/"], debugPorts: [], webPorts: [5173] })).toBe(false);
    expect(appAccepted({ port: 9555, urls: ["file:///app/index.html"], debugPorts: [9555], webPorts: [] })).toBe(true);
  });

  it("확인된 포트는 죽은 목록에서 뺌", () => {
    const state = previewReducer({ ...initialPreview, dead: [9222, 3000] }, { type: "portAlive", port: 9222 });
    expect(state.dead).toEqual([3000]);
  });
});

describe("placeInput (Review Focus 4)", () => {
  const bounds = { width: 1280, height: 800 };
  it("요소 아래 8px", () => {
    expect(placeInput({ x: 10, y: 10, width: 100, height: 20 }, "element", bounds)).toEqual({ x: 10, y: 38 });
  });
  it("맨 오른쪽 아래 요소: 왼쪽으로 밀고 대상 위로", () => {
    expect(placeInput({ x: 1200, y: 760, width: 60, height: 30 }, "element", bounds)).toEqual({
      x: 880,
      y: 760 - INPUT_HEIGHT - 8,
    });
  });
  it("영역은 오른쪽 아래 모서리, 밖으로 나가면 밀림", () => {
    expect(placeInput({ x: 100, y: 100, width: 200, height: 100 }, "area", bounds)).toEqual({ x: 300, y: 200 });
    expect(placeInput({ x: 900, y: 100, width: 300, height: 100 }, "area", bounds)).toEqual({ x: 880, y: 200 });
  });
  it("화면 높이를 다 덮는 대상·작은 프리뷰도 프리뷰 안", () => {
    expect(placeInput({ x: 0, y: 0, width: 1280, height: 800 }, "element", bounds)).toEqual({ x: 0, y: 0 });
    expect(placeInput({ x: 50, y: 50, width: 10, height: 10 }, "element", { width: 300, height: 80 })).toEqual({
      x: 0,
      y: 0,
    });
  });
});

describe("captureRect", () => {
  it("여백 16px, 뷰포트 안으로 자름", () => {
    expect(captureRect({ x: 5, y: 5, width: 50, height: 20 }, { width: 1280, height: 800 })).toEqual({
      x: 0,
      y: 0,
      width: 71,
      height: 41,
    });
    expect(captureRect({ x: 1250.5, y: 100.2, width: 40, height: 10 }, { width: 1280, height: 800 })).toEqual({
      x: 1234,
      y: 84,
      width: 46,
      height: 43,
    });
  });
});

describe("screenshotAttachment", () => {
  it("PNG 이미지 첨부", () => {
    expect(screenshotAttachment({ data: "AAAA" }, "ui.png")).toMatchObject({
      kind: "image",
      name: "ui.png",
      mediaType: "image/png",
      data: "AAAA",
      size: 3,
    });
  });
});

describe("pickChipOf", () => {
  const R = { x: 0, y: 0, width: 10, height: 10 };
  const el = { tag: "button", classes: ["primary"], text: "로그인", path: "form > button", rect: R };
  it("요소: 소스가 있으면 파일:줄, 없으면 태그.class", () => {
    const withSource = { kind: "element", element: { ...el, source: "src/c/LoginForm.tsx:42:7" } } as const;
    expect(pickChipOf({ message: withSource, stale: false })).toBe("<button> · LoginForm.tsx:42");
    expect(pickChipOf({ message: { kind: "element", element: { ...el, source: null } }, stale: false })).toBe(
      "<button>.primary",
    );
  });
  it("영역·갱신됨", () => {
    const area: PickResult = { kind: "area", rect: { x: 0, y: 0, width: 320, height: 160 }, elements: [] };
    expect(pickChipOf({ message: area, stale: false })).toBe("320×160 영역 · 요소 0개");
    expect(pickChipOf({ message: area, stale: true })).toBe("요소가 갱신됨 · 위치가 바뀌었을 수 있어요");
  });
});

describe("겹친 대화 (Task 9)", () => {
  const A = { status: "pending" } as ChatApproval;
  const Q = { status: "pending" } as ChatQuestion;
  const idle = { running: false, approvals: [], questions: [], error: null };

  it("캡슐 상태 우선순위: 승인 > 질문 > 오류 > 응답 중 > 완료(3초) > 대기", () => {
    expect(capsuleStatusOf({ running: true, approvals: [A], questions: [Q], error: null }, null, 0)).toBe("approval");
    expect(capsuleStatusOf({ ...idle, running: true, questions: [Q] }, null, 0)).toBe("question");
    const error = { code: "HANDLER_FAILED", message: "실패" } as const;
    expect(capsuleStatusOf({ ...idle, running: true, error }, null, 0)).toBe("error");
    expect(capsuleStatusOf({ ...idle, running: true }, 1000, 1500)).toBe("running");
    expect(capsuleStatusOf(idle, 1000, 3500)).toBe("done");
    expect(capsuleStatusOf(idle, 1000, 4100)).toBe("idle");
    expect(capsuleStatusOf(idle, null, 0)).toBe("idle");
  });

  it("결정한 승인·답한 질문은 대기로 치지 않음", () => {
    const decided = { ...A, status: "allowed" } as ChatApproval;
    const answered = { ...Q, status: "answered" } as ChatQuestion;
    expect(capsuleStatusOf({ ...idle, approvals: [decided], questions: [answered] }, null, 0)).toBe("idle");
  });

  it("턴 이벤트: 응답 끝 → ended, 승인·질문이 새로 생김 → needsAnswer", () => {
    expect(turnEventOf({ ...idle, running: true }, idle)).toBe("ended");
    expect(turnEventOf({ ...idle, running: true }, { ...idle, running: true, approvals: [A] })).toBe("needsAnswer");
    expect(turnEventOf({ ...idle, running: true, approvals: [A] }, { ...idle, running: true, approvals: [A, A] })).toBe(
      null,
    );
    expect(turnEventOf(idle, { ...idle, running: true })).toBe(null);
  });

  it("핀은 자기 턴이 끝날 때만 꺼냄 (Review Focus 4)", () => {
    const R = { x: 0, y: 0, width: 10, height: 10 };
    const P1 = { id: "p1", rect: R };
    const P2 = { id: "p2", rect: { ...R, y: 40 } };
    const groups = [
      { text: "A", pins: [P1] },
      { text: "B", pins: [P2] },
    ];
    expect(endedPins(groups, "그냥 질문")).toEqual({ done: [], rest: groups });
    expect(endedPins(groups, null)).toEqual({ done: [], rest: groups });
    expect(endedPins(groups, "A")).toEqual({ done: [P1], rest: [groups[1]] });
    // 같은 글을 두 번 보냈으면 앞 묶음만
    const later = { text: "A", pins: [P2] };
    expect(endedPins([{ text: "A", pins: [P1] }, later], "A")).toEqual({ done: [P1], rest: [later] });
    // 대기 메시지가 한 턴으로 합쳐짐: 둘 다 초록 (요청 글 안의 빈 줄도 그대로 맞춤)
    const multi = { text: "요청\n\n## 대상\nx", pins: [P2] };
    expect(endedPins([{ text: "A", pins: [P1] }, multi], `A\n\n${multi.text}`)).toEqual({ done: [P1, P2], rest: [] });
    expect(endedPins([{ text: "A", pins: [P1] }, later], "A\n\nA")).toEqual({ done: [P1, P2], rest: [] });
  });

  it("프리뷰 폭이 대화 폭 + 360px 미만이면 아래 붙임 (Review Focus 3)", () => {
    expect(overlayDock(719, 360)).toBe("bottom");
    expect(overlayDock(720, 360)).toBe("right");
    expect(overlayDock(900, 540)).toBe("right");
  });

  it("그리는 폭은 프리뷰 폭에 맞춰 줄이고 저장값은 그대로 (Review Focus 1)", () => {
    expect(overlayWidthOf(440, 1200)).toBe(440);
    expect(overlayWidthOf(600, 900)).toBe(540);
    expect(overlayWidthOf(600, 1400)).toBe(600);
    expect(overlayWidthOf(800, 2000)).toBe(720);
    expect(overlayWidthOf(300, 2000)).toBe(360);
    // 최대가 최소보다 작으면 최소
    expect(overlayWidthOf(440, 600)).toBe(360);
  });

  it("아래 붙음 높이는 비율 × 칸 높이, 240px~70%", () => {
    expect(overlayHeightOf(0.45, 800)).toBe(360);
    expect(overlayHeightOf(0.1, 400)).toBe(240);
    expect(overlayHeightOf(0.9, 1000)).toBe(700);
  });

  it("크기 툴팁 글 (최소·최대 표시)", () => {
    expect(overlaySizeText(520, "width", { min: 360, max: 720 })).toBe("대화 520px");
    expect(overlaySizeText(360, "width", { min: 360, max: 720 })).toBe("대화 360px (최소)");
    expect(overlaySizeText(720, "width", { min: 360, max: 720 })).toBe("대화 720px (최대)");
    expect(overlaySizeText(45, "height", { min: 30, max: 70 })).toBe("대화 높이 45%");
  });

  it("핸들 끌기: 왼쪽·위로 끌수록 커지고 범위에서 멈춤", () => {
    expect(dragOverlaySize({ start: 440, delta: -40, dock: "right", bounds: { min: 360, max: 720 } })).toBe(480);
    expect(dragOverlaySize({ start: 700, delta: -100, dock: "right", bounds: { min: 360, max: 720 } })).toBe(720);
    expect(dragOverlaySize({ start: 300, delta: -20, dock: "bottom", bounds: { min: 240, max: 560 } })).toBe(320);
    expect(dragOverlaySize({ start: 400, delta: 100, dock: "right", bounds: { min: 360, max: 720 } })).toBe(360);
  });

  it("선택 중이거나 대상이 대화와 겹치면 투과 (Review Focus 5)", () => {
    const overlay = overlayRectOf({ width: 1200, height: 800 }, { dock: "right", width: 440, height: 0 });
    expect(overlay).toEqual({ x: 760, y: 0, width: 440, height: 800 });
    expect(seeThroughOf({ pickMode: true, pick: null, overlay })).toBe(true);
    expect(seeThroughOf({ pickMode: false, pick: { x: 800, y: 10, width: 50, height: 20 }, overlay })).toBe(true);
    // 대상이 대화 밖이면 원래대로
    expect(seeThroughOf({ pickMode: false, pick: { x: 10, y: 10, width: 50, height: 20 }, overlay })).toBe(false);
    expect(seeThroughOf({ pickMode: false, pick: null, overlay })).toBe(false);
    // 가장자리만 닿으면 겹침 아님
    expect(rectsOverlap({ x: 700, y: 0, width: 60, height: 10 }, overlay)).toBe(false);
    expect(overlayRectOf({ width: 900, height: 800 }, { dock: "bottom", width: 0, height: 360 }).y).toBe(440);
  });

  it("머리 제목은 ChatHeader와 같은 순서: 대화 목록 제목 → 첫 프롬프트 → 새 대화 (C5)", () => {
    expect(overlayTitleOf("로그인 버튼 크기 조정", "첫 프롬프트")).toBe("로그인 버튼 크기 조정");
    expect(overlayTitleOf(null, "첫 프롬프트")).toBe("첫 프롬프트");
    expect(overlayTitleOf(null, null)).toBe("새 대화");
  });
});

describe("openTabsMatching", () => {
  const tabs = [
    { id: "a", name: "로그인 버튼 크기 조정" },
    { id: "b", name: "결제 폼 검증" },
    { id: "c", name: "Header 정리" },
  ];
  it("검색어가 없으면 모두, 있으면 이름에 든 것만 (대소문자 무시)", () => {
    expect(openTabsMatching(tabs, "")).toEqual(tabs);
    expect(openTabsMatching(tabs, " 결제 ")).toEqual([tabs[1]]);
    expect(openTabsMatching(tabs, "header")).toEqual([tabs[2]]);
    expect(openTabsMatching(tabs, "없음")).toEqual([]);
  });
});

describe("입력창 붙이기 (Task 13)", () => {
  const ELEMENT = {
    tag: "div",
    classes: [],
    text: "",
    path: "main > div",
    source: null,
    rect: { x: 0, y: 0, width: 1, height: 1 },
  };
  const AREA: PickResult = {
    kind: "area",
    rect: { x: 0, y: 0, width: 320, height: 160 },
    elements: [ELEMENT, ELEMENT],
  };
  const U = "http://localhost:5173/login";
  const V = { width: 1280, height: 800 };

  it("pickHintOf: 키 뜻은 고정, 모은 수는 배지로만", () => {
    expect(pickHintOf({ collected: 0, running: false, attachable: true })).toEqual({
      badge: null,
      line: "⏎ 보내기 · ⌘⏎ 대화에 붙이기",
      attachDisabled: false,
    });
    expect(pickHintOf({ collected: 2, running: false, attachable: true }).badge).toBe("대상 2개 모음 · ⌘⏎로 함께");
    // 키 뜻은 모은 수와 상관없음: 5개면 붙이기만 막힘
    expect(pickHintOf({ collected: 5, running: false, attachable: true })).toMatchObject({
      attachDisabled: true,
      line: "대상은 한 번에 5개까지 · 먼저 보내거나 칩을 지우세요",
    });
    expect(pickHintOf({ collected: 0, running: true, attachable: true }).line).toBe(
      "⏎ 보내기 · ⌘⏎ 대화에 붙이기 · 응답 중이라 보내면 대기열",
    );
    expect(pickHintOf({ collected: 0, running: false, attachable: false }).attachDisabled).toBe(true);
  });

  it("sameScreen: 해시만 다르면 같은 화면", () => {
    expect(sameScreen("http://localhost:5173/login#a", "http://localhost:5173/login")).toBe(true);
    expect(sameScreen("http://localhost:5173/login", "http://localhost:5173/signup")).toBe(false);
    expect(sameScreen("http://localhost:5173/login?a=1", "http://localhost:5173/login")).toBe(false);
    expect(sameScreen("", "http://localhost:5173/login")).toBe(false);
  });

  it("uiTargetOfPick: 칩 글이 이름, 스크린샷 여부는 이미지로", () => {
    expect(uiTargetOfPick({ pick: AREA, url: U, viewport: V, note: "", image: null })).toMatchObject({
      kind: "uiTarget",
      name: "320×160 영역 · 요소 2개",
      target: { screenshot: false },
    });
    const image = screenshotAttachment({ data: "AAAA" }, "ui-선택.png");
    const withShot = uiTargetOfPick({ pick: AREA, url: U, viewport: V, app: { title: "앱" }, note: "메모", image });
    expect(withShot).toMatchObject({ target: { screenshot: true, note: "메모", app: { title: "앱" } }, image });
  });
});

describe("칩 hover 하이라이트 (Task 14)", () => {
  const R = { x: 10, y: 20, width: 100, height: 40 };
  const hint = { id: "a", url: "http://localhost:5173/login", rect: R, index: 2 };
  const L = { reviewCollapsed: true, activity: "git" } as const;

  it("hintActionOf: 같은 화면이면 번호 붙은 hint 핀, 다른 화면이면 툴팁만", () => {
    expect(hintActionOf(hint, "http://localhost:5173/login")).toEqual({
      command: { type: "pin", id: "hint-a", rect: R, state: "hint", index: 2 },
      tooltip: "붙일 때 위치",
    });
    expect(hintActionOf({ ...hint, url: "http://localhost:5173/signup" }, "http://localhost:5173/login")).toEqual({
      command: null,
      tooltip: "다른 화면 · /signup",
    });
  });

  it("UI 모드를 끄면 힌트·화면 주소를 지움", () => {
    const on = previewReducer(initialPreview, { type: "toggle", layout: L });
    const hinted = previewReducer(previewReducer(on, { type: "hint", hint }), { type: "url", url: hint.url });
    expect(hinted).toMatchObject({ hint, url: hint.url });
    expect(previewReducer(hinted, { type: "toggle", layout: L })).toMatchObject({ hint: null, url: null });
  });
});
