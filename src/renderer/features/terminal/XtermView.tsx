import "@xterm/xterm/css/xterm.css";
import { joinWrapped } from "./exit-cause.mts";
import { useEffect, useRef, useState } from "react";
import { terminalAttachment } from "#shared/domain/attachment.mts";
import { DelayedLoading } from "../../components/ui/DelayedLoading.tsx";
import { Kbd } from "../../components/ui/Kbd.tsx";
import { Icon } from "../../theme/icons.tsx";
import { requestComposerFocus } from "../../stores/composer-focus.mts";
import { addAttachmentToChat, useSelectionBridge } from "../../stores/selection-bridge.mts";
import { type PtyCommands, type PtyEvent, PTY_ACK_CHARS } from "#shared/ipc/pty.contract.mts";
import type { HostClient } from "../../ipc/host-client.mts";
import { useAppearanceStore } from "../../stores/appearance.mts";
import { type WorkspaceScope, useScope, useScopeVisible } from "../../stores/scope.mts";
import { useTerminalStore } from "../../stores/terminal.mts";
import { createLinkProvider } from "./link-provider.mts";
import { createResizeNotifier } from "./resize-notifier.mts";
import { type XtermInstance, createXterm, refreshXtermTheme } from "./xterm-setup.mts";
import { Spinner } from "../../components/ui/Spinner.tsx";

// 셸 첫 출력을 기다리는 시간: 넘으면 "셸 시작 중…" (목업 09-02 "400ms")
const SHELL_WAIT_MS = 400;

export type PtyClient = HostClient<PtyCommands, PtyEvent>;

type XtermViewProps = {
  readonly client: PtyClient;
  readonly terminalId: string;
  readonly active: boolean;
  // 선택을 채팅에 첨부 (대화가 없는 SSH 창은 끔)
  readonly attachable?: boolean;
  // 첫 출력 전 안내 (SSH 창은 "연결 중…")
  readonly startingLabel?: string;
};

// 떠 있는 버튼 위치 (바깥 상자 기준 px)
type Anchor = { readonly left: number; readonly top: number };

// 선택 끝과 버튼 사이 (목업 09-07: 선택 끝 아래 8px)
const ANCHOR_GAP = 8;
// 버튼이 들어갈 자리 (오른쪽·아래 끝에서 잘리지 않게 안쪽으로 당김)
const BUTTON_ROOM = { width: 160, height: 28 };

/**
 * 선택 끝 바로 아래 위치 (선택이 화면 밖이면 null)
 * @param screen - 셀이 그려지는 .xterm-screen, outer - 버튼을 담는 상자
 */
const anchorOf = (
  terminal: XtermInstance["terminal"],
  screen: Element | null,
  outer: Element | null,
): Anchor | null => {
  const range = terminal.hasSelection() ? terminal.getSelectionPosition() : undefined;
  const box = screen?.getBoundingClientRect();
  const base = outer?.getBoundingClientRect();
  // 선택 끝은 0부터 세는 버퍼 좌표 [열(끝 제외), 행]
  const row = range ? range.end.y - terminal.buffer.active.viewportY : -1;
  const visible = range !== undefined && box !== undefined && base !== undefined && row >= 0 && row < terminal.rows;
  const cellWidth = visible ? box.width / terminal.cols : 0;
  const cellHeight = visible ? box.height / terminal.rows : 0;
  const below = visible ? box.top - base.top + (row + 1) * cellHeight + ANCHOR_GAP : 0;
  // 마지막 줄 근처면 선택 끝 줄 위로
  const above = visible ? box.top - base.top + row * cellHeight - ANCHOR_GAP - BUTTON_ROOM.height : 0;
  return visible
    ? {
        left: Math.max(
          0,
          Math.min(
            box.left - base.left + Math.min(range.end.x, terminal.cols) * cellWidth,
            base.width - BUTTON_ROOM.width,
          ),
        ),
        top: below + BUTTON_ROOM.height > base.height ? Math.max(0, above) : below,
      }
    : null;
};

// 터미널 선택 → 채팅 첨부 (TM-06): 첨부 칩 + 입력창 포커스, 선택은 그대로
const attachSelection = (terminal: XtermInstance["terminal"]): void => {
  const output = terminal.getSelection();
  output.trim() && addAttachmentToChat(terminalAttachment(output, crypto.randomUUID()));
  requestComposerFocus();
};

// 출력에서 첨부할 마지막 줄 수 (목업 09-08: 마지막 출력)
const EXIT_TAIL_LINES = 200;

