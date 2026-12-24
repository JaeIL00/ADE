import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import {
  PREVIEW_PARTITION,
  type PageCommand,
  type PickMessage,
  PickMessageSchema,
  type PreviewTarget,
  type Size,
  hiddenWebPortsOf,
  previewCandidates,
  previewTargets,
  previewUrlOf,
} from "#shared/domain/preview.mts";
import type { Job } from "#shared/domain/jobs.mts";
import { uiTargetsOf } from "#shared/domain/attachment.mts";
import { buildSourceLinkRequest } from "#shared/domain/ui-request.mts";
import { AlertDialog } from "../../components/ui/AlertDialog.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { InlineBanner } from "../../components/ui/InlineBanner.tsx";
import { errorToast, useToast } from "../../components/ui/Toast.tsx";
import { Tooltip } from "../../components/ui/Tooltip.tsx";
import { useChatStore } from "../../stores/chat.mts";
import { type ChatCommands, useChatCommands } from "../../stores/chat-actions.mts";
import { useDevPorts } from "../../stores/dev-ports.mts";
import { useLayoutStore } from "../../stores/layout.mts";
import { requestComposerFocus } from "../../stores/composer-focus.mts";
import { addAttachmentToChat, useSelectionBridge } from "../../stores/selection-bridge.mts";
import { chatOf, useScope, useScopeVisible } from "../../stores/scope.mts";
import { useJobLocalUrl } from "../bottom-panel/use-job-url.mts";
import { connectedCommands } from "../chat-tabs/chat-tabs.mts";
import { withThumbnail } from "../composer/image-thumbnail.mts";
import { Icon } from "../../theme/icons.tsx";
import { OverlayCapsule } from "./OverlayCapsule.tsx";
import { PickInput } from "./PickInput.tsx";
import { type AppWindow, PreviewHeader } from "./PreviewHeader.tsx";
import { PreviewScreencast, type ScreencastState, type ScreencastView } from "./PreviewScreencast.tsx";
import { DEBUG_PORT_NOTE, ELECTRON_RUN_COMMAND, bannerOf } from "./electron-banners.mts";
import type { PreviewSurface } from "./preview-surface.mts";
import { reconnectStage, sizeLabelOf } from "./screencast-model.mts";
import {
  DONE_MS,
  appAccepted,
  captureRect,
  effectiveTarget,
  pickActionOf,
  pickChipOf,
  pickModeOnLoad,
  pickRectOf,
  placeInput,
  previewTargetOfUrl,
  probePortsOf,
  screenshotAttachment,
  targetOfInput,
  turnEventOf,
  type PinGroup,
  type PickResult,
  endedPins,
  hintActionOf,
  sameScreen,
  uiTargetOfPick,
  usePreviewStore,
} from "./preview-model.mts";

// 쓰는 webview 메서드만 (Electron WebviewTag의 일부 — 렌더러는 electron 타입을 쓰지 않음)
type WebviewElement = HTMLWebViewElement & {
  readonly goBack: () => void;
  readonly goForward: () => void;
  readonly reload: () => void;
  readonly loadURL: (url: string) => Promise<void>;
  readonly send: (channel: string, ...args: unknown[]) => Promise<void>;
  readonly getWebContentsId: () => number;
};

type NavigateEvent = Event & { readonly url: string; readonly isMainFrame?: boolean };
type FailLoadEvent = Event & {
  readonly errorCode: number;
  readonly validatedURL: string;
  readonly isMainFrame: boolean;
};

type IpcMessageEvent = Event & { readonly channel: string; readonly args: readonly unknown[] };

// 프리뷰 preload와 주고받는 채널 (src/preload/preview.mts)
const PICK_CHANNEL = "ade:pick";
const PICK_MODE_CHANNEL = "ade:pick-mode";
const PICK_CLEAR_CHANNEL = "ade:pick-clear";
const PIN_CHANNEL = "ade:pin";
// 핀이 초록으로 남는 시간 (설계 3.4)
const PIN_DONE_MS = 2000;

// 이동이 다른 이동으로 끊김 (실패 아님)
const ERR_ABORTED = -3;
// 앱 창 목록 다시 읽기 (새 창은 목록에만 추가, 설계 6장)
const APP_WINDOWS_MS = 2000;
// 아직 답이 없는 디버깅 포트를 다시 물어보는 간격
const PROBE_MS = 2000;
// 끊긴 뒤 안내 단계 다시 재기
const STAGE_TICK_MS = 1000;

