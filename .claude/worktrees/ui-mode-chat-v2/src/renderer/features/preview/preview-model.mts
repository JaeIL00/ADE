// UI 모드 상태 (설계 UI-MODE-PREVIEW 3.1·3.5): 켜짐·프리뷰 대상·선택 상태·겹친 대화
import type { Attachment } from "#shared/domain/attachment.mts";
import {
  type PageCommand,
  type PickMessage,
  type Point,
  type PreviewTarget,
  type Rect,
  type Size,
  type WebTarget,
  hiddenWebPortsOf,
  isPreviewStart,
  portOfUrl,
} from "#shared/domain/preview.mts";
import { UI_TARGETS_MAX } from "#shared/domain/ui-request.mts";
import type { ChatState } from "../../stores/chat.mts";
import { type WorkspaceScope, createScoped } from "../../stores/scope.mts";
import { type Activity, type LayoutAction, useLayoutStore } from "../../stores/layout.mts";

// 들어가기 전 레이아웃 (나갈 때 되돌림)
type SavedLayout = { readonly reviewCollapsed: boolean; readonly activity: Activity };

// 겹친 대화를 펼치고 접는 대화 턴 변화
export type OverlayTurnEvent = "sent" | "ended" | "needsAnswer";

// 고른 요소·영역 (입력창이 씀, Task 8)
export type PickResult = Extract<PickMessage, { readonly kind: "element" | "area" }>;
export type PickState = {
  readonly message: PickResult;
  // HMR 등으로 문서에서 빠짐 (설계 3.4 "요소가 갱신됨")
  readonly stale: boolean;
  // 지금 위치 (스크롤·레이아웃으로 움직이면 갱신)
  readonly rect: Rect;
};

// 칩 hover 하이라이트 (V2 C13): 붙일 때 화면·위치와 대상 번호
export type PreviewHint = { readonly id: string; readonly url: string; readonly rect: Rect; readonly index: number };

export type PreviewState = {
  readonly on: boolean;
  readonly target: PreviewTarget | null;
  // 접속 실패한 포트 (다음 후보로 넘어감)
  readonly dead: readonly number[];
  readonly pickMode: boolean;
  readonly overlay: "open" | "closed";
  readonly saved: SavedLayout | null;
  readonly pick: PickState | null;
  // 마지막으로 고른 대상에 소스 위치가 있었는지 (모르면 null, 설계 5.3)
  readonly sourceLinked: boolean | null;
  // 프리뷰가 지금 보이는 화면 주소 (칩 툴팁이 같은 화면인지 봄)
  readonly url: string | null;
  readonly hint: PreviewHint | null;
};

export type PreviewAction =
  | { readonly type: "toggle"; readonly layout: SavedLayout }
  | { readonly type: "navigate"; readonly target: PreviewTarget }
  | { readonly type: "portDead"; readonly port: number }
  | { readonly type: "portAlive"; readonly port: number }
  | { readonly type: "pickMode"; readonly on: boolean }
  | { readonly type: "overlay"; readonly open: boolean }
  | { readonly type: "turn"; readonly event: OverlayTurnEvent }
  | { readonly type: "picked"; readonly message: PickResult }
  | { readonly type: "pickMoved"; readonly rect: Rect }
  | { readonly type: "pickStale" }
  | { readonly type: "pickCleared" }
  | { readonly type: "url"; readonly url: string }
  | { readonly type: "hint"; readonly hint: PreviewHint | null };

export const initialPreview: PreviewState = {
  on: false,
  target: null,
  dead: [],
  pickMode: false,
  overlay: "closed",
  saved: null,
  pick: null,
  sourceLinked: null,
  url: null,
  hint: null,
};

// 고른 대상의 사각형 (요소는 요소, 영역은 끈 사각형)
export const pickRectOf = (pick: PickResult): Rect => (pick.kind === "element" ? pick.element.rect : pick.rect);

// 고른 대상의 소스 연결 여부: 영역은 하나라도 있으면 연결, 요소 없는 영역은 알 수 없어 그대로
const sourceLinkedOf = (message: PickResult, prev: boolean | null): boolean | null => {
  const elements = message.kind === "element" ? [message.element] : message.elements;
  return elements.length === 0 ? prev : elements.some((el) => el.source !== null);
};