// 종료: 마지막 출력을 스토어에 남기고, 본문 끝에 흐린 기록 줄 (목업 09-08 "[… · exit 1 · 10:21:07]")
const recordExit = (instance: XtermInstance, terminalId: string, code: number, scope: WorkspaceScope): void => {
  const buffer = instance.terminal.buffer.active;
  // 꺾인 화면 줄은 원래 한 줄로 (원인 요약·채팅 첨부가 줄 중간에서 끊기지 않게)
  const output = joinWrapped(
    Array.from({ length: Math.min(EXIT_TAIL_LINES, buffer.length) }, (_, index) => {
      const line = buffer.getLine(buffer.length - Math.min(EXIT_TAIL_LINES, buffer.length) + index);
      return { text: line?.translateToString(true) ?? "", wrapped: line?.isWrapped ?? false };
    }),
  );
  // 한글은 터미널에서 두 칸씩이라 짧게, 시각은 "16:08:04" (ko-KR 시각 표기는 "16시 8분 4초"라 길어짐)
  const time = new Date().toTimeString().slice(0, 8);
  instance.terminal.write(`\r\n\x1b[2m[셸 종료 · exit ${code} · ${time}]\x1b[0m\r\n`);
  useTerminalStore.of(scope).getState().exited(terminalId, code, output);
};

/**
 * 터미널 화면 하나: 입력 → pty.write, 출력 이벤트 → 화면, 크기 변화 → pty.resize
 */
