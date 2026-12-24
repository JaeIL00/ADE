import { useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { CdpInput } from "#shared/domain/cdp-input.mts";
import type { ElectronTarget, PageCommand, PageMessage, PickMessage, Point, Size } from "#shared/domain/preview.mts";
import type { MainEvent } from "#shared/ipc/main.contract.mts";
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem } from "../../components/ui/Menu.tsx";
import { useToast } from "../../components/ui/Toast.tsx";
import { cn } from "../../lib/cn.mts";
import { IS_MAC } from "../../lib/keys.mts";
import { type ReconnectStage, shouldToast } from "./electron-banners.mts";
import type { PreviewSurface } from "./preview-surface.mts";
import {
  type ScreencastLayout,
  compositionInputOf,
  fitLayout,
  insertedTextOf,
  keyInputOf,
  mouseInputOf,
  selectMenuAnchor,
  toPane,
  wheelInputOf,
} from "./screencast-model.mts";

export type ScreencastState = "connected" | "reconnecting" | "closed";

// 머리·입력창이 쓰는 화면 상태
export type ScreencastView = {
  // 앱 화면 CSS 크기 (첫 프레임 전 null)
  readonly frame: Size | null;
  readonly layout: ScreencastLayout;
  // 숨은 입력칸에 포커스 = 키가 앱으로 감
  readonly keysToApp: boolean;
};

type FrameEvent = Extract<MainEvent, { readonly type: "preview.cdp.frame" }>;
type StateEvent = Extract<MainEvent, { readonly type: "preview.cdp.state" }>;

type PreviewScreencastProps = {
  readonly target: ElectronTarget;
  // 프리뷰 칸 크기 (이 컴포넌트가 칸을 채움)
  readonly pane: Size;
  // 끊긴 뒤 안내 단계 (설계 4.3): 마지막 화면을 흐리게
  readonly stage: ReconnectStage | null;
  // 배치가 바뀌면 새 손잡이 (toPane이 지금 배치를 씀)
  readonly ref: React.Ref<PreviewSurface>;
  readonly onReady: (ready: boolean) => void;
  readonly onNavigate: (url: string) => void;
  readonly onFail: (url: string) => void;
  readonly onPick: (message: PickMessage) => void;
  readonly onState: (state: ScreencastState, title: string) => void;
  readonly onView: (view: ScreencastView) => void;
};

// 칸 크기 바뀜 → 전송 다시 시작은 끌기가 끝난 뒤 한 번
const RESIZE_MS = 200;
const NO_SIZE: Size = { width: 0, height: 0 };

// 전송 최대 크기 = 칸 × devicePixelRatio (계약 범위 1~16384)
const devicePx = (css: number): number => Math.max(1, Math.min(16_384, Math.round(css * window.devicePixelRatio)));

const sendInput = (sessionId: string | null, input: CdpInput | null): void =>
  void (sessionId && input && window.ade.invoke("preview.cdp.input", { sessionId, input }));

const originOf = (element: HTMLElement): Point => {
  const box = element.getBoundingClientRect();
  return { x: box.left, y: box.top };
};

const sendCommand = (sessionId: string | null, command: PageCommand): void =>
  void (sessionId && window.ade.invoke("preview.cdp.page", { sessionId, command }));

type SelectMessage = Extract<PageMessage, { readonly kind: "select" }>;

type Painted = { readonly bitmap: ImageBitmap; readonly size: Size };

/**
 * Electron 앱 화면 (설계 UI-MODE-ELECTRON 4.2·5.2): CDP 화면 전송을 캔버스에 그리고, 마우스·휠·키·한글을 앱으로
 */
