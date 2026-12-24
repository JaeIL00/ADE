import { useCallback, useEffect, useRef, useState } from "react";
import { TerminalError } from "./TerminalError.tsx";
import { LoginFallbackBanner } from "./LoginFallbackBanner.tsx";
import { failureMessage } from "../../lib/error-text.mts";
import { createPortal } from "react-dom";
import { Button } from "../../components/ui/Button.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { cn } from "../../lib/cn.mts";
import { exitCauseOf } from "./exit-cause.mts";
import { useLayoutStore } from "../../stores/layout.mts";
import { type TerminalRun, type TerminalTab, runningProcessOf, useTerminalStore } from "../../stores/terminal.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { terminalTabCommandOf, terminalTabMenuItems } from "./tab-menu.mts";
import { AlertDialog } from "../../components/ui/AlertDialog.tsx";
import { useCloseRequest } from "../../stores/close-request.mts";
import { Icon } from "../../theme/icons.tsx";
import { terminalAttachment } from "#shared/domain/attachment.mts";
import { requestComposerFocus } from "../../stores/composer-focus.mts";
import { addAttachmentToChat } from "../../stores/selection-bridge.mts";
import { useBottomBarSlot } from "../bottom-panel/bottom-bar-slot.mts";
import { type PtyClient, XtermView } from "./XtermView.tsx";

type TerminalPanelProps = {
  readonly client: PtyClient;
  // 프로젝트 루트 절대 경로 (TM-01 작업 디렉터리)
  readonly cwd: string;
  readonly onError: (message: string) => void;
};

// 탭 이름: 다시 실행한 명령 > 전경 프로세스 (목업 09-03 자동 이름) > "셸 N"
const tabNameOf = (tab: TerminalTab, index: number): string =>
  tab.customName ?? tab.label ?? runningProcessOf(tab) ?? tab.folder ?? `${tab.shell} ${index + 1}`;

// 탭 이름 바꾸기 입력 (두 번 클릭·메뉴 "이름 변경…"): ⏎ 확정, Esc 취소, 비우면 자동 이름 (탐색기 이름 변경과 같은 문법)
const TabNameInput: React.FC<{
  readonly initial: string;
  readonly onCommit: (name: string) => void;
  readonly onCancel: () => void;
}> = ({ initial, onCommit, onCancel }) => {
  const [value, setValue] = useState(initial);
  const done = useRef(false);
  // 열리면 전체 선택 (바로 새 이름을 칠 수 있게)
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);
  const finish = (commit: boolean): void => {
    done.current || (commit ? onCommit(value) : onCancel());
    done.current = true;
  };
  return (
    <input
      aria-label="터미널 이름"
      value={value}
      spellCheck={false}
      ref={inputRef}
      onChange={(event) => setValue(event.target.value)}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        // 한글 조합을 끝내는 Enter는 제외
        event.key === "Enter" && !event.nativeEvent.isComposing && finish(true);
        event.key === "Escape" && finish(false);
      }}
      onBlur={() => finish(true)}
      className="h-5 w-(--terminal-name-w) rounded-xs bg-surface-sunken px-1 text-callout text-fg outline-1 outline-accent"
    />
  );
};

// 셸 출력이 이만큼 멈추면 첫 프롬프트를 다 그렸다고 봄 (ms)
const PROMPT_QUIET_MS = 200;