export const previewReducer = (state: PreviewState, action: PreviewAction): PreviewState => {
  switch (action.type) {
    case "toggle":
      return state.on
        ? { ...state, on: false, pickMode: false, saved: null, pick: null, overlay: "closed", url: null, hint: null }
        : { ...state, on: true, saved: action.layout };
    case "navigate":
      // 다시 고른 포트는 살아났을 수 있음
      return { ...state, target: action.target, dead: state.dead.filter((port) => port !== action.target.port) };
    case "portDead":
      return state.dead.includes(action.port) ? state : { ...state, dead: [...state.dead, action.port] };
    case "portAlive":
      return state.dead.includes(action.port)
        ? { ...state, dead: state.dead.filter((port) => port !== action.port) }
        : state;
    case "pickMode":
      return { ...state, pickMode: state.on && action.on };
    case "overlay":
      return { ...state, overlay: action.open ? "open" : "closed" };
    case "turn":
      // 끝나도 접지 않음 (V2 C16): 접힘은 사용자만
      return action.event === "ended" ? state : { ...state, overlay: "open" };
    case "picked":
      return state.on
        ? {
            ...state,
            pick: {
              message: action.message,
              stale: false,
              rect: pickRectOf(action.message),
            },
            sourceLinked: sourceLinkedOf(action.message, state.sourceLinked),
          }
        : state;
    case "pickMoved":
      return state.pick ? { ...state, pick: { ...state.pick, rect: action.rect } } : state;
    case "pickStale":
      return state.pick ? { ...state, pick: { ...state.pick, stale: true } } : state;
    case "pickCleared":
      return { ...state, pick: null };
    case "url":
      return { ...state, url: action.url };
    case "hint":
      return { ...state, hint: action.hint };
  }
};

// 프리뷰 preload가 보낸 메시지(스키마 검사 뒤) → 동작
export const pickActionOf = (message: PickMessage): PreviewAction =>
  message.kind === "mode"
    ? { type: "pickMode", on: message.on }
    : message.kind === "moved"
      ? { type: "pickMoved", rect: message.rect }
      : message.kind === "stale"
        ? { type: "pickStale" }
        : { type: "picked", message };

// 루프백 주소 → 대상 (외부·포트 없는 주소는 null)
export const previewTargetOfUrl = (url: string): WebTarget | null => {
  const port = isPreviewStart(url) ? portOfUrl(url) : null;
  const parsed = port === null ? null : new URL(url);
  return port === null || !parsed
    ? null
    : { kind: "web", port, path: `${parsed.pathname}${parsed.search}${parsed.hash}` };
};

// 주소 칸 입력 → 대상: "5173", "localhost:5173/login", 전체 주소, 지금 포트의 "/경로"
export const targetOfInput = (text: string, current: WebTarget | null): WebTarget | null => {
  const input = text.trim();
  const url =
    input.startsWith("/") && current
      ? `http://localhost:${current.port}${input}`
      : /^\d+$/.test(input)
        ? `http://localhost:${input}/`
        : input.includes("://")
          ? input
          : `http://${input}`;
  return previewTargetOfUrl(url);
};

// 지금 열 대상: 고른 대상이 살아 있으면 그것, 아니면 살아 있는 최근 Electron, 없으면 최근 웹 (Review Focus 2, E10)
export const effectiveTarget = (
  state: Pick<PreviewState, "target" | "dead">,
  candidates: readonly PreviewTarget[],
  // Electron 앱이 띄우는 화면 서버 포트: 웹으로 열면 빈 화면이라 고른 것이어도 앱으로
  hiddenWebPorts: readonly number[] = [],
): PreviewTarget | null => {
  const alive = candidates.filter((candidate) => !state.dead.includes(candidate.port));
  const stored =
    state.target && !(state.target.kind === "web" && hiddenWebPorts.includes(state.target.port)) ? state.target : null;
  return stored && !state.dead.includes(stored.port)
    ? stored
    : (alive.filter((candidate) => candidate.kind === "electron").at(-1) ?? alive.at(-1) ?? null);
};

// 터미널 줄을 놓쳐도 찾는 흔한 디버깅 포트 (Chrome 기본·안내 명령)
const KNOWN_DEBUG_PORTS = [9222, 9339];