// 안내 명령 + [복사] + ⓘ 보안 안내 (설계 4.3·5.6)
const RunCommand: React.FC<{ readonly onCopy: () => void }> = ({ onCopy }) => (
  <>
    <code className="shrink-0 font-mono text-caption text-fg-secondary">{ELECTRON_RUN_COMMAND}</code>
    <Button variant="plain" size="sm" onClick={onCopy}>
      복사
    </Button>
    <Tooltip label={DEBUG_PORT_NOTE}>
      {/* 키보드로도 안내를 볼 수 있게 포커스 가능 */}
      <span tabIndex={0} aria-label={DEBUG_PORT_NOTE} className="flex shrink-0 items-center text-fg-tertiary">
        <Icon concept="info" size={12} />
      </span>
    </Tooltip>
  </>
);

type PreviewWebviewProps = {
  readonly src: string;
  readonly ref: React.Ref<PreviewSurface>;
  readonly onReady: (ready: boolean) => void;
  readonly onNavigate: (url: string) => void;
  readonly onFail: (url: string) => void;
  readonly onPick: (message: PickMessage) => void;
};

// 포트마다 하나: src는 붙일 때 한 번만 (바꾸면 Electron이 다시 로드하므로 이후 이동은 loadURL)
const PreviewWebview: React.FC<PreviewWebviewProps> = ({ src, ref, onReady, onNavigate, onFail, onPick }) => {
  const [initialSrc] = useState(src);
  const elementRef = useRef<WebviewElement | null>(null);
  // 머리·입력창·보내기가 쓰는 손잡이 (선택 상태·핀은 preload 채널로)
  useImperativeHandle(ref, (): PreviewSurface => {
    const element = (): WebviewElement | null => elementRef.current;
    const send = (channel: string, ...args: unknown[]): void =>
      void element()
        ?.send(channel, ...args)
        .catch(() => undefined);
    return {
      back: () => element()?.goBack(),
      forward: () => element()?.goForward(),
      reload: () => element()?.reload(),
      goPath: (path) =>
        void element()
          ?.loadURL(`${new URL(initialSrc).origin}${path}`)
          .catch(() => undefined),
      command: (command: PageCommand) =>
        command.type === "mode"
          ? send(PICK_MODE_CHANNEL, command.on)
          : command.type === "clear"
            ? send(PICK_CLEAR_CHANNEL)
            : command.type === "pin"
              ? send(PIN_CHANNEL, { id: command.id, rect: command.rect, state: command.state, index: command.index })
              : // webview 프리뷰는 select 대체 목록을 쓰지 않음
                undefined,
      capture: async (rect) => {
        const webview = element();
        const result = webview
          ? await window.ade.invoke("preview.capture", { webContentsId: webview.getWebContentsId(), rect })
          : null;
        return result?.ok ? result.value : null;
      },
      viewport: () => ({ width: element()?.clientWidth ?? 0, height: element()?.clientHeight ?? 0 }),
      toPane: (rect) => rect,
    };
  }, [initialSrc]);
  useEffect(() => {
    const webview = elementRef.current;
    const ready = (): void => onReady(true);
    const navigate = (event: Event): void => {
      const { url, isMainFrame } = event as NavigateEvent;
      isMainFrame !== false && onNavigate(url);
    };
    const fail = (event: Event): void => {
      const { errorCode, validatedURL, isMainFrame } = event as FailLoadEvent;
      isMainFrame && errorCode !== ERR_ABORTED && onFail(validatedURL);
    };
    // 프리뷰 페이지가 보낸 값은 스키마를 통과한 것만 씀 (설계 5.2)
    const message = (event: Event): void => {
      const { channel, args } = event as IpcMessageEvent;
      const parsed = channel === PICK_CHANNEL ? PickMessageSchema.safeParse(args[0]) : null;
      parsed?.success && onPick(parsed.data);
    };
    webview?.addEventListener("dom-ready", ready);
    webview?.addEventListener("did-navigate", navigate);
    webview?.addEventListener("did-navigate-in-page", navigate);
    webview?.addEventListener("did-fail-load", fail);
    webview?.addEventListener("ipc-message", message);
    return () => {
      webview?.removeEventListener("dom-ready", ready);
      webview?.removeEventListener("did-navigate", navigate);
      webview?.removeEventListener("did-navigate-in-page", navigate);
      webview?.removeEventListener("did-fail-load", fail);
      webview?.removeEventListener("ipc-message", message);
      onReady(false);
    };
  }, [onReady, onNavigate, onFail, onPick]);
  return (
    <webview
      ref={elementRef}
      src={initialSrc}
      // main이 어차피 덮어쓰지만 같은 값으로 (설계 5.1)
      partition={PREVIEW_PARTITION}
      // 로그인 팝업은 main이 같은 저장 공간의 작은 창으로 엶 (설계 6장)
      {...({ allowpopups: "" } as object)}
      className="flex min-h-0 flex-1"
    />
  );
};