// 종료된 터미널 안내 (목업 09-08): 정상 종료(0)는 담담히, 비정상 종료는 danger + 마지막 출력을 채팅에 첨부 · 다시 시작
const TerminalExitBar: React.FC<{
  readonly code: number;
  readonly output: string | undefined;
  // 터미널 프로세스가 죽어 셸이 끝남 (셸의 exit 코드가 없음, MQ)
  readonly lost?: boolean;
  readonly onRestart: () => void;
}> = ({ code, output, lost = false, onRestart }) => {
  const failed = code !== 0;
  // 알려진 원인만 덧붙임 (포트 충돌·명령 없음 등) — 무엇을 고칠지 출력을 다시 읽지 않아도
  const cause = lost ? "다시 시작하면 새 셸을 엽니다." : failed ? exitCauseOf(output) : null;
  return (
    <div
      data-component="TerminalExitBar"
      data-failed={failed || undefined}
      role="status"
      className={cn(
        "flex min-h-bar-md shrink-0 items-center gap-2 border-t px-inset-panel text-callout",
        failed ? "border-danger-subtle bg-danger-subtle text-fg" : "border-separator text-fg-secondary",
      )}
    >
      {failed && <Icon concept="blocked" size={12} className="shrink-0 text-danger" />}
      {/* 좁은 하단 패널에서 두 줄로 꺾이지 않게 짧게, 전체 문장은 툴팁 */}
      <span
        className="flex min-w-0 flex-1 flex-col py-1"
        title={
          lost
            ? `터미널 프로세스가 종료되어 이 셸도 끝났습니다. ${cause} 돌던 명령은 다시 실행해야 합니다.`
            : failed
              ? `셸이 비정상 종료되었습니다 (exit ${code})${cause ? `. ${cause}` : ""}`
              : undefined
        }
      >
        {/* 셸이 스스로 끝난 것이 아님 — exit 코드 대신 무엇이 끝났는지 */}
        <span className="truncate">
          {lost ? "터미널 프로세스가 종료됨" : failed ? `비정상 종료 · exit ${code}` : "셸이 종료되었습니다"}
        </span>
        {/* 원인은 둘째 줄 — 좁은 하단 패널에서 첫 줄 끝에 붙이면 가장 쓸모 있는 말이 잘림 */}
        {cause && (
          <span data-component="TerminalExitCause" className="truncate text-caption text-fg-secondary">
            {cause}
          </span>
        )}
      </span>
      {failed && output?.trim() && (
        <Button
          variant="plain"
          size="sm"
          onClick={() => {
            addAttachmentToChat(terminalAttachment(output, crypto.randomUUID()));
            requestComposerFocus();
          }}
        >
          <Icon concept="attach" size={12} />
          채팅에 첨부
        </Button>
      )}
      <Button variant={failed ? "secondary" : "plain"} size="sm" onClick={onRestart}>
        <Icon concept="restart" size={12} />
        다시 시작
      </Button>
    </div>
  );
};

/**
 * 통합 터미널 (TM-01~04): 탭 여러 개, 하단 패널을 처음 열면 터미널 하나를 자동으로 만듦
 */