// 물어볼 디버깅 포트: 터미널에서 본 것 + Electron 흔적이 있으면 흔한 포트
export const probePortsOf = (debugPorts: readonly number[], electronSeen: boolean): readonly number[] => [
  ...new Set([...debugPorts, ...(electronSeen ? KNOWN_DEBUG_PORTS : [])]),
];

// 확인된 Electron 앱으로 받을지: 터미널에서 본 포트는 그대로, 흔한 포트는 이 작업 공간 dev 서버 화면을 띄울 때만
export const appAccepted = (input: {
  readonly port: number;
  readonly urls: readonly string[];
  readonly debugPorts: readonly number[];
  readonly webPorts: readonly number[];
}): boolean =>
  input.debugPorts.includes(input.port) || hiddenWebPortsOf(input.urls).some((port) => input.webPorts.includes(port));

// 페이지가 새로 뜰 때(dom-ready) preload에 다시 보낼 선택 상태
export const pickModeOnLoad = (state: PreviewState): boolean => state.on && state.pickMode;

// 들어갈 때: 사이드 패널은 탐색기, 검토 열은 접음 (U2·U10)
export const enterLayoutActions = (): readonly LayoutAction[] => [
  { type: "activity", activity: "explorer" },
  { type: "collapsedChanged", pane: "review", collapsed: true },
];

export const exitLayoutActions = (saved: SavedLayout): readonly LayoutAction[] => [
  { type: "activity", activity: saved.activity },
  { type: "collapsedChanged", pane: "review", collapsed: saved.reviewCollapsed },
];

// 접힌 대화 캡슐 상태 (설계 3.5, 우선순위 순)
export type CapsuleStatus = "approval" | "question" | "error" | "running" | "done" | "idle";

// "완료" 표시 시간
export const DONE_MS = 3000;
// 겹친 대화 폭(px)·아래 붙음 높이(칸 비율) (V2 3.7)
export const OVERLAY_W = { default: 440, min: 360, max: 720 } as const;
export const OVERLAY_H = { default: 0.45, minPx: 240, max: 0.7 } as const;
// 겹친 대화 옆에 남길 최소 프리뷰 폭
export const PREVIEW_MIN_W = 360;

type CapsuleChat = Pick<ChatState, "running" | "approvals" | "questions" | "error">;

// 답을 기다리는 승인·질문 (결정한 카드도 목록에 남음)
export const pendingApprovals = (chat: Pick<ChatState, "approvals">): number =>
  chat.approvals.filter((approval) => approval.status === "pending").length;
export const pendingQuestions = (chat: Pick<ChatState, "questions">): number =>
  chat.questions.filter((question) => question.status === "pending").length;

/**
 * 캡슐 상태: 승인 > 질문 > 오류 > 응답 중 > 완료(3초 안) > 대기
 * @param doneAt - 마지막 턴이 끝난 시각 (없으면 null)
 */
export const capsuleStatusOf = (chat: CapsuleChat, doneAt: number | null, now: number): CapsuleStatus =>
  pendingApprovals(chat) > 0
    ? "approval"
    : pendingQuestions(chat) > 0
      ? "question"
      : chat.error
        ? "error"
        : chat.running
          ? "running"
          : doneAt !== null && now - doneAt < DONE_MS
            ? "done"
            : "idle";

/**
 * 대화 상태 변화 → 겹친 대화 턴 이벤트 (응답 끝 → ended, 승인·질문이 새로 생김 → needsAnswer)
 */
export const turnEventOf = (prev: CapsuleChat, next: CapsuleChat): OverlayTurnEvent | null =>
  pendingApprovals(prev) + pendingQuestions(prev) === 0 && pendingApprovals(next) + pendingQuestions(next) > 0
    ? "needsAnswer"
    : prev.running && !next.running
      ? "ended"
      : null;

// 보낸 대상 핀 하나와, 한 번 보낸 요청 글에 딸린 핀 묶음 (보낸 순서대로)
export type PinMark = { readonly id: string; readonly rect: Rect };
export type PinGroup = { readonly text: string; readonly pins: readonly PinMark[] };

/**
 * 끝난 턴의 핀만 꺼냄: 그 턴의 사용자 글에 든 묶음 (Review Focus 4, V2 C16)
 * 대기 메시지가 한 턴으로 합쳐지면 글이 "\n\n"으로 이어지므로 (chat.mts messages.absorbed) 조각마다 한 번씩 맞춤
 * @param finishedText - 끝난 턴의 사용자 글 (자동 턴이면 null)
 * @returns 초록으로 바꿀 핀과 남은 묶음
 */