// 실행 중인 백그라운드 명령 출력의 로컬 주소를 알림 (작업 행과 같은 훅)
const JobUrlProbe: React.FC<{
  readonly job: Job;
  readonly loadOutput: ((taskId: string) => Promise<string | null>) | undefined;
  readonly onUrl: (taskId: string, url: string | null) => void;
}> = ({ job, loadOutput, onUrl }) => {
  const url = useJobLocalUrl(job, loadOutput);
  useEffect(() => {
    onUrl(job.taskId, url);
    return () => onUrl(job.taskId, null);
  }, [job.taskId, url, onUrl]);
  return null;
};

type PreviewPaneProps = {
  // [터미널 열기]: 검토 열·하단 터미널 펼침
  readonly onOpenTerminal: () => void;
};

/**
 * UI 모드 프리뷰 (설계 3.1~3.3): 머리 + webview, dev 서버가 없으면 배너
 */
export const PreviewPane: React.FC<PreviewPaneProps> = ({ onOpenTerminal }) => {
  const scope = useScope();
  const visible = useScopeVisible();
  const toast = useToast();
  const stored = usePreviewStore((state) => state.target);
  const dead = usePreviewStore((state) => state.dead);
  const pickMode = usePreviewStore((state) => state.pickMode);
  const pick = usePreviewStore((state) => state.pick);
  const sourceLinked = usePreviewStore((state) => state.sourceLinked);
  const hasPick = pick !== null;
  const overlay = usePreviewStore((state) => state.overlay);
  const running = useChatStore((state) => state.running);
  // 활성 탭 컴포저의 UI 대상 수와 붙일 곳 (V2 3.5)
  const collected = useSelectionBridge((state) => state.uiTargets);
  const attachable = useSelectionBridge((state) => state.onAttach !== null);
  const dispatch = usePreviewStore((state) => state.dispatch);
  const ports = useDevPorts((state) => state.ports);
  const debugPorts = useDevPorts((state) => state.debugPorts);
  const electronSeen = useDevPorts((state) => state.electronSeen);
  // 자동 감지한 디버깅 포트 중 Electron 앱으로 확인된 것: 창 제목·page 주소 (설계 5.1, E10)
  const [apps, setApps] = useState<
    Readonly<Record<number, { readonly title: string; readonly urls: readonly string[] }>>
  >({});
  // 확인 안 된 포트는 PROBE_MS마다 다시 물음 (앱이 시작 중이면 늦게 답하고, 터미널 줄을 놓칠 수도 있음)
  const probePorts = useMemo(() => probePortsOf(debugPorts, electronSeen), [debugPorts, electronSeen]);
  useEffect(() => {
    const ask = (): void =>
      probePorts
        .filter((port) => !(port in apps))
        .forEach(
          (port) =>
            void window.ade.invoke("preview.cdp.targets", { port }).then((result) => {
              const urls = result.ok ? result.value.pages.map((page) => page.url) : [];
              const accepted =
                result.ok && result.value.electron && appAccepted({ port, urls, debugPorts, webPorts: ports });
              void (
                accepted &&
                (setApps((current) => ({
                  ...current,
                  [port]: { title: result.value.pages[0]?.title ?? "", urls },
                })),
                dispatch({ type: "portAlive", port }))
              );
            }),
        );
    const pending = visible && probePorts.some((port) => !(port in apps));
    const timer = pending ? (ask(), setInterval(ask, PROBE_MS)) : null;
    return () => {
      timer && clearInterval(timer);
    };
  }, [probePorts, apps, visible, debugPorts, ports, dispatch]);
  const appTitles = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(apps).flatMap(([port, app]) => (app.title ? [[Number(port), app.title] as const] : [])),
      ),
    [apps],
  );
  const jobs = useChatStore((state) => state.jobs);
  const loadOutput = useChatCommands((state) => state.commands?.jobOutput);
  const [jobUrls, setJobUrls] = useState<Readonly<Record<string, string>>>({});
  const onJobUrl = useCallback(
    (taskId: string, url: string | null) =>
      setJobUrls((urls) => ({
        ...Object.fromEntries(Object.entries(urls).filter(([id]) => id !== taskId)),
        ...(url ? { [taskId]: url } : {}),
      })),
    [],
  );
  // Electron 앱의 화면 dev 서버 포트는 웹 후보에서 뺌 (E10), Electron 후보는 확인된 앱만
  const hiddenWebPorts = useMemo(() => hiddenWebPortsOf(Object.values(apps).flatMap((app) => app.urls)), [apps]);
  const candidates = useMemo(
    () =>
      previewTargets({
        webPorts: previewCandidates(ports, Object.values(jobUrls)),
        debugPorts: probePorts.filter((port) => port in apps),
        hiddenWebPorts,
      }),
    [ports, probePorts, jobUrls, apps, hiddenWebPorts],
  );
  const target = effectiveTarget({ target: stored, dead }, candidates, hiddenWebPorts);
  // 손잡이: 콜백·이벤트는 ref로, 그리기(입력창 자리)는 상태로 (렌더 중 ref 읽기 금지)
  const surfaceRef = useRef<PreviewSurface | null>(null);
  const [surface, setSurface] = useState<PreviewSurface | null>(null);
  const attachSurface = useCallback((next: PreviewSurface | null) => {
    surfaceRef.current = next;
    setSurface(next);
  }, []);
  // Electron 앱 화면: 창 제목·축소 배치·키 포커스 (머리·입력창 자리)
  const [appTitle, setAppTitle] = useState("");
  const [view, setView] = useState<ScreencastView | null>(null);
  // 주소를 직접 고치면 webview를 새로 붙임 (dom-ready 전이라 loadURL을 못 쓸 때), [다시 연결]도
  const [loadId, setLoadId] = useState(0);
  // 화면이 붙는 단위 (대상·page·다시 붙이기)
  const screencastKey = target?.kind === "electron" ? `${target.port}:${target.pageId}:${loadId}` : null;
  // 끊긴 시각 (설계 4.3): 다른 화면으로 바뀌면 무시
  const [lost, setLost] = useState<{ readonly key: string; readonly at: number; readonly closed: boolean } | null>(
    null,
  );
  const onAppState = useCallback(
    (state: ScreencastState, title: string) => {
      setAppTitle(title);
      setLost((current) =>
        state === "connected" || screencastKey === null
          ? null
          : {
              key: screencastKey,
              at: current?.key === screencastKey ? current.at : Date.now(),
              closed: state === "closed",
            },
      );
    },
    [screencastKey],
  );
  const [now, setNow] = useState(0);
  useEffect(() => {
    const timer = lost && !lost.closed ? setInterval(() => setNow(Date.now()), STAGE_TICK_MS) : null;
    return () => {
      timer && clearInterval(timer);
    };
  }, [lost]);
  const stage =
    lost && lost.key === screencastKey ? (lost.closed ? "gone" : reconnectStage(Math.max(0, now - lost.at))) : null;
  const banner = bannerOf({ target, electronSeen, stage });
  // 지금 Electron 대상의 창들 (주기적으로 다시 읽어 새 창을 목록에 추가)
  const appPort = target?.kind === "electron" && visible ? target.port : null;
  const [appWindows, setAppWindows] = useState<{ readonly port: number; readonly pages: readonly AppWindow[] } | null>(
    null,
  );
  useEffect(() => {
    const load = (port: number): void =>
      void window.ade.invoke("preview.cdp.targets", { port }).then((result) => {
        const pages = result.ok ? result.value.pages.map(({ id, title }) => ({ id, title })) : null;
        // 같으면 다시 그리지 않음
        pages &&
          setAppWindows((current) =>
            current?.port === port && JSON.stringify(current.pages) === JSON.stringify(pages)
              ? current
              : { port, pages },
          );
      });
    const timer = appPort === null ? null : (load(appPort), setInterval(() => load(appPort), APP_WINDOWS_MS));
    return () => {
      timer && clearInterval(timer);
    };
  }, [appPort]);
  const addressRef = useRef<HTMLInputElement | null>(null);
  const [ready, setReady] = useState(false);
  // 칩 툴팁도 같은 화면인지 보므로 스토어에 둠
  const currentUrl = usePreviewStore((state) => state.url);
  const hint = usePreviewStore((state) => state.hint);
  const [confirmClear, setConfirmClear] = useState(false);
  // 프리뷰(webview) 크기: 입력창 자리·요청의 프리뷰 크기
  const [bounds, setBounds] = useState<Size>({ width: 0, height: 0 });
  const frameRef = useCallback((frame: HTMLDivElement | null) => {
    const observer = new ResizeObserver(
      ([entry]) =>
        entry &&
        setBounds({ width: Math.round(entry.contentRect.width), height: Math.round(entry.contentRect.height) }),
    );
    frame && observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const command = useCallback((next: PageCommand) => surfaceRef.current?.command(next), []);
  // 새로 뜬 페이지(HMR 전체 새로고침 포함)의 preload는 선택 상태를 모르므로 dom-ready마다 다시 보냄 (Review Focus 1)
  const onReady = useCallback(
    (next: boolean) => {
      setReady(next);
      // 새 문서(전체 이동·새로고침)나 webview 분리 뒤엔 preload가 대상을 추적 못 함
      dispatch({ type: "pickStale" });
      next && command({ type: "mode", on: pickModeOnLoad(usePreviewStore.of(scope).getState()) });
    },
    [scope, dispatch, command],
  );
  const onPick = useCallback((message: PickMessage) => dispatch(pickActionOf(message)), [dispatch]);
  // 보낸 대상 핀 묶음 (보낸 순서): 자기 턴이 끝나면 초록 → 2초 뒤 지움 (설계 3.4, V2 C16)
  const pinGroupsRef = useRef<readonly PinGroup[]>([]);
  // 마지막 턴이 끝난 시각과 캡슐 다시 그릴 시각 ("완료" 3초)
  const [clock, setClock] = useState<{ readonly doneAt: number | null; readonly now: number }>({
    doneAt: null,
    now: 0,
  });
  // 활성 대화 탭의 턴 변화 → 겹친 대화 펼침·접힘 (U7, 탭을 바꾸면 그 탭을 구독)
  const chatApi = useChatStore.useApi();
  useEffect(
    () =>
      chatApi.subscribe((next, prev) => {
        const event = turnEventOf(prev, next);
        event && dispatch({ type: "turn", event });
        const { done, rest } =
          event === "ended"
            ? endedPins(pinGroupsRef.current, prev.turns.at(-1)?.userText ?? null)
            : { done: [], rest: pinGroupsRef.current };
        // 대기열에 새 메시지: 지금 화면의 UI 대상마다 핀 (컴포저 칩·입력창 보내기가 같은 길, V2 F2 5단계)
        const added = next.queued.length > prev.queued.length ? next.queued.at(-1) : undefined;
        const pins = added
          ? uiTargetsOf(added.attachments)
              .filter((attachment) => sameScreen(attachment.target.url, currentUrl ?? ""))
              .map((attachment) => ({ id: attachment.id, rect: pickRectOf(attachment.target.pick) }))
          : [];
        const groups = added && pins.length > 0 ? [...rest, { text: added.text, pins }] : rest;
        // 쉬는데 남은 묶음 = 턴이 되지 못함(보내기 실패·새 대화·이어가기): 파랑으로 남지 않게 지움
        const stale = !next.running && next.queued.length === 0 ? groups : [];
        pinGroupsRef.current = stale.length > 0 ? [] : groups;
        stale.flatMap((group) => group.pins).forEach((pin) => command({ type: "pin", ...pin, state: "clear" }));
        pins.forEach((pin) => command({ type: "pin", ...pin, state: "active" }));
        done.forEach((pin) => command({ type: "pin", ...pin, state: "done" }));
        done.length > 0 &&
          setTimeout(() => done.forEach((pin) => command({ type: "pin", ...pin, state: "clear" })), PIN_DONE_MS);
        const at = Date.now();
        event === "ended" && setClock({ doneAt: at, now: at });
      }),
    [chatApi, dispatch, command, currentUrl],
  );
  // 탭을 바꾸면 앞 탭의 턴 끝을 볼 수 없으므로 그 탭 핀을 지움
  useEffect(
    () => () => {
      pinGroupsRef.current
        .flatMap((group) => group.pins)
        .forEach((pin) => command({ type: "pin", ...pin, state: "clear" }));
      pinGroupsRef.current = [];
    },
    [chatApi, command],
  );
  // "완료"가 지나면 캡슐을 다시 그림
  useEffect(() => {
    const timer =
      clock.doneAt === null ? null : setTimeout(() => setClock((c) => ({ ...c, now: Date.now() })), DONE_MS);
    return () => {
      timer && clearTimeout(timer);
    };
  }, [clock.doneAt]);
  useEffect(() => {
    ready && command({ type: "mode", on: pickModeOnLoad(usePreviewStore.of(scope).getState()) });
  }, [ready, pickMode, scope, command]);
  // 칩 hover 하이라이트 (V2 C13): 바뀌면 이전 hint를 지우고 새로 (새 문서면 다시 보냄)
  useEffect(() => {
    const next = hint && ready ? hintActionOf(hint, currentUrl).command : null;
    next && command(next);
    return () => {
      next && command({ ...next, state: "clear" });
    };
  }, [hint, currentUrl, ready, command]);
  // 다른 대화 탭으로 바꾸면 숨은 탭 칩의 hint가 남지 않게 (숨은 탭은 언마운트되지 않음)
  useEffect(() => dispatch({ type: "hint", hint: null }), [chatApi, dispatch]);
  // 입력창이 닫히면(고른 대상 없음) 대상 추적을 끝내게 함
  useEffect(() => {
    ready && !hasPick && command({ type: "clear" });
  }, [ready, hasPick, command]);

  const navigate = (next: PreviewTarget): void => {
    dispatch({ type: "navigate", target: next });
    const surface = surfaceRef.current;
    surface && ready && next.kind === "web" && target?.kind === "web" && next.port === target.port
      ? surface.goPath(next.path)
      : setLoadId((id) => id + 1);
  };
  // 주소 칸 Enter: 숫자만이면 먼저 디버깅 포트로 물어 답하면 Electron (판별 없이, 설계 5.1), Electron 대상의 "/경로"는 그 앱 안 이동
  const enterAddress = async (text: string): Promise<void> => {
    const input = text.trim();
    const probe = /^\d+$/.test(input) ? await window.ade.invoke("preview.cdp.targets", { port: Number(input) }) : null;
    const inApp = target?.kind === "electron" && input.startsWith("/");
    const next: PreviewTarget | null = probe?.ok
      ? { kind: "electron", port: Number(input), pageId: null }
      : inApp
        ? null
        : targetOfInput(input, target?.kind === "web" ? target : null);
    void (next ? navigate(next) : inApp && surfaceRef.current?.goPath(input));
  };
  // 앱 안 이동 기억은 웹 대상만
  const port = target?.kind === "web" ? target.port : null;
  // 접속 실패는 웹·Electron 모두 그 포트를 후보에서 뺌
  const targetPort = target?.port ?? null;
  const onNavigate = useCallback(
    (url: string) => {
      dispatch({ type: "url", url });
      // 앱 안 이동도 마지막 주소로 기억 (같은 포트만 — 다른 포트로 바꾸면 webview를 새로 붙이게 됨)
      const next = previewTargetOfUrl(url);
      next && next.port === port && dispatch({ type: "navigate", target: next });
    },
    [dispatch, port],
  );
  const onFail = useCallback(
    (url: string) => {
      // 외부 페이지 실패는 dev 서버가 죽은 게 아님
      targetPort !== null &&
        previewTargetOfUrl(url)?.port === targetPort &&
        dispatch({ type: "portDead", port: targetPort });
    },
    [dispatch, targetPort],
  );
  // 활성 대화 탭 (연결 전이면 기다림): 못 하면 알림, 되면 보내기 전에 겹친 대화를 펼침 (턴이 빨리 끝나도 순서가 뒤집히지 않게)
  const openChat = async (): Promise<ChatCommands | null> => {
    const commands = await connectedCommands(chatOf(scope));
    commands
      ? dispatch({ type: "turn", event: "sent" })
      : toast.add(errorToast("Claude에 연결되지 않아 보내지 못했습니다."));
    return commands;
  };
  // 소스 위치 연결 요청 (설계 5.3)
  const requestSourceLink = async (): Promise<void> => {
    const commands = await openChat();
    await commands?.send(buildSourceLinkRequest());
  };
  // 고른 대상 캡처 (보내기·붙이기 공통): 스크린샷·화면 주소·크기·Electron 창 제목
  const capturePick = async (): Promise<Omit<Parameters<typeof uiTargetOfPick>[0], "note"> | null> => {
    const surface = surfaceRef.current;
    const current = usePreviewStore.of(scope).getState().pick;
    const viewport = surface?.viewport() ?? { width: 0, height: 0 };
    const capture = surface && current ? await surface.capture(captureRect(current.rect, viewport)) : null;
    // 캡처를 못 해도 대상 정보는 씀 (소스 위치·요소 정보로 찾을 수 있음)
    const shot = capture ? await withThumbnail(screenshotAttachment(capture, "ui-선택.png")) : null;
    const pick: PickResult | null = current?.message ?? null;
    return pick
      ? {
          pick,
          url: currentUrl ?? (target?.kind === "web" ? previewUrlOf(target) : ""),
          viewport,
          // Electron 대상이면 화면 줄에 창 제목 (설계 UI-MODE-ELECTRON 5.4)
          ...(target?.kind === "electron" ? { app: { title: appTitle } } : {}),
          image: shot?.kind === "image" ? shot : null,
        }
      : null;
  };
  // 보내기 (설계 3.4·4장): 캡처 → UI 대상 하나로 활성 대화 탭에 (요청 글·핀은 send·대기열 구독이 만듦)
  const sendPick = async (prompt: string): Promise<void> => {
    const captured = await capturePick();
    const commands = captured ? await openChat() : null;
    commands && captured && (await commands.send(prompt, [uiTargetOfPick({ ...captured, note: "" })]));
    commands && dispatch({ type: "pickCleared" });
  };
  // 대화에 붙이기 (V2 C10): 캡처 → 컴포저 칩 → 겹친 대화 펼침 → 컴포저 포커스, 핀 없음 (아직 안 보냄)
  const attachPick = async (note: string): Promise<void> => {
    const captured = await capturePick();
    captured && addAttachmentToChat(uiTargetOfPick({ ...captured, note }));
    captured && dispatch({ type: "overlay", open: true });
    captured && dispatch({ type: "pickCleared" });
    captured && requestAnimationFrame(requestComposerFocus);
  };
  const copyCommand = (): void =>
    void window.ade.invoke("clipboard.writeText", { text: ELECTRON_RUN_COMMAND }).then((result) => {
      result.ok
        ? toast.add({ title: "명령 복사함", type: "success" })
        : toast.add(errorToast("명령을 복사하지 못했습니다."));
    });
  const clearData = async (): Promise<void> => {
    const result = await window.ade.invoke("preview.clearData", {});
    result.ok
      ? ready && surfaceRef.current?.reload()
      : toast.add(errorToast("프리뷰 로그인 정보를 지우지 못했습니다."));
  };

  return (
    <section data-component="PreviewPane" className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      {jobs
        .filter((job) => job.kind === "bash")
        .map((job) => (
          <JobUrlProbe key={job.taskId} job={job} loadOutput={loadOutput} onUrl={onJobUrl} />
        ))}
      <PreviewHeader
        target={target}
        candidates={candidates}
        currentUrl={target?.kind === "web" ? currentUrl : null}
        ready={ready}
        app={
          target?.kind === "electron"
            ? {
                title: appTitle,
                url: currentUrl ?? "",
                size: view?.frame ? sizeLabelOf(view.frame, view.layout) : null,
                keysToApp: view?.keysToApp ?? false,
                reconnecting: stage === "quiet" || stage === "restarting",
              }
            : null
        }
        appTitles={appTitles}
        appWindows={appWindows?.port === appPort ? appWindows.pages : []}
        pickMode={pickMode}
        sourceLinked={sourceLinked}
        addressRef={addressRef}
        onBack={() => surfaceRef.current?.back()}
        onForward={() => surfaceRef.current?.forward()}
        onReload={() => surfaceRef.current?.reload()}
        onNavigate={navigate}
        onAddress={(text) => void enterAddress(text)}
        onPick={() => dispatch({ type: "pickMode", on: !pickMode })}
        onRequestSourceLink={() => void requestSourceLink()}
        onMaximize={() =>
          useLayoutStore.of(scope).getState().dispatch({ type: "collapsedChanged", pane: "side", collapsed: true })
        }
        onClearData={() => setConfirmClear(true)}
        // 연결 끊기: 이 포트를 후보에서 빼 다른 대상으로 (다시 고르면 붙음)
        onDisconnect={() => target?.kind === "electron" && dispatch({ type: "portDead", port: target.port })}
      />
      {banner === "electronHint" && (
        <InlineBanner tone="info" icon="electronApp">
          <span className="min-w-0 flex-1">
            Electron 앱의 화면만 열려서 비어 보일 수 있어요. 디버깅 포트로 다시 실행하면 앱 그대로 보여요
          </span>
          <RunCommand onCopy={copyCommand} />
        </InlineBanner>
      )}
      {banner === "gone" && (
        <InlineBanner tone="warning" icon="warning">
          <span className="min-w-0 flex-1">앱이 종료됐어요</span>
          <Button variant="plain" size="sm" onClick={() => setLoadId((id) => id + 1)}>
            다시 연결
          </Button>
        </InlineBanner>
      )}
      {!target ? (
        <>
          <InlineBanner tone="info" icon="info">
            <span className="min-w-0 flex-1">이 작업 공간에서 실행 중인 dev 서버를 찾지 못했어요</span>
            <Button variant="plain" size="sm" onClick={onOpenTerminal}>
              터미널 열기
            </Button>
            <Button variant="plain" size="sm" onClick={() => addressRef.current?.focus()}>
              주소 직접 입력
            </Button>
          </InlineBanner>
          <InlineBanner tone="info" icon="electronApp">
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
              <span>Electron 앱을 보려면 디버깅 포트로 실행하세요</span>
              <span className="text-fg-secondary">실행하면 여기서 자동으로 연결돼요</span>
            </span>
            <RunCommand onCopy={copyCommand} />
          </InlineBanner>
        </>
      ) : visible ? (
        <div ref={frameRef} className="relative flex min-h-0 flex-1">
          {target.kind === "web" ? (
            <PreviewWebview
              key={`${target.port}:${loadId}`}
              src={previewUrlOf(target)}
              ref={attachSurface}
              onReady={onReady}
              onNavigate={onNavigate}
              onFail={onFail}
              onPick={onPick}
            />
          ) : (
            <PreviewScreencast
              key={`${target.port}:${target.pageId}:${loadId}`}
              target={target}
              pane={bounds}
              stage={stage}
              ref={attachSurface}
              onReady={onReady}
              onNavigate={onNavigate}
              onFail={onFail}
              onPick={onPick}
              onState={onAppState}
              onView={setView}
            />
          )}
          {pick && (
            <PickInput
              chip={pickChipOf(pick)}
              // 앱 화면은 축소돼 있어 칸 좌표로 (webview는 그대로)
              position={placeInput(surface?.toPane(pick.rect) ?? pick.rect, pick.message.kind, bounds)}
              focusKey={pick.message}
              running={running}
              collected={collected}
              attachable={attachable}
              onSend={sendPick}
              onAttach={attachPick}
              onClose={() => dispatch({ type: "pickCleared" })}
            />
          )}
        </div>
      ) : (
        // 숨겨진 작업 공간은 webview를 내림 (돌아오면 기억한 주소로 다시 로드, 설계 3.1)
        <div className="flex-1" />
      )}
      {/* 접힌 대화 (설계 3.5): 누르면 직접 펼침 */}
      {overlay === "closed" && (
        <OverlayCapsule
          doneAt={clock.doneAt}
          now={clock.now}
          onOpen={() => dispatch({ type: "overlay", open: true })}
        />
      )}
      <AlertDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title="프리뷰 로그인 정보를 지울까요?"
        description="프리뷰 저장 공간의 쿠키와 저장소를 지웁니다. 모든 작업 공간의 프리뷰에서 로그아웃되며 되돌릴 수 없습니다."
        confirmLabel="지우기"
        destructive
        onConfirm={() => void clearData()}
      />
    </section>
  );
};