export const XtermView: React.FC<XtermViewProps> = ({
  client,
  terminalId,
  active,
  attachable = true,
  startingLabel = "셸 시작 중…",
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const instanceRef = useRef<XtermInstance | null>(null);
  const outerRef = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  // 셸이 첫 출력을 냈는지 (로그인 셸 초기화가 길면 그동안 빈 검은 화면이라 멈춘 것처럼 보였음, 목업 09-02)
  const [started, setStarted] = useState(false);
  const appearance = useAppearanceStore((state) => `${state.settings.theme}|${state.systemDark}|${state.contrastMore}`);
  // 이 작업 공간 범위의 스토어 (뒤에 있는 작업 공간의 종료 이벤트가 제 범위에 남게)
  const scope = useScope();
  const terminalApi = useTerminalStore.useApi();
  const selectionBridgeApi = useSelectionBridge.useApi();

  useEffect(() => {
    const container = containerRef.current;
    const instance = container ? createXterm(container) : null;
    instanceRef.current = instance;
    // 출력 선택을 마치면 "채팅에 첨부" (끄는 중에는 숨김, 스크롤하면 사라짐)
    const selecting = { dragging: false };
    const place = (): void =>
      setAnchor(
        instance && !selecting.dragging
          ? anchorOf(instance.terminal, container?.querySelector(".xterm-screen") ?? null, outerRef.current)
          : null,
      );
    const pressed = (): void => {
      selecting.dragging = true;
      setAnchor(null);
    };
    const released = (): void => {
      selecting.dragging && requestAnimationFrame(place);
      selecting.dragging = false;
    };
    container?.addEventListener("mousedown", pressed);
    window.addEventListener("mouseup", released);
    const selectionChange = instance?.terminal.onSelectionChange(place);
    // 보이는 줄이 실제로 바뀔 때만 숨김 (포커스·다시 그리기에도 onScroll이 와서 방금 뜬 버튼이 사라지던 문제)
    const view = { top: instance?.terminal.buffer.active.viewportY ?? 0 };
    const scroll = instance?.terminal.onScroll(() => {
      const top = instance.terminal.buffer.active.viewportY;
      top !== view.top && setAnchor(null);
      view.top = top;
    });
    // ⌘L이 읽을 수 있게 포커스 동안 선택 읽기 등록 (에디터 선택과 같은 길)
    const read = (): string | null => (instance?.terminal.hasSelection() ? instance.terminal.getSelection() : null);
    // 포커스가 이 터미널에 있는지도 함께 (탭 배경, 목업 09-10)
    const register = (): void => {
      selectionBridgeApi.setState({ terminalReader: read });
      terminalApi.getState().setFocused(terminalId);
    };
    const unregister = (): void => {
      selectionBridgeApi.getState().terminalReader === read && selectionBridgeApi.setState({ terminalReader: null });
      terminalApi.getState().focused === terminalId && terminalApi.getState().setFocused(null);
    };
    instance?.terminal.textarea?.addEventListener("focus", register);
    instance?.terminal.textarea?.addEventListener("blur", unregister);
    const input = instance?.terminal.onData((data) => void client.request("pty.write", { terminalId, data }));
    // 화면에 반영한 출력을 모아 Host에 알림 (Host가 밀린 양을 보고 셸을 멈추고 다시 흐르게 함)
    const shown = { chars: 0 };
    const ack = (chars: number): void => {
      shown.chars += chars;
      const due = shown.chars >= PTY_ACK_CHARS;
      due && void client.request("pty.ack", { terminalId, chars: shown.chars });
      shown.chars = due ? 0 : shown.chars;
    };
    const unsubscribe = client.onEvent((event) => {
      const data = event.type === "pty.data" && event.terminalId === terminalId ? event.data : null;
      data !== null && instance?.terminal.write(data, () => ack(data.length));
      // 출력 없이 끝나도 "시작 중"을 거둠 (종료 줄이 대신 남음)
      (data !== null || (event.type === "pty.exit" && event.terminalId === terminalId)) && setStarted(true);
      event.type === "pty.exit" &&
        event.terminalId === terminalId &&
        instance &&
        recordExit(instance, terminalId, event.code, scope);
    });
    // 패널 크기가 바뀌면 행·열을 맞추고 셸에 알림 (접힌 상태 0px는 무시)
    // 화면 맞춤은 바로, 셸 알림은 끌기가 멈춘 뒤 행·열이 달라졌을 때만
    const resize = createResizeNotifier((cols, rows) => void client.request("pty.resize", { terminalId, cols, rows }));
    const observer = new ResizeObserver(() => {
      const visible = (container?.clientWidth ?? 0) > 0 && (container?.clientHeight ?? 0) > 0;
      visible && instance?.fit.fit();
      visible && instance && resize.notify(instance.terminal.cols, instance.terminal.rows);
    });
    container && observer.observe(container);
    // 출력의 파일 경로:줄·주소를 ⌘클릭으로 (목업 09), 올라가면 안내를 툴팁으로
    const links = instance?.terminal.registerLinkProvider(
      createLinkProvider(
        instance.terminal,
        (text) => {
          container && (text ? container.setAttribute("title", text) : container.removeAttribute("title"));
        },
        scope,
      ),
    );
    return () => {
      links?.dispose();
      container?.removeEventListener("mousedown", pressed);
      window.removeEventListener("mouseup", released);
      selectionChange?.dispose();
      scroll?.dispose();
      instance?.terminal.textarea?.removeEventListener("focus", register);
      instance?.terminal.textarea?.removeEventListener("blur", unregister);
      unregister();
      observer.disconnect();
      resize.dispose();
      unsubscribe();
      input?.dispose();
      instance?.dispose();
      instanceRef.current = null;
    };
  }, [client, terminalId, scope, terminalApi, selectionBridgeApi]);

  // 출력 지우기 (탭 우클릭 메뉴): 스크롤백까지 비우고 프롬프트 줄만 남김
  const clearToken = useTerminalStore((state) => state.clearTokens[terminalId] ?? 0);
  useEffect(() => {
    clearToken > 0 && instanceRef.current?.terminal.clear();
  }, [clearToken]);

  // 활성 탭이 되면 포커스
  useEffect(() => {
    active && instanceRef.current?.terminal.focus();
  }, [active]);

  // WebGL은 들어간 작업 공간의 활성 탭만 (숨기면 컨텍스트를 놓아 16개 한도에 걸리지 않게)
  const scopeVisible = useScopeVisible();
  useEffect(() => {
    instanceRef.current?.setGpu(active && scopeVisible);
  }, [active, scopeVisible, client, terminalId]);

  useEffect(() => {
    instanceRef.current && refreshXtermTheme(instanceRef.current.terminal);
  }, [appearance]);

  return (
    <div ref={outerRef} className={active ? "relative flex min-h-0 flex-1 flex-col" : "hidden"}>
      <div ref={containerRef} data-terminal-id={terminalId} className="min-h-0 flex-1 px-inset-panel py-1" />
      {/* 0.4초 안에 첫 출력이 오면 아무것도 안 보임 — 입력은 막지 않음(포커스는 터미널 그대로) */}
      {!started && (
        <DelayedLoading delayMs={SHELL_WAIT_MS}>
          <div
            data-component="ShellStarting"
            role="status"
            className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-callout text-fg-secondary"
          >
            <Spinner />
            {startingLabel}
          </div>
        </DelayedLoading>
      )}
      {anchor && attachable && (
        // 에디터 선택과 같은 떠 있는 버튼 (L3 28px), 누르는 동안 터미널 포커스·선택을 뺏지 않음
        <button
          type="button"
          data-component="SelectionActions"
          style={{ left: anchor.left, top: anchor.top }}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            instanceRef.current && attachSelection(instanceRef.current.terminal);
            setAnchor(null);
          }}
          className="absolute z-10 flex h-control-md items-center gap-2 rounded-md px-4 text-callout text-fg glass-l3-sm hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent"
        >
          <Icon concept="attach" size={12} />
          채팅에 첨부
          <Kbd shortcut="chat.focusComposer" />
        </button>
      )}
    </div>
  );
};