export const endedPins = (
  groups: readonly PinGroup[],
  finishedText: string | null,
): { readonly done: readonly PinMark[]; readonly rest: readonly PinGroup[] } => {
  const wrap = (text: string): string => `\n\n${text}\n\n`;
  const matched = groups.reduce<{ readonly left: string; readonly hit: readonly PinGroup[] }>(
    (acc, group) =>
      acc.left.includes(wrap(group.text))
        ? { left: acc.left.replace(wrap(group.text), "\n\n"), hit: [...acc.hit, group] }
        : acc,
    { left: finishedText === null ? "" : wrap(finishedText), hit: [] },
  );
  return {
    done: matched.hit.flatMap((group) => group.pins),
    rest: groups.filter((group) => !matched.hit.includes(group)),
  };
};

// 최대가 최소보다 작으면 최소 (좁은 칸에서도 대화가 쓸 수 있는 크기)
const within = (value: number, min: number, max: number): number => Math.max(min, Math.min(value, max));

/**
 * 그릴 대화 폭: 프리뷰가 좁으면 그리기만 줄임, 저장값은 그대로 (Review Focus 1)
 * @param stored - 저장된 폭 · previewWidth - 프리뷰 칸 폭
 */
export const overlayWidthOf = (stored: number, previewWidth: number): number =>
  within(stored, OVERLAY_W.min, Math.min(OVERLAY_W.max, previewWidth - PREVIEW_MIN_W));

// 아래 붙음 높이(px): 저장 비율 × 칸 높이, 240px~70%
export const overlayHeightOf = (ratio: number, paneHeight: number): number =>
  Math.round(within(ratio * paneHeight, OVERLAY_H.minPx, OVERLAY_H.max * paneHeight));

// 겹친 대화 붙임 자리: 대화 옆에 프리뷰 360px가 안 남으면 아래 (Review Focus 3)
export const overlayDock = (previewWidth: number, width: number): "right" | "bottom" =>
  previewWidth >= width + PREVIEW_MIN_W ? "right" : "bottom";

/**
 * 겹친 대화 자리 (프리뷰 화면 좌표, 머리 아래가 0)
 * @param frame - 프리뷰 화면 크기 · layout - 붙임 자리와 그릴 폭·높이
 */
export const overlayRectOf = (
  frame: Size,
  layout: { readonly dock: "right" | "bottom"; readonly width: number; readonly height: number },
): Rect =>
  layout.dock === "right"
    ? { x: frame.width - layout.width, y: 0, width: layout.width, height: frame.height }
    : { x: 0, y: frame.height - layout.height, width: frame.width, height: layout.height };

// 가장자리만 닿으면 겹침 아님
export const rectsOverlap = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

// 선택 중(⌖·⌘⇧C·⌥ 모두 pickMode)이거나 고른 대상이 대화와 겹치면 투과 (C3, Review Focus 5)
export const seeThroughOf = (input: {
  readonly pickMode: boolean;
  readonly pick: Rect | null;
  readonly overlay: Rect;
}): boolean => input.pickMode || (input.pick !== null && rectsOverlap(input.pick, input.overlay));

// 겹친 대화 머리 제목: ChatHeader와 같은 순서 (대화 목록 제목 → 첫 프롬프트 첫 줄 → "새 대화", C5)
export const overlayTitleOf = (sessionTitle: string | null, label: string | null): string =>
  sessionTitle ?? label ?? "새 대화";

// 대화 목록 팝오버의 열린 탭: 이름에 검색어가 든 것 (대소문자 무시, V2 3.3)
export const openTabsMatching = <T extends { readonly name: string }>(
  tabs: readonly T[],
  query: string,
): readonly T[] => {
  const needle = query.trim().toLowerCase();
  return tabs.filter((tab) => tab.name.toLowerCase().includes(needle));
};

/**
 * 끄는 동안 크기 툴팁 "대화 520px" · "대화 높이 45%", 범위 끝이면 (최소)/(최대) — 더 끌어도 멈추는 이유
 * @param value - 폭은 px, 높이는 % (bounds도 같은 단위)
 */