export const TerminalPanel: React.FC<TerminalPanelProps> = ({ client, cwd, onError }) => {
  const tabs = useTerminalStore((state) => state.tabs);
  const active = useTerminalStore((state) => state.active);
  const focused = useTerminalStore((state) => state.focused);
  const bottomOpen = useLayoutStore((state) => !state.collapsed.bottom);

  // 셸이 프롬프트를 그린 뒤 실행할 명령 (터미널 id → 명령)
  const runs = useRef(new Map<string, string>());
  // 터미널이 하나도 없을 때의 시작 실패 (빈 자리에 안내 — 토스트만이면 패널이 빈 채로 남았음)
  const failure = useTerminalStore((state) => state.failure);
  const create = useCallback(
    async (run?: TerminalRun): Promise<void> => {
      const result = await client.request("pty.create", { cwd: run?.cwd ?? cwd, cols: 80, rows: 24 });
      result.ok && run?.command && runs.current.set(result.value.terminalId, run.command);
      const store = useTerminalStore.getState();
      result.ok && store.setFailure(null);
      result.ok &&
        useTerminalStore.getState().add(
          // 명령 없이 폴더만 연 셸은 폴더 이름 (label은 "Claude가 실행한 명령" 표시라 쓰지 않음)
          run && !run.command
            ? { ...result.value, folder: run.label }
            : run
              ? { ...result.value, label: run.label, ...(run.sourceId ? { sourceId: run.sourceId } : {}) }
              : result.value,
        );
      const empty = useTerminalStore.getState().tabs.length === 0;
      !result.ok && empty && store.setFailure(result.error);
      !result.ok && !empty && onError(failureMessage("터미널을 열지 못했습니다.", result.error));
    },
    [client, cwd, onError],
  );

  const kill = useCallback(
    (terminalId: string): void => {
      void client.request("pty.kill", { terminalId });
      useTerminalStore.getState().remove(terminalId);
    },
    [client],
  );
  // 셸이 아닌 프로세스가 돌고 있으면 닫기 전에 확인 (dev 서버를 실수로 끄지 않게, 목업 09-03 R2)
  const [pendingClose, setPendingClose] = useState<{ readonly terminalId: string; readonly process: string } | null>(
    null,
  );
  const close = useCallback(
    (terminalId: string): void => {
      const tab = useTerminalStore.getState().tabs.find((item) => item.terminalId === terminalId);
      const running = tab ? runningProcessOf(tab) : null;
      running ? setPendingClose({ terminalId, process: running }) : kill(terminalId);
    },
    [kill],
  );

  // ⌘W: 포커스가 터미널에 있을 때 활성 터미널 닫기 (터미널 앱 관례)
  useEffect(
    () =>
      useCloseRequest.subscribe((state, previous) => {
        const id = useTerminalStore.getState().active;
        state.token !== previous.token && state.target === "terminal" && id !== null && close(id);
      }),
    [close],
  );

  // 하단 패널을 처음 열 때 터미널 하나 (StrictMode 이중 실행에서 두 개 만들지 않도록 진행 중 표시)
  // 다시 실행할 명령이 와 있으면 그 탭이 첫 탭 (빈 셸을 하나 더 만들지 않음)
  const creating = useRef(false);
  const pendingRun = useTerminalStore((state) => state.pendingRun);
  useEffect(() => {
    const needed =
      bottomOpen && pendingRun === null && useTerminalStore.getState().tabs.length === 0 && !creating.current;
    needed && (creating.current = true);
    needed && void create().finally(() => (creating.current = false));
  }, [bottomOpen, pendingRun, create]);

  // 대화에서 다시 실행: 새 탭 "claude: 명령"을 만들고 프롬프트가 뜨면 실행 (TM-05)
  // 만드는 동안은 진행 중 표시 (요청을 꺼내 비운 순간 위 효과가 빈 셸을 또 만들지 않게)
  useEffect(() => {
    const run = bottomOpen && pendingRun !== null ? useTerminalStore.getState().takeRun() : null;
    run && (creating.current = true);
    run && void create(run).finally(() => (creating.current = false));
  }, [bottomOpen, pendingRun, create]);

  // 셸이 첫 프롬프트를 다 그린 터미널 (출력이 잠시 멈추면): 그 전에 입력하면 프롬프트 앞에 글자가 먼저 찍힘
  const [settled, setSettled] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const unsubscribe = client.onEvent((event) => {
      event.type === "pty.process" && useTerminalStore.getState().foreground(event.terminalId, event.process);
      event.type === "pty.loginFallback" &&
        useTerminalStore.getState().fellBack(event.terminalId, {
          reason: event.reason,
          code: event.code,
          path: event.path,
          timeoutMs: event.timeoutMs,
        });
      const id = event.type === "pty.data" ? event.terminalId : null;
      id && clearTimeout(timers.get(id));
      id &&
        timers.set(
          id,
          setTimeout(
            () => setSettled((current) => (current.has(id) ? current : new Set([...current, id]))),
            PROMPT_QUIET_MS,
          ),
        );
    });
    return () => {
      unsubscribe();
      timers.forEach((timer) => clearTimeout(timer));
    };
  }, [client]);

  // 입력해 둘 명령이 있으면 활성 터미널에 (⏎ 없이 — 실행은 사용자가)
  const pendingInput = useTerminalStore((state) => state.pendingInput);
  const activeSettled = active !== null && settled.has(active);
  useEffect(() => {
    const text = active && activeSettled && pendingInput !== null ? useTerminalStore.getState().takeInput() : null;
    active && text && void client.request("pty.write", { terminalId: active, data: text });
  }, [active, activeSettled, pendingInput, client]);

  // 첫 프롬프트를 다 그린 터미널에 기다리던 명령을 ⏎까지 입력 (사용자가 버튼으로 실행을 골랐음)
  useEffect(() => {
    [...runs.current].forEach(([id, command]) => {
      settled.has(id) && runs.current.delete(id);
      settled.has(id) && void client.request("pty.write", { terminalId: id, data: `${command}\r` });
    });
  }, [settled, client]);

  // 이름 바꾸는 중인 탭
  const [renaming, setRenaming] = useState<string | null>(null);
  // 탭 우클릭 (목업 09-03 네이티브 메뉴): 고른 동작 실행
  const openTabMenu = async (tab: TerminalTab): Promise<void> => {
    const running = runningProcessOf(tab) !== null;
    const result = hasAdeBridge()
      ? await window.ade.invoke("contextMenu.popup", { items: [...terminalTabMenuItems(running)] })
      : null;
    const command = terminalTabCommandOf(result?.ok ? result.value.id : null);
    const store = useTerminalStore.getState();
    command === "rename" && setRenaming(tab.terminalId);
    command === "duplicate" && void create();
    command === "clear" && store.requestClear(tab.terminalId);
    // ⌃C와 같음 (SIGINT): 셸은 남기고 앞의 프로세스만
    command === "interrupt" && void client.request("pty.write", { terminalId: tab.terminalId, data: "\u0003" });
    command === "close" && close(tab.terminalId);
  };

  const activeTab = tabs.find((tab) => tab.terminalId === active);
  // 하단 패널 안이면 세션 탭을 패널 탭 바 오른쪽으로 (탭 바 두 줄 → 한 줄, 터미널 높이 32px 확보)
  const slot = useBottomBarSlot();
  const strip = (
    <div
      role="tablist"
      aria-label="터미널"
      className={cn("flex h-bar-md shrink-0 items-center gap-1 overflow-x-auto", slot ? "min-w-0" : "px-4")}
    >
      {tabs.map((tab, index) => (
        <div
          key={tab.terminalId}
          role="tab"
          aria-selected={tab.terminalId === active}
          onClick={() => useTerminalStore.getState().activate(tab.terminalId)}
          onDoubleClick={() => setRenaming(tab.terminalId)}
          onContextMenu={(event) => {
            event.preventDefault();
            useTerminalStore.getState().activate(tab.terminalId);
            void openTabMenu(tab);
          }}
          data-focused={(tab.terminalId === active && focused === tab.terminalId) || undefined}
          className={cn(
            "group flex h-control-sm cursor-default items-center gap-2 rounded-md px-2 text-callout select-none",
            // 지금 탭: 키 입력이 터미널로 가면 --accent-subtle, 다른 곳(입력창 등)에 있으면 --bg-selected-inactive (목업 09-10)
            tab.terminalId === active
              ? focused === tab.terminalId
                ? "bg-accent-subtle text-fg"
                : "bg-selected-inactive text-fg"
              : "text-fg-secondary hover:bg-hover",
          )}
        >
          {/* 대화에서 다시 실행한 탭은 AI 표시 (어디서 온 셸인지, Claude 마크 SVG는 아직 없음) */}
          <Icon concept={tab.label ? "aiGenerate" : "terminalCommand"} size={12} />
          {renaming === tab.terminalId ? (
            <TabNameInput
              initial={tabNameOf(tab, index)}
              onCommit={(name) => {
                useTerminalStore.getState().rename(tab.terminalId, name);
                setRenaming(null);
              }}
              onCancel={() => setRenaming(null)}
            />
          ) : (
            <span className="max-w-(--tab-max) truncate">{tabNameOf(tab, index)}</span>
          )}
          {/* 실행 중 점 (목업 09-03): 셸이 아닌 프로세스가 앞에서 돌 때 — dev 서버가 어느 탭인지 */}
          {/* 비정상 종료 점 (목업 09-08): 다른 탭을 보고 있어도 알아챔 */}
          {tab.exitCode !== null && tab.exitCode !== 0 && (
            <span data-component="TerminalExited" className="size-3 shrink-0 rounded-full bg-danger">
              <span className="sr-only">{tab.lost ? "터미널 프로세스 종료" : "비정상 종료"}</span>
            </span>
          )}
          {runningProcessOf(tab) && (
            <span data-component="TerminalRunning" className="size-3 shrink-0 rounded-full bg-success">
              <span className="sr-only">실행 중</span>
            </span>
          )}
          <button
            type="button"
            aria-label={`${tabNameOf(tab, index)} 닫기`}
            onClick={(event) => {
              event.stopPropagation();
              close(tab.terminalId);
            }}
            // 작은 탭이라 hover에 기대지 않고 늘 보임 (목업 09-03)
            className="hit-area relative flex size-6 items-center justify-center rounded-xs text-fg-tertiary hover:bg-pressed hover:text-fg"
          >
            <Icon concept="close" size={12} />
          </button>
        </div>
      ))}
      <IconButton icon="stage" label="새 터미널" onClick={() => void create()} />
    </div>
  );
  return (
    <div data-component="TerminalPanel" className="flex min-h-0 flex-1 flex-col">
      {/* 바와 내용 사이 선 없음 (DS 6.2), 선택 표시는 하단 패널 탭과 같은 채움 */}
      {slot ? createPortal(strip, slot) : strip}
      {/* 로그인 환경 경고 (목업 09-09 ②): 셸이 살아 있는 동안만 — 끝나면 종료 안내가 대신 */}
      {activeTab?.loginFallback && activeTab.exitCode === null && (
        <LoginFallbackBanner
          shell={activeTab.shell}
          fallback={activeTab.loginFallback}
          onRestart={() => {
            // 폴백 셸은 살아 있으므로 끄고 새 로그인 셸로 (다시 초기화를 확인)
            kill(activeTab.terminalId);
            void create();
          }}
        />
      )}
      {tabs.length === 0 && failure && <TerminalError error={failure} cwd={cwd} onRetry={() => void create()} />}
      {tabs.map((tab) => (
        <XtermView
          key={tab.terminalId}
          client={client}
          terminalId={tab.terminalId}
          active={tab.terminalId === active}
        />
      ))}
      {/* R2: 실행 중인 프로세스까지 끝남, 기본 포커스 취소 */}
      <AlertDialog
        open={pendingClose !== null}
        onOpenChange={(open) => open || setPendingClose(null)}
        title="터미널을 닫을까요?"
        description={`‘${pendingClose?.process ?? ""}’ 프로세스가 실행 중입니다. 닫으면 함께 종료됩니다.`}
        confirmLabel="종료"
        destructive
        onConfirm={() => pendingClose && kill(pendingClose.terminalId)}
      />
      {activeTab?.exitCode !== null && activeTab !== undefined && (
        <TerminalExitBar
          code={activeTab.exitCode}
          output={activeTab.exitOutput}
          lost={activeTab.lost === true}
          onRestart={() => {
            useTerminalStore.getState().remove(activeTab.terminalId);
            void create();
          }}
        />
      )}
    </div>
  );
};
