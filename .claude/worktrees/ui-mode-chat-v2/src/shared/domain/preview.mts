// UI 모드 프리뷰 순수 규칙: 주소·이동 허용·포트 고르기·선택 메시지 (설계 UI-MODE-PREVIEW)
import { z } from "zod";

// 모든 작업 공간이 공유하는 프리뷰 저장 공간 (로그인 유지)
export const PREVIEW_PARTITION = "persist:ade-preview";

// 프리뷰 대상: 웹 dev 서버(webview) 또는 디버깅 포트로 띄운 Electron 앱 (설계 UI-MODE-ELECTRON 5.5)
export type WebTarget = { readonly kind: "web"; readonly port: number; readonly path: string };
// pageId: 앱 창(CDP page), null이면 첫 창
export type ElectronTarget = { readonly kind: "electron"; readonly port: number; readonly pageId: string | null };
export type PreviewTarget = WebTarget | ElectronTarget;
export type Rect = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
export type Size = { readonly width: number; readonly height: number };
export type Point = { readonly x: number; readonly y: number };

const LOOPBACK_HOSTS = ["localhost", "127.0.0.1"];

const parse = (url: string): URL | null => (URL.canParse(url) ? new URL(url) : null);

export const previewUrlOf = (target: WebTarget): string => `http://localhost:${target.port}${target.path}`;

// 시작 주소: 루프백 http만
export const isPreviewStart = (url: string): boolean => {
  const parsed = parse(url);
  return parsed !== null && parsed.protocol === "http:" && LOOPBACK_HOSTS.includes(parsed.hostname);
};

// 프리뷰 안 이동: 루프백 http + https (외부 로그인 왕복), 나머지 scheme 차단
export const previewNavigation = (url: string): "allow" | "block" =>
  isPreviewStart(url) || parse(url)?.protocol === "https:" ? "allow" : "block";

export const portOfUrl = (url: string): number | null => {
  const port = parse(url)?.port;
  return port ? Number(port) : null;
};

// 루프백 http 주소들의 포트
const loopbackPortsOf = (urls: readonly string[]): readonly number[] =>
  urls
    .filter(isPreviewStart)
    .map(portOfUrl)
    .filter((port): port is number => port !== null);

// 감지 포트 + 작업 URL 포트 (중복 제거, 작업 URL 포트가 뒤)
export const previewCandidates = (ports: readonly number[], jobUrls: readonly string[]): readonly number[] => [
  ...new Set([...ports, ...loopbackPortsOf(jobUrls)]),
];

// Electron 앱 page 주소의 루프백 포트 = 그 앱의 화면 dev 서버 (웹 후보에서 뺌, E10)
export const hiddenWebPortsOf = (pageUrls: readonly string[]): readonly number[] => [
  ...new Set(loopbackPortsOf(pageUrls)),
];

// 후보: 웹 뒤에 Electron (각각 최근이 뒤), 앱 화면 서버 포트는 웹에서 뺌 (E10)
export const previewTargets = (input: {
  readonly webPorts: readonly number[];
  readonly debugPorts: readonly number[];
  readonly hiddenWebPorts: readonly number[];
}): readonly PreviewTarget[] => [
  ...input.webPorts
    .filter((port) => !input.hiddenWebPorts.includes(port))
    .map((port): WebTarget => ({ kind: "web", port, path: "/" })),
  ...input.debugPorts.map((port): ElectronTarget => ({ kind: "electron", port, pageId: null })),
];

export const RectSchema = z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() });

export const PickedElementSchema = z.object({
  // 페이지가 정하는 값이라 길이 제한 (요청 글·IPC 보호)
  tag: z.string().max(64),
  classes: z.array(z.string().max(64)).max(20),
  text: z.string().max(80),
  path: z.string().max(512),
  source: z.string().max(512).nullable(),
  rect: RectSchema,
});

export const PickMessageSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("element"), element: PickedElementSchema }),
  z.object({ kind: z.literal("area"), rect: RectSchema, elements: z.array(PickedElementSchema).max(10) }),
  // ⌥ 누름·Esc·선택 후 꺼짐 알림
  z.object({ kind: z.literal("mode"), on: z.boolean() }),
  // 고른 대상이 스크롤·레이아웃으로 움직임
  z.object({ kind: z.literal("moved"), rect: RectSchema }),
  // 고른 대상이 HMR 등으로 문서에서 빠짐
  z.object({ kind: z.literal("stale") }),
]);

export type PickedElement = z.infer<typeof PickedElementSchema>;
export type PickMessage = z.infer<typeof PickMessageSchema>;

// Electron 대상 선택 스크립트 ↔ main 통로 (설계 UI-MODE-ELECTRON 5.3): 선택 + <select> 목록 열기 (E12)
export const PageMessageSchema = z.discriminatedUnion("kind", [
  ...PickMessageSchema.options,
  z.object({
    kind: z.literal("select"),
    rect: RectSchema,
    options: z.array(z.object({ label: z.string().max(200), disabled: z.boolean() })).max(500),
    selectedIndex: z.number().int().min(-1),
  }),
]);
export type PageMessage = z.infer<typeof PageMessageSchema>;

export const PageCommandSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("mode"), on: z.boolean() }),
  z.object({ type: z.literal("clear") }),
  // 핀은 id마다 따로 (턴마다 초록·지움), hint는 칩 hover 위치 + 번호 (V2 C13·C16)
  z.object({
    type: z.literal("pin"),
    id: z.string().min(1).max(64),
    rect: RectSchema,
    state: z.enum(["active", "done", "clear", "hint"]),
    index: z.number().int().min(1).max(5).optional(),
  }),
  // <select> 대체 목록에서 고른 옵션 (E12)
  z.object({ type: z.literal("selectValue"), index: z.number().int().min(0).max(499) }),
]);
export type PageCommand = z.infer<typeof PageCommandSchema>;