export const overlaySizeText = (
  value: number,
  kind: "width" | "height",
  bounds: { readonly min: number; readonly max: number },
): string => {
  const shown = Math.round(value);
  const edge = shown <= Math.round(bounds.min) ? " (최소)" : shown >= Math.round(bounds.max) ? " (최대)" : "";
  return `${kind === "width" ? `대화 ${shown}px` : `대화 높이 ${shown}%`}${edge}`;
};

/**
 * 핸들 끈 크기: 경계가 왼쪽(오른쪽 붙음)·위(아래 붙음)라 두 붙임 모두 반대로 끌수록 커짐
 * @param delta - 포인터 이동량 (오른쪽·아래 +)
 */
export const dragOverlaySize = (input: {
  readonly start: number;
  readonly delta: number;
  readonly dock: "right" | "bottom";
  readonly bounds: { readonly min: number; readonly max: number };
}): number => within(input.start - input.delta, input.bounds.min, input.bounds.max);

// 선택 위치 입력창 높이 (칩 줄 + 입력 한 줄 + 안내 줄, 실제 높이가 다르면 이 값만 맞춤)
export const INPUT_HEIGHT = 96;
const INPUT_WIDTH = 400;
// 대상과 입력창 사이
const INPUT_GAP = 8;
// 스크린샷 여백
const CAPTURE_MARGIN = 16;

const clamp = (value: number, max: number): number => Math.max(0, Math.min(value, max));

/**
 * 선택 위치 입력창 자리 (설계 3.4): 요소는 아래 8px, 영역은 오른쪽 아래 모서리 — 프리뷰 밖으로 나가지 않게 (Review Focus 4)
 * @param bounds - 프리뷰(webview) 크기
 * @returns 프리뷰 기준 왼쪽 위 좌표
 */
export const placeInput = (
  target: Rect,
  kind: "element" | "area",
  bounds: Size,
  input: Size = { width: INPUT_WIDTH, height: INPUT_HEIGHT },
): Point => {
  const below = kind === "element" ? target.y + target.height + INPUT_GAP : target.y + target.height;
  // 아래에 공간이 없으면 대상 위로
  const y = below + input.height > bounds.height ? target.y - input.height - INPUT_GAP : below;
  const x = kind === "element" ? target.x : target.x + target.width;
  return { x: clamp(x, bounds.width - input.width), y: clamp(y, bounds.height - input.height) };
};

/**
 * 스크린샷 사각형: 여백 16px을 붙이고 뷰포트 안으로 자름 (capturePage는 정수 좌표)
 */
export const captureRect = (target: Rect, viewport: Size): Rect => {
  const x = clamp(Math.floor(target.x - CAPTURE_MARGIN), viewport.width);
  const y = clamp(Math.floor(target.y - CAPTURE_MARGIN), viewport.height);
  const right = clamp(Math.ceil(target.x + target.width + CAPTURE_MARGIN), viewport.width);
  const bottom = clamp(Math.ceil(target.y + target.height + CAPTURE_MARGIN), viewport.height);
  return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) };
};

// 캡처 결과 (preview.capture) → 이미지 첨부
export const screenshotAttachment = (
  capture: { readonly data: string },
  name: string,
): Extract<Attachment, { kind: "image" }> => ({
  kind: "image",
  id: crypto.randomUUID(),
  name,
  mediaType: "image/png",
  data: capture.data,
  size: Math.round((capture.data.length * 3) / 4),
});

// "src/a/LoginForm.tsx:42:7" → "LoginForm.tsx:42"
const shortSource = (source: string): string => {
  const [file = source, line] = source.split(/[\\/]/).at(-1)?.split(":") ?? [];
  return line ? `${file}:${line}` : file;
};

/**
 * 입력창 대상 칩 (설계 3.4)
 * @returns `<태그> · 파일:줄` · `<태그>.class` · `320×160 영역 · 요소 N개` · 갱신 안내
 */
export const pickChipOf = (pick: Pick<PickState, "message" | "stale">): string => {
  const { message } = pick;
  const element = message.kind === "element" ? message.element : null;
  const firstClass = element?.classes[0];
  return pick.stale
    ? "요소가 갱신됨 · 위치가 바뀌었을 수 있어요"
    : message.kind === "area"
      ? `${Math.round(message.rect.width)}×${Math.round(message.rect.height)} 영역 · 요소 ${message.elements.length}개`
      : element?.source
        ? `<${element.tag}> · ${shortSource(element.source)}`
        : `<${element?.tag ?? ""}>${firstClass ? `.${firstClass}` : ""}`;
};