export const PreviewScreencast: React.FC<PreviewScreencastProps> = ({
  target,
  pane,
  stage,
  ref,
  onReady,
  onNavigate,
  onFail,
  onPick,
  onState,
  onView,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const sessionRef = useRef<string | null>(null);
  const paneRef = useRef<Size>(pane);
  const paintedRef = useRef<Painted | null>(null);
  const sentSizeRef = useRef<Size | null>(null);
  const moveRef = useRef<{ readonly input: CdpInput | null; readonly frame: number | null }>({
    input: null,
    frame: null,
  });
  // 콜백이 바뀌어도 다시 붙지 않게 최신 것만 둠
  const callbacks = useRef({ onReady, onNavigate, onFail, onPick, onState, onView });
  useEffect(() => {
    callbacks.current = { onReady, onNavigate, onFail, onPick, onState, onView };
  });
  const toast = useToast();
  // 세션마다 한 번 보인 토스트 (설계 3장·4.4)
  const toastedRef = useRef<{ readonly connect: ReadonlySet<string>; readonly window: ReadonlySet<string> }>({
    connect: new Set(),
    window: new Set(),
  });
  const toastOnce = (kind: "connect" | "window", sessionId: string, title: string, description: string): void => {
    const shown = toastedRef.current[kind];
    void (
      shouldToast(shown, sessionId) &&
      ((toastedRef.current = { ...toastedRef.current, [kind]: new Set([...shown, sessionId]) }),
      toast.add({ title, description }))
    );
  };
  const toastOnceRef = useRef(toastOnce);
  useEffect(() => {
    toastOnceRef.current = toastOnce;
  });
  const [frame, setFrame] = useState<Size | null>(null);
  const [keysToApp, setKeysToApp] = useState(false);
  // <select> 대체 목록 (E12): 닫혀도 내용은 남겨 닫힘 애니메이션·포커스 되돌리기가 끝나게
  const [select, setSelect] = useState<SelectMessage | null>(null);
  const [selectOpen, setSelectOpen] = useState(false);
  const selectAnchorRef = useRef<HTMLDivElement | null>(null);
  const layout = useMemo(() => fitLayout(frame ?? NO_SIZE, pane), [frame, pane]);
  const layoutRef = useRef(layout);

  const draw = (canvas: HTMLCanvasElement, context: CanvasRenderingContext2D, painted: Painted): void => {
    const dpr = window.devicePixelRatio;
    const width = Math.round(paneRef.current.width * dpr);
    const height = Math.round(paneRef.current.height * dpr);
    const box = fitLayout(painted.size, paneRef.current);
    // 크기를 다시 넣으면 캔버스가 초기화되므로 바뀔 때만
    canvas.width !== width && (canvas.width = width);
    canvas.height !== height && (canvas.height = height);
    context.clearRect(0, 0, width, height);
    context.drawImage(painted.bitmap, box.x * dpr, box.y * dpr, box.width * dpr, box.height * dpr);
  };
  const paint = (painted: Painted): void => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    void (canvas && context && draw(canvas, context, painted));
  };
  const paintRef = useRef(paint);
  useEffect(() => {
    paintRef.current = paint;
  });

  const measured = pane.width > 0 && pane.height > 0;
  // 칸 크기: 마지막 화면을 다시 맞춰 그리고, 끌기가 끝나면 전송 크기를 바꿈 (붙기보다 먼저 — 붙을 때 지금 칸 크기를 쓰게)
  useEffect(() => {
    paneRef.current = pane;
    const painted = paintedRef.current;
    void (painted && paintRef.current(painted));
    const timer = setTimeout(() => {
      const sessionId = sessionRef.current;
      const sent = sentSizeRef.current;
      const changed = !sent || sent.width !== pane.width || sent.height !== pane.height;
      void (
        sessionId &&
        measured &&
        changed &&
        ((sentSizeRef.current = pane),
        window.ade.invoke("preview.cdp.resize", {
          sessionId,
          maxWidth: devicePx(pane.width),
          maxHeight: devicePx(pane.height),
        }))
      );
    }, RESIZE_MS);
    return () => clearTimeout(timer);
  }, [pane, measured]);

  // 붙기·화면 받기·끊기 (대상이 바뀌거나 칸이 처음 재어지면)
  useEffect(() => {
    const run: {
      live: boolean;
      sessionId: string | null;
      connected: boolean;
      early: readonly FrameEvent[];
      chain: Promise<void>;
    } = {
      live: measured,
      sessionId: null,
      connected: false,
      early: [],
      chain: Promise.resolve(),
    };
    const ack = (event: FrameEvent): void =>
      void window.ade.invoke("preview.cdp.frameAck", { sessionId: event.sessionId, frameId: event.frameId });
    // 그린 뒤 ack (흐름 조절, 설계 5.2), 늦게 끝난 디코드는 버림
    const show = async (event: FrameEvent): Promise<void> => {
      const bitmap = await createImageBitmap(
        new Blob([event.data as Uint8Array<ArrayBuffer>], { type: "image/jpeg" }),
      ).catch(() => null);
      const size = { width: event.width, height: event.height };
      const previous = paintedRef.current;
      void (run.live && bitmap
        ? ((paintedRef.current = { bitmap, size }),
          paintRef.current({ bitmap, size }),
          previous?.bitmap.close(),
          setFrame((current) => (current?.width === size.width && current.height === size.height ? current : size)))
        : bitmap?.close());
      ack(event);
    };
    // 프레임은 차례대로 (늦은 디코드가 새 화면을 덮지 않게)
    const queue = (event: FrameEvent): void => {
      run.chain = run.chain.then(() => show(event));
    };
    const onStateEvent = ({ state, reason, title, url }: StateEvent): void => {
      const { onState: notify, onNavigate: navigated, onReady: readied } = callbacks.current;
      run.connected = state === "connected";
      // 끊김·새 문서면 열린 목록은 다른 <select>를 가리킴
      reason !== "inPage" && setSelectOpen(false);
      notify(state, title);
      state === "connected" && navigated(url);
      // 다시 붙음·새 문서: 선택 스크립트가 선택 상태를 모름 → 웹 dom-ready와 같은 규칙. 같은 문서 안 이동은 주소만
      state === "connected" ? reason !== "inPage" && readied(true) : readied(false);
    };
    // 프리뷰에서 키를 받던 중 ADE가 포커스를 잃음 = 진짜 앱 창(네이티브 메뉴·대화상자)이 앞으로 (설계 4.4)
    const onWindowBlur = (): void =>
      void (
        run.sessionId &&
        run.connected &&
        document.activeElement === inputRef.current &&
        toastOnceRef.current("window", run.sessionId, "앱 창에서 열렸어요", "끝나면 ADE로 돌아오세요")
      );
    const unsubscribe = run.live
      ? window.ade.onMainEvent((event) => {
          void (event.type === "preview.cdp.frame"
            ? event.sessionId === run.sessionId
              ? queue(event)
              : // 붙는 응답보다 먼저 온 프레임 (내 세션이면 붙은 뒤 처리)
                run.sessionId === null && (run.early = [...run.early, event])
            : event.type === "preview.cdp.state"
              ? event.sessionId === run.sessionId && onStateEvent(event)
              : event.type === "preview.cdp.page"
                ? event.sessionId === run.sessionId &&
                  (event.message.kind === "select"
                    ? (setSelect(event.message), setSelectOpen(true))
                    : callbacks.current.onPick(event.message))
                : event.type === "window.focusChanged" && !event.focused && onWindowBlur());
        })
      : () => undefined;
    const started = (sessionId: string, title: string, url: string): void => {
      const mine = run.early.filter((event) => event.sessionId === sessionId);
      run.sessionId = sessionId;
      run.connected = true;
      run.early = [];
      sessionRef.current = sessionId;
      sentSizeRef.current = paneRef.current;
      // 앞선 프레임은 ack만, 마지막 것만 그림
      mine.slice(0, -1).forEach(ack);
      mine.slice(-1).forEach(queue);
      callbacks.current.onState("connected", title);
      callbacks.current.onNavigate(url);
      callbacks.current.onReady(true);
      toastOnceRef.current(
        "connect",
        sessionId,
        `${title || "Electron 앱"}에 연결됐어요`,
        "앱 창은 뒤로 보내거나 최소화해 두세요",
      );
    };
    void (
      run.live &&
      window.ade
        .invoke("preview.cdp.connect", {
          port: target.port,
          pageId: target.pageId,
          maxWidth: devicePx(paneRef.current.width),
          maxHeight: devicePx(paneRef.current.height),
        })
        .then((result) =>
          result.ok
            ? run.live
              ? started(result.value.sessionId, result.value.title, result.value.url)
              : void window.ade.invoke("preview.cdp.disconnect", { sessionId: result.value.sessionId })
            : run.live && callbacks.current.onFail(`http://127.0.0.1:${target.port}/`),
        )
    );
    return () => {
      const sessionId = run.sessionId;
      const wasLive = run.live;
      run.live = false;
      unsubscribe();
      sessionRef.current = null;
      sessionId && void window.ade.invoke("preview.cdp.disconnect", { sessionId });
      wasLive && callbacks.current.onReady(false);
    };
  }, [target.port, target.pageId, measured]);

  useEffect(() => {
    layoutRef.current = layout;
    callbacks.current.onView({ frame, layout, keysToApp });
  }, [frame, layout, keysToApp]);

  // 정리: 남은 그림·예약한 움직임
  useEffect(
    () => () => {
      paintedRef.current?.bitmap.close();
      paintedRef.current = null;
      const pending = moveRef.current.frame;
      pending !== null && cancelAnimationFrame(pending);
    },
    [],
  );

  useImperativeHandle(ref, (): PreviewSurface => {
    const live = (): string | null => sessionRef.current;
    const go = (action: "back" | "forward" | "reload"): void => {
      const sessionId = live();
      void (sessionId && window.ade.invoke("preview.cdp.navigate", { sessionId, action }));
    };
    return {
      back: () => go("back"),
      forward: () => go("forward"),
      reload: () => go("reload"),
      goPath: (path) => {
        const sessionId = live();
        void (sessionId && window.ade.invoke("preview.cdp.navigate", { sessionId, path }));
      },
      command: (command) => sendCommand(live(), command),
      capture: async (rect) => {
        const sessionId = live();
        const result = sessionId ? await window.ade.invoke("preview.cdp.capture", { sessionId, rect }) : null;
        return result?.ok ? result.value : null;
      },
      viewport: () => paintedRef.current?.size ?? NO_SIZE,
      toPane: (rect) => toPane(rect, layout),
    };
  }, [layout]);

  // mouseMoved는 화면 갱신마다 한 번 (설계 5.2)
  const queueMove = (input: CdpInput | null): void => {
    moveRef.current = { ...moveRef.current, input };
    moveRef.current.frame === null &&
      (moveRef.current = {
        ...moveRef.current,
        frame: requestAnimationFrame(() => {
          const pending = moveRef.current.input;
          moveRef.current = { input: null, frame: null };
          sendInput(sessionRef.current, pending);
        }),
      });
  };
  const onMouse = (event: React.MouseEvent<HTMLDivElement>): void => {
    const input = mouseInputOf(
      event.nativeEvent as Parameters<typeof mouseInputOf>[0],
      layoutRef.current,
      originOf(event.currentTarget),
    );
    event.type === "mousemove" ? queueMove(input) : sendInput(sessionRef.current, input);
  };
  const onKey = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    const { forward } = keyInputOf(event.nativeEvent as Parameters<typeof keyInputOf>[0], IS_MAC);
    // 넘긴 키는 ADE가 쓰지 않게 막음 (ADE 단축키·조합 중 키는 그대로 둠)
    void (forward.length > 0 && (event.preventDefault(), event.stopPropagation()));
    forward.forEach((input) => sendInput(sessionRef.current, input));
  };

  const anchor = select ? selectMenuAnchor(select.rect, layout) : null;

  return (
    <>
      <div
        data-component="PreviewScreencast"
        className={cn(
          "relative flex min-h-0 min-w-0 flex-1 overflow-hidden",
          keysToApp && "outline-2 -outline-offset-2 outline-accent",
        )}
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
        onMouseDown={(event) => {
          // 캔버스를 누르면 키가 앱으로 (기본 동작은 포커스를 body로 옮김)
          event.preventDefault();
          inputRef.current?.focus({ preventScroll: true });
          onMouse(event);
        }}
        onMouseUp={onMouse}
        onMouseMove={onMouse}
        onWheel={(event) =>
          sendInput(
            sessionRef.current,
            wheelInputOf(event.nativeEvent, layoutRef.current, originOf(event.currentTarget)),
          )
        }
        // 우클릭은 앱으로만 (앱 메뉴는 진짜 창에 뜸, 설계 4.4)
        onContextMenu={(event) => event.preventDefault()}
      >
        <canvas
          ref={canvasRef}
          className={cn("pointer-events-none absolute inset-0 size-full", stage && "opacity-50")}
        />
        {stage === "restarting" && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span role="status" className="rounded-md px-4 py-2 text-callout text-fg glass-l3">
              앱이 다시 시작되는 중이에요
            </span>
          </div>
        )}
        <textarea
          ref={inputRef}
          aria-label="앱 조작"
          spellCheck={false}
          className="pointer-events-none absolute top-0 left-0 size-px resize-none opacity-0"
          onFocus={() => setKeysToApp(true)}
          onBlur={() => setKeysToApp(false)}
          onKeyDown={onKey}
          onKeyUp={onKey}
          onInput={(event) => {
            const input = insertedTextOf(event.nativeEvent as InputEvent);
            sendInput(sessionRef.current, input);
            // 앱으로 간 글자는 비움 (조합 중 글자는 compositionend가 비움)
            input && (event.currentTarget.value = "");
          }}
          onCompositionUpdate={(event) =>
            sendInput(sessionRef.current, compositionInputOf("compositionupdate", event.data))
          }
          onCompositionEnd={(event) => {
            sendInput(sessionRef.current, compositionInputOf("compositionend", event.data));
            // 조합이 끝난 글자는 앱으로 갔으니 비움
            event.currentTarget.value = "";
          }}
        />
      </div>
      {/* 캔버스 밖 형제로 둠: 포털 안 클릭이 React 트리로 올라와 앱 입력이 되지 않게 */}
      {select && anchor && (
        <>
          <div
            ref={selectAnchorRef}
            aria-hidden
            className="pointer-events-none absolute"
            style={{ left: anchor.x, top: anchor.y, width: anchor.width, height: anchor.height }}
          />
          <Menu open={selectOpen} onOpenChange={setSelectOpen}>
            <MenuContent
              anchor={selectAnchorRef}
              // 닫히면 키가 다시 앱으로
              finalFocus={inputRef}
              aria-label="옵션"
              className="max-h-(--available-height) min-w-(--anchor-width) overflow-y-auto"
            >
              <MenuRadioGroup
                value={select.selectedIndex}
                onValueChange={(index) =>
                  sendCommand(sessionRef.current, { type: "selectValue", index: Number(index) })
                }
              >
                {select.options.map((option, index) => (
                  <MenuRadioItem key={index} value={index} disabled={option.disabled}>
                    {option.label}
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuContent>
          </Menu>
        </>
      )}
    </>
  );
};
