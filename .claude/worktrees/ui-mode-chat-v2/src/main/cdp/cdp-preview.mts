// Electron 앱 프리뷰 세션 (설계 UI-MODE-ELECTRON 5.1·5.2·5.4·6장): 붙기·화면 전송·ack·입력·이동·캡처·재연결·정리
import { randomUUID } from "node:crypto";
import type { IpcMainInvokeEvent, WebContents } from "electron";
import { z } from "zod";
import { type PageCommand, PageMessageSchema, type Rect, type Size } from "#shared/domain/preview.mts";
import type { MainEvent } from "#shared/ipc/main.contract.mts";
import { type IpcResult, ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";
import type { MainHandlers } from "../ipc.mts";
import type { CdpClient } from "./cdp-client.mts";
import {
  type CdpPage,
  cdpParamsOf,
  cropBox,
  debuggerUrlAllowed,
  isElectronVersion,
  loopbackDebuggerUrl,
  pagesOf,
  reconnectPage,
} from "./cdp-rules.mts";

export type CdpPreviewCommand =
  | "preview.cdp.targets"
  | "preview.cdp.connect"
  | "preview.cdp.disconnect"
  | "preview.cdp.frameAck"
  | "preview.cdp.resize"
  | "preview.cdp.input"
  | "preview.cdp.page"
  | "preview.cdp.navigate"
  | "preview.cdp.capture";

type Captured = { readonly data: string; readonly width: number; readonly height: number };

// 캡처 이미지(PNG·JPEG)를 픽셀 크기로 읽고 잘라 PNG base64로 (실제는 nativeImage)
export type DecodedImage = { readonly size: Size; readonly crop: (box: Rect) => Captured };

export type CdpPreviewDeps = {
  readonly fetchJson: (url: string) => Promise<unknown>;
  readonly connect: (wsUrl: string) => Promise<CdpClient>;
  readonly now: () => number;
  // 반환값은 취소
  readonly setTimer: (run: () => void, ms: number) => () => void;
  readonly send: (senderId: number, event: MainEvent) => void;
  readonly decodeImage: (bytes: Uint8Array) => DecodedImage;
  // 선택 스크립트 소스 (out/preload/pick-inject.cjs, main 시작 때 한 번 읽음)
  readonly pickSource: string;
};

// 마지막 화면 프레임: 캡처 배율(앱 화면 CSS 크기)과 캡처 실패 때 대체 이미지
type Frame = { readonly data: Uint8Array; readonly width: number; readonly height: number };

type Session = {
  readonly senderId: number;
  readonly port: number;
  // null: 붙는 중·다시 연결 중 (이때 온 입력은 버림)
  readonly client: CdpClient | null;
  readonly pageId: string;
  readonly title: string;
  readonly url: string;
  readonly maxWidth: number;
  readonly maxHeight: number;
  readonly lastFrame: Frame | null;
  readonly cancelRetry: (() => void) | null;
  // 메인 frame과 그 안 선택 스크립트 격리 공간의 context (새 문서마다 바뀜)
  readonly frameId: string | null;
  readonly pickContext: number | null;
  // 마지막으로 넣은 선택 스크립트의 토큰 (다음 스크립트가 이 토큰으로 이전 것을 멈춤)
  readonly pickToken: string | null;
};

type CdpState = "connected" | "reconnecting" | "closed";
// connected의 까닭: 다시 붙음 · 새 문서 · 같은 문서 안 이동 (렌더러가 선택 상태를 다시 보낼지 정함)
type ConnectedReason = "attach" | "load" | "inPage";

const RETRY_MS = 1_000;
const GIVE_UP_MS = 30_000;
// Electron 41 최소화 창은 captureScreenshot에 응답하지 않음 (설계 5.0)
const CAPTURE_TIMEOUT_MS = 3_000;
const RELEASE_TIMEOUT_MS = 1_000;
// 앱 페이지가 응답하지 않으면 붙기를 포기하고 재연결·포기 흐름으로
const SETUP_TIMEOUT_MS = 5_000;

const FrameSchema = z.object({
  data: z.string(),
  sessionId: z.number(),
  metadata: z.object({ deviceWidth: z.number(), deviceHeight: z.number() }),
});
const ScreenshotSchema = z.object({ data: z.string() });
const HistorySchema = z.object({ currentIndex: z.number(), entries: z.array(z.object({ id: z.number() })) });
const PageInfoSchema = z.object({ result: z.object({ value: z.tuple([z.string(), z.string()]) }) });
const FrameTreeSchema = z.object({ frameTree: z.object({ frame: z.object({ id: z.string() }) }) });
const WorldSchema = z.object({ executionContextId: z.number() });
const ContextCreatedSchema = z.object({
  context: z.object({ id: z.number(), name: z.string(), auxData: z.object({ frameId: z.string() }).optional() }),
});
const BindingCalledSchema = z.object({ name: z.string(), payload: z.string(), executionContextId: z.number() });

// 선택 스크립트의 격리 공간·바인딩 이름 (설계 5.3)
const PICK_WORLD = "ade-pick";
const PICK_BINDING = "__adePick";

// JSON.parse는 예외로만 실패를 알림 (스키마 검사에서 걸러짐)
const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

// page 명령 → 격리 공간 손잡이 호출식 (값은 JSON으로만)
export const pageCallOf = (command: PageCommand): string => {
  const [name, args]: readonly [string, readonly unknown[]] =
    command.type === "mode"
      ? ["setMode", [command.on]]
      : command.type === "clear"
        ? ["clear", []]
        : command.type === "pin"
          ? ["pin", [{ id: command.id, rect: command.rect, state: command.state, index: command.index }]]
          : ["selectValue", [command.index]];
  return `__adePickControl.${name}(${args.map((value) => JSON.stringify(value)).join(",")})`;
};

// 연결마다 토큰: 이 스크립트 것과 멈출 이전 스크립트 것을 앞에 붙임 (이벤트 이름이라 앱 페이지가 흉내 내지 못함)
export const pickSourceOf = (source: string, token: string, previous: string | null): string =>
  `globalThis.__adePickToken=${JSON.stringify(token)};globalThis.__adePickPrevious=${JSON.stringify(previous)};\n${source}`;

// 연결은 언제나 루프백 IPv4
const baseOf = (port: number): string => `http://127.0.0.1:${port}`;

const failed = (message: string) => err(ipcError("HANDLER_FAILED", message));

// 지금 page origin 안의 주소만 ("//다른곳" 같은 path 차단, file:// 앱은 origin이 없어 거부)
export const sameOriginUrl = (current: string, path: string): string | null => {
  const base = URL.canParse(current) ? new URL(current) : null;
  const next = base && URL.canParse(path, base.href) ? new URL(path, base) : null;
  return base && next && base.origin !== "null" && next.origin === base.origin ? next.href : null;
};

export const createCdpPreview = (deps: CdpPreviewDeps) => {
  // 세션 id → 세션: main 수명 동안 바뀌는 연결 상태라 클로저 안 Map (값은 통째로 바꿈)
  const sessions = new Map<string, Session>();
  const watchedSenders = new Set<number>();

  const patch = (id: string, change: Partial<Session>): void => {
    const current = sessions.get(id);
    current && sessions.set(id, { ...current, ...change });
  };

  const sendState = (id: string, state: CdpState, reason: ConnectedReason | null = null): void => {
    const session = sessions.get(id);
    session &&
      deps.send(session.senderId, {
        type: "preview.cdp.state",
        sessionId: id,
        state,
        reason,
        title: session.title,
        url: session.url,
      });
  };

  // 시간 안에 끝나지 않거나 실패하면 null
  const within = <T,>(promise: Promise<T>, ms: number): Promise<T | null> =>
    new Promise((resolve) => {
      const cancel = deps.setTimer(() => resolve(null), ms);
      promise.then(
        (value) => (cancel(), resolve(value)),
        () => (cancel(), resolve(null)),
      );
    });

  // 결과를 기다리지 않는 명령 (끊김은 재연결이 맡으니 오류는 버림)
  const fire = (client: CdpClient, method: string, params: object = {}): void =>
    void client.send(method, params).catch(() => undefined);

  const screencastParams = (session: Session) => ({
    format: "jpeg",
    quality: 70,
    maxWidth: session.maxWidth,
    maxHeight: session.maxHeight,
  });

  // 정리: 켜 둔 에뮬레이션을 되돌리고 전송을 멈춘 뒤 닫음 (앱이 멈췄어도 닫히게 시간 제한)
  const release = async (client: CdpClient, pickContext: number | null): Promise<void> => {
    await within(
      Promise.allSettled([
        // 선택 스크립트 리스너·표시를 걷어냄 (선택 중에 끊겨도 앱 클릭이 막혀 있지 않게)
        ...(pickContext === null
          ? []
          : [client.send("Runtime.evaluate", { expression: "__adePickControl.stop()", contextId: pickContext })]),
        client.send("Emulation.setFocusEmulationEnabled", { enabled: false }),
        client.send("Page.stopScreencast"),
      ]),
      RELEASE_TIMEOUT_MS,
    );
    client.close();
  };

  const forwardFrame = (id: string, senderId: number, { data, sessionId, metadata }: z.infer<typeof FrameSchema>) => {
    const frame = { data: Buffer.from(data, "base64"), width: metadata.deviceWidth, height: metadata.deviceHeight };
    patch(id, { lastFrame: frame });
    // ack는 렌더러가 그린 뒤 frameAck로 (흐름 조절)
    deps.send(senderId, { type: "preview.cdp.frame", sessionId: id, frameId: sessionId, ...frame });
  };

  const onFrame = (id: string, params: unknown): void => {
    const parsed = FrameSchema.safeParse(params);
    const session = sessions.get(id);
    parsed.success && session && forwardFrame(id, session.senderId, parsed.data);
  };

  // 새 문서·주소 바뀜: 제목·주소를 다시 읽고 connected (렌더러가 선택 상태를 다시 보냄)
  const refresh = async (id: string, client: CdpClient, reason: ConnectedReason): Promise<void> => {
    const info = PageInfoSchema.safeParse(
      await client
        .send("Runtime.evaluate", { expression: "[location.href, document.title]", returnByValue: true })
        .catch(() => null),
    );
    const [url, title] = info.success ? info.data.result.value : [null, null];
    void (
      url !== null &&
      sessions.get(id)?.client === client &&
      (patch(id, { url, title }), sendState(id, "connected", reason))
    );
  };

  // 새 문서의 메인 frame 선택 스크립트 context 기억 (iframe·다른 격리 공간 제외)
  const onContext = (id: string, params: unknown): void => {
    const parsed = ContextCreatedSchema.safeParse(params);
    const context = parsed.success ? parsed.data.context : null;
    const session = sessions.get(id);
    void (
      context?.name === PICK_WORLD &&
      session?.frameId !== undefined &&
      session.frameId !== null &&
      context.auxData?.frameId === session.frameId &&
      patch(id, { pickContext: context.id })
    );
  };

  // 페이지 → ADE: 메인 frame 선택 스크립트가 보낸 것 중 스키마를 통과한 것만 (설계 5.6)
  const onBinding = (id: string, params: unknown): void => {
    const call = BindingCalledSchema.safeParse(params);
    const session = sessions.get(id);
    const message =
      call.success &&
      call.data.name === PICK_BINDING &&
      session !== undefined &&
      call.data.executionContextId === session.pickContext
        ? PageMessageSchema.safeParse(parseJson(call.data.payload))
        : null;
    void (
      session &&
      message?.success &&
      deps.send(session.senderId, { type: "preview.cdp.page", sessionId: id, message: message.data })
    );
  };

  const onEvent = (id: string, client: CdpClient) => (method: string, params: unknown) =>
    method === "Page.screencastFrame"
      ? onFrame(id, params)
      : method === "Runtime.bindingCalled"
        ? onBinding(id, params)
        : method === "Runtime.executionContextCreated"
          ? onContext(id, params)
          : method === "Page.loadEventFired"
            ? void refresh(id, client, "load")
            : method === "Page.navigatedWithinDocument" && void refresh(id, client, "inPage");

  // 선택 스크립트 넣기 (설계 5.3): 바인딩 → 새 문서마다 → 지금 문서의 격리 공간에 한 번
  const inject = async (id: string, client: CdpClient): Promise<void> => {
    const token = randomUUID();
    const source = pickSourceOf(deps.pickSource, token, sessions.get(id)?.pickToken ?? null);
    await client.send("Runtime.addBinding", { name: PICK_BINDING, executionContextName: PICK_WORLD });
    await client.send("Page.addScriptToEvaluateOnNewDocument", { source, worldName: PICK_WORLD });
    const frameId = FrameTreeSchema.parse(await client.send("Page.getFrameTree")).frameTree.frame.id;
    const world = WorldSchema.parse(await client.send("Page.createIsolatedWorld", { frameId, worldName: PICK_WORLD }));
    // 시간 초과로 버려진 연결이 늦게 덮어쓰지 않게
    sessions.get(id)?.client === client &&
      patch(id, { frameId, pickContext: world.executionContextId, pickToken: token });
    await client.send("Runtime.evaluate", { expression: source, contextId: world.executionContextId });
  };

  // 붙은 소켓 켜기: Page → Runtime → 포커스 에뮬레이션 → 선택 스크립트 주입 → 화면 전송
  const setUp = async (id: string, client: CdpClient, page: CdpPage): Promise<boolean> => {
    const session = sessions.get(id);
    // 첫 프레임의 ack가 바로 닿도록 전송 시작 전에 세션에 둠 (이전 연결의 context는 버림)
    session &&
      patch(id, { client, pageId: page.id, title: page.title, url: page.url, frameId: null, pickContext: null });
    client.on(onEvent(id, client));
    const steps: readonly (() => Promise<unknown>)[] = session
      ? [
          () => client.send("Page.enable"),
          () => client.send("Runtime.enable"),
          () => client.send("Emulation.setFocusEmulationEnabled", { enabled: true }),
          () => inject(id, client),
          // 붙는 동안 온 resize가 덮이지 않게 지금 크기로
          () => client.send("Page.startScreencast", screencastParams(sessions.get(id) ?? session)),
        ]
      : [];
    // 시간 안에 끝나지 않으면 실패 (소켓을 닫아 재연결·포기 흐름으로)
    const ready =
      session !== undefined &&
      (await within(
        steps.reduce<Promise<unknown>>((chain, step) => chain.then(step), Promise.resolve()).then(() => true),
        SETUP_TIMEOUT_MS,
      )) === true;
    void (ready
      ? client.closed.then(() => sessions.get(id)?.client === client && lost(id))
      : (sessions.get(id)?.client === client && patch(id, { client: null }), client.close()));
    return ready;
  };

  const attach = async (id: string, page: CdpPage): Promise<boolean> => {
    const client = await deps.connect(loopbackDebuggerUrl(page.webSocketDebuggerUrl)).catch(() => null);
    return client !== null && setUp(id, client, page);
  };

  // 포트의 page 중 루프백 디버거 주소만
  const allowedPages = async (port: number): Promise<readonly CdpPage[]> =>
    pagesOf(await deps.fetchJson(`${baseOf(port)}/json/list`)).filter((page) =>
      debuggerUrlAllowed(page.webSocketDebuggerUrl, port),
    );

  // 다시 연결 (E9): 1초마다 /json/list, 같은 화면 주소의 page에 같은 sessionId로, 30초 넘으면 포기
  const retry = (id: string, startedAt: number): void =>
    patch(id, { cancelRetry: deps.setTimer(() => void tryReconnect(id, startedAt), RETRY_MS) });

  const tryReconnect = async (id: string, startedAt: number): Promise<void> => {
    const session = sessions.get(id);
    const pages = session ? await allowedPages(session.port).catch(() => []) : [];
    const page = session ? reconnectPage(pages, session.url) : null;
    const attached = page !== null && (await attach(id, page));
    void (attached
      ? sendState(id, "connected", "attach")
      : sessions.has(id) &&
        (deps.now() - startedAt >= GIVE_UP_MS ? (sendState(id, "closed"), sessions.delete(id)) : retry(id, startedAt)));
  };

  const lost = (id: string): void => {
    patch(id, { client: null });
    sendState(id, "reconnecting");
    retry(id, deps.now());
  };

  const close = (id: string): void => {
    const session = sessions.get(id);
    sessions.delete(id);
    session?.cancelRetry?.();
    session?.client && void release(session.client, session.pickContext);
  };

  // 창이 닫히거나 새 문서를 읽거나(새로고침) 렌더러가 죽으면 그 창이 연 세션 정리 (창마다 리스너 한 벌)
  const watchSender = (sender: WebContents): void => {
    const senderId = sender.id;
    const closeAllOf = (): void =>
      [...sessions].filter(([, session]) => session.senderId === senderId).forEach(([id]) => close(id));
    void (
      watchedSenders.has(senderId) ||
      (watchedSenders.add(senderId),
      sender.on(
        "did-start-navigation",
        ({ isMainFrame, isSameDocument }) => void (isMainFrame && !isSameDocument && closeAllOf()),
      ),
      sender.on("render-process-gone", closeAllOf),
      sender.once("destroyed", () => (watchedSenders.delete(senderId), closeAllOf())))
    );
  };

  // 세션 명령 공통: 다른 창 → FORBIDDEN_SENDER, 없는 세션(포기·닫음) → missing (끊긴 뒤 늦은 입력이 오류를 쏟지 않게)
  const owned = <T,>(
    sessionId: string,
    event: IpcMainInvokeEvent,
    run: (session: Session) => Promise<IpcResult<T>>,
    missing: IpcResult<T>,
  ): Promise<IpcResult<T>> => {
    const session = sessions.get(sessionId);
    return session === undefined
      ? Promise.resolve(missing)
      : session.senderId !== event.sender.id
        ? Promise.resolve(err(ipcError("FORBIDDEN_SENDER", "이 창이 연 앱 연결이 아닙니다.")))
        : run(session);
  };

  // client가 있을 때만 (다시 연결 중엔 조용히 버림)
  const whenLive =
    (run: (client: CdpClient, session: Session) => void) =>
    async (session: Session): Promise<IpcResult<Record<string, never>>> => (
      session.client && run(session.client, session),
      ok({})
    );

  const goHistory = async (client: CdpClient, step: number): Promise<void> => {
    const history = HistorySchema.safeParse(await client.send("Page.getNavigationHistory"));
    const entry = history.success ? history.data.entries[history.data.currentIndex + step] : undefined;
    entry && (await client.send("Page.navigateToHistoryEntry", { entryId: entry.id }));
  };

  // 전체 화면을 찍어 자름 (clip은 전송에 잘린 프레임이 끼어 쓰지 않음), 3초 넘으면 마지막 프레임을 자름
  const capture = async (id: string, session: Session, rect: Rect): Promise<IpcResult<Captured>> => {
    const shot = session.client
      ? ScreenshotSchema.safeParse(
          await within(session.client.send("Page.captureScreenshot", { format: "png" }), CAPTURE_TIMEOUT_MS),
        )
      : null;
    // 기다리는 동안 온 프레임이 더 최신
    const lastFrame = sessions.get(id)?.lastFrame ?? session.lastFrame;
    const bytes = shot?.success ? Buffer.from(shot.data.data, "base64") : (lastFrame?.data ?? null);
    const image = bytes && lastFrame ? deps.decodeImage(bytes) : null;
    // 배율 기준 = 앱 화면 CSS 크기 (프레임 메타데이터)
    return image && lastFrame
      ? ok(image.crop(cropBox(rect, image.size, lastFrame)))
      : failed("앱 화면을 아직 받지 못해 캡처하지 못했습니다.");
  };

  // 새 세션: 연 창에 묶고 붙음 (실패하면 남기지 않음)
  // 같은 page에 붙은 세션은 closed로 닫음 (선택 스크립트가 둘 남지 않게), 그 토큰을 이어받아 남은 스크립트도 멈춤
  const open = async (sender: WebContents, port: number, page: CdpPage, maxWidth: number, maxHeight: number) => {
    const id = randomUUID();
    const previous = [...sessions].find(([, session]) => session.port === port && session.pageId === page.id);
    void (previous && (sendState(previous[0], "closed"), close(previous[0])));
    sessions.set(id, {
      senderId: sender.id,
      port,
      client: null,
      pageId: page.id,
      title: page.title,
      url: page.url,
      maxWidth,
      maxHeight,
      lastFrame: null,
      cancelRetry: null,
      frameId: null,
      pickContext: null,
      pickToken: previous?.[1].pickToken ?? null,
    });
    watchSender(sender);
    const session = (await attach(id, page)) ? sessions.get(id) : undefined;
    session || sessions.delete(id);
    return session
      ? ok({ sessionId: id, pageId: session.pageId, title: session.title, url: session.url })
      : failed("앱 화면에 붙지 못했습니다.");
  };

  const handlers: Pick<MainHandlers, CdpPreviewCommand> = {
    // 자동 감지 포트는 electron인 것만 후보 (판별은 렌더러가 씀)
    "preview.cdp.targets": async ({ port }) =>
      Promise.all([deps.fetchJson(`${baseOf(port)}/json/version`), deps.fetchJson(`${baseOf(port)}/json/list`)]).then(
        ([version, list]) =>
          ok({
            electron: isElectronVersion(version),
            pages: pagesOf(list).map(({ id, title, url }) => ({ id, title, url })),
          }),
        () => failed(`디버깅 포트 ${port}에 접속하지 못했습니다.`),
      ),
    "preview.cdp.connect": async ({ port, pageId, maxWidth, maxHeight }, event) => {
      const pages = await deps.fetchJson(`${baseOf(port)}/json/list`).then(pagesOf, () => null);
      const page = pages && ((pageId === null ? pages[0] : pages.find((candidate) => candidate.id === pageId)) ?? null);
      return pages === null
        ? failed(`디버깅 포트 ${port}에 접속하지 못했습니다.`)
        : page === null
          ? failed("앱 화면(page)을 찾지 못했습니다.")
          : !debuggerUrlAllowed(page.webSocketDebuggerUrl, port)
            ? failed(`디버거 주소가 이 컴퓨터의 포트 ${port}가 아닙니다.`)
            : open(event.sender, port, page, maxWidth, maxHeight);
    },
    "preview.cdp.disconnect": async ({ sessionId }, event) =>
      owned(sessionId, event, async () => (close(sessionId), ok({})), ok({})),
    "preview.cdp.frameAck": async ({ sessionId, frameId }, event) =>
      owned(
        sessionId,
        event,
        whenLive((client) => fire(client, "Page.screencastFrameAck", { sessionId: frameId })),
        ok({}),
      ),
    // 다시 연결 중이면 크기만 기억 (붙을 때 씀)
    "preview.cdp.resize": async ({ sessionId, maxWidth, maxHeight }, event) =>
      owned(
        sessionId,
        event,
        async (session) => {
          patch(sessionId, { maxWidth, maxHeight });
          const client = session.client;
          client &&
            void client
              .send("Page.stopScreencast")
              .then(() => client.send("Page.startScreencast", screencastParams({ ...session, maxWidth, maxHeight })))
              .catch(() => undefined);
          return ok({});
        },
        ok({}),
      ),
    "preview.cdp.input": async ({ sessionId, input }, event) =>
      owned(
        sessionId,
        event,
        whenLive((client) => {
          const { method, params } = cdpParamsOf(input);
          fire(client, method, params);
        }),
        ok({}),
      ),
    // 선택 상태·지우기·핀·<select> 값: 격리 공간 손잡이 호출 (주입 전·다시 연결 중엔 버림)
    "preview.cdp.page": async ({ sessionId, command }, event) =>
      owned(
        sessionId,
        event,
        whenLive((client, session) => {
          session.pickContext !== null &&
            fire(client, "Runtime.evaluate", { expression: pageCallOf(command), contextId: session.pickContext });
        }),
        ok({}),
      ),
    "preview.cdp.navigate": async (input, event) =>
      owned(
        input.sessionId,
        event,
        async (session) => {
          const target = "path" in input ? sameOriginUrl(session.url, input.path) : null;
          const client = session.client;
          return "path" in input && target === null
            ? err(ipcError("INVALID_INPUT", "지금 앱 화면과 같은 origin 안의 경로만 열 수 있습니다."))
            : (client &&
                ("action" in input
                  ? input.action === "reload"
                    ? fire(client, "Page.reload")
                    : void goHistory(client, input.action === "back" ? -1 : 1).catch(() => undefined)
                  : fire(client, "Page.navigate", { url: target })),
              ok({}));
        },
        ok({}),
      ),
    "preview.cdp.capture": async ({ sessionId, rect }, event) =>
      owned(
        sessionId,
        event,
        (session) => capture(sessionId, session, rect),
        failed("앱 연결이 끊겨 캡처하지 못했습니다."),
      ),
  };

  return {
    handlers,
    // 앱 종료: 모든 연결을 닫고 에뮬레이션을 되돌림
    closeAll: (): void => [...sessions.keys()].forEach(close),
  };
};