// 대상 옆 입력창 안내 (V2 3.5·C11): 키 뜻은 고정, 모은 수는 배지·안내로만
export const pickHintOf = (input: {
  readonly collected: number;
  readonly running: boolean;
  readonly attachable: boolean;
}): { readonly badge: string | null; readonly line: string; readonly attachDisabled: boolean } => {
  const full = input.collected >= UI_TARGETS_MAX;
  const base = full
    ? `대상은 한 번에 ${UI_TARGETS_MAX}개까지 · 먼저 보내거나 칩을 지우세요`
    : "⏎ 보내기 · ⌘⏎ 대화에 붙이기";
  return {
    badge: input.collected > 0 && !full ? `대상 ${input.collected}개 모음 · ⌘⏎로 함께` : null,
    line: input.running ? `${base} · 응답 중이라 보내면 대기열` : base,
    attachDisabled: full || !input.attachable,
  };
};

// 같은 화면: origin + pathname + search (해시는 무시)
export const sameScreen = (a: string, b: string): boolean => {
  const key = (url: string): string | null => (URL.canParse(url) ? new URL(url) : null)?.href.split("#")[0] ?? null;
  const left = key(a);
  return left !== null && left === key(b);
};

/**
 * 칩 hover 하이라이트 (V2 C13·4장): 같은 화면이면 번호 붙은 hint 핀, 다른 화면이면 툴팁만
 * @param currentUrl - 프리뷰가 지금 보이는 화면 주소
 */
export const hintActionOf = (
  hint: PreviewHint,
  currentUrl: string | null,
): { readonly command: Extract<PageCommand, { type: "pin" }> | null; readonly tooltip: string } =>
  sameScreen(hint.url, currentUrl ?? "")
    ? {
        // 보낸 핀 id(첨부 UUID)와 겹치지 않게 접두어
        command: { type: "pin", id: `hint-${hint.id}`, rect: hint.rect, state: "hint", index: hint.index },
        tooltip: "붙일 때 위치",
      }
    : { command: null, tooltip: `다른 화면 · ${URL.canParse(hint.url) ? new URL(hint.url).pathname : hint.url}` };

/**
 * 고른 대상 → UI 대상 첨부 (V2 3.8): 이름은 칩 글, 스크린샷 여부는 이미지로
 * @param image - 캡처 이미지 (실패면 null)
 */
export const uiTargetOfPick = (input: {
  readonly pick: PickResult;
  readonly url: string;
  readonly viewport: Size;
  readonly app?: { readonly title: string };
  readonly note: string;
  readonly image: Extract<Attachment, { kind: "image" }> | null;
}): Attachment => ({
  kind: "uiTarget",
  id: crypto.randomUUID(),
  name: pickChipOf({ message: input.pick, stale: false }),
  target: {
    pick: input.pick,
    url: input.url,
    viewport: input.viewport,
    ...(input.app ? { app: input.app } : {}),
    note: input.note,
    screenshot: input.image !== null,
  },
  image: input.image,
});

type PreviewStore = PreviewState & { readonly dispatch: (action: PreviewAction) => void };

export const usePreviewStore = createScoped<PreviewStore>()((set) => ({
  ...initialPreview,
  dispatch: (action) => set((state) => previewReducer(state, action)),
}));

/**
 * UI 모드 켜고 끄기 (액티비티 바·⌘⇧I): 지금 레이아웃을 기억하고 레이아웃 동작을 보냄
 * @param scope - 작업 공간 범위
 */
export const toggleUiMode = (scope: WorkspaceScope): void => {
  const layout = useLayoutStore.of(scope);
  const preview = usePreviewStore.of(scope).getState();
  const { collapsed, activity } = layout.getState();
  const actions = !preview.on ? enterLayoutActions() : preview.saved ? exitLayoutActions(preview.saved) : [];
  preview.dispatch({ type: "toggle", layout: { reviewCollapsed: collapsed.review, activity } });
  actions.forEach((action) => {
    const state = layout.getState();
    // 같은 액티비티를 다시 보내면 사이드 패널이 닫히므로 이미 보이면 건너뜀
    const shown = action.type === "activity" && action.activity === state.activity && !state.collapsed.side;
    !shown && state.dispatch(action);
  });
};
