import { create } from "zustand";
import type { PtyEvent } from "#shared/ipc/pty.contract.mts";
import type { IpcError } from "#shared/ipc/rpc.mts";

// 로그인 초기화 실패·시간 초과로 최소 PATH 셸로 다시 띄운 이유 (목업 09-09 ②)
export type LoginFallback = Omit<Extract<PtyEvent, { type: "pty.loginFallback" }>, "type" | "terminalId">;

export type TerminalTab = {
  readonly terminalId: string;
  readonly shell: string;
  // 종료 코드 (실행 중이면 null)
  readonly exitCode: number | null;
  // 종료 때 화면의 마지막 출력 (목업 09-08 "채팅에 첨부" — 왜 끝났는지 Claude에게)
  readonly exitOutput?: string;
  // 탭 이름 (없으면 "셸 N") — 대화에서 다시 실행한 명령은 "claude: 명령"
  readonly label?: string;
  // 전경 프로세스 이름 (Host가 바뀔 때 알림)
  readonly process?: string;
  // 사용자가 붙인 이름 (있으면 다른 이름보다 우선, 지우면 자동 이름으로)
  readonly customName?: string | null;
  // 대화의 어느 Bash 카드에서 다시 실행했는지 (카드에 "…탭에서 실행 중" 링크, 목업 09-06)
  readonly sourceId?: string;
  // 터미널 프로세스(pty Host)가 죽어 셸이 함께 끝남 — 셸이 스스로 끝난 것과 구분 (MQ)
  readonly lost?: true;
  // 탐색기 "터미널에서 열기"로 연 폴더 이름 (MZ) — 셸 이름 대신 보여 여러 셸 중 어느 폴더인지 (Claude 실행 표시는 아님)
  readonly folder?: string;
  // 로그인 셸 대신 rc 없는 최소 PATH 셸로 돌고 있음 (탭 바 아래 경고 배너)
  readonly loginFallback?: LoginFallback;
};

// pty Host가 죽었을 때 셸 종료 코드 자리 (셸이 돌려준 코드가 없음 — 비정상 종료로 표시)
export const LOST_EXIT_CODE = -1;

// 셸이 아닌 프로세스가 앞에서 돌고 있으면 그 이름 (로그인 셸은 "-zsh"로 보일 수 있음)
export const runningProcessOf = (tab: TerminalTab): string | null =>
  tab.exitCode === null && tab.process && tab.process !== tab.shell && tab.process !== `-${tab.shell}`
    ? tab.process
    : null;

// 새 탭을 열어 바로 실행할 명령 (TM-05 대화의 Bash 카드 → "터미널에서 다시 실행")
// 새 탭 요청: command가 빈 문자열이면 셸만 염, cwd가 있으면 그 폴더에서 (탐색기 "터미널에서 열기")
export type TerminalRun = {
  readonly label: string;
  readonly command: string;
  readonly sourceId?: string;
  readonly cwd?: string;
};

// 탭 이름에 보일 명령 최대 글자 수 (목업 09)
const RUN_LABEL_CHARS = 24;

// "claude: 명령" (길면 말줄임)
export const runLabelOf = (command: string): string => {
  const line = command.split("\n")[0]?.trim() ?? "";
  return `claude: ${line.length > RUN_LABEL_CHARS ? `${line.slice(0, RUN_LABEL_CHARS - 1)}…` : line}`;
};

type TerminalState = {
  readonly tabs: readonly TerminalTab[];
  readonly active: string | null;
  // 다음에 활성 터미널에 입력해 둘 글자 (실행은 사용자가 ⏎로) — 사전 점검의 "터미널 열기"
  readonly pendingInput: string | null;
  // 터미널이 하나도 없을 때의 시작 실패 (빈 자리에 안내, 목업 09 TerminalError)
  readonly failure: IpcError | null;
  readonly setFailure: (failure: IpcError | null) => void;
  // 키보드 포커스가 있는 터미널 (목업 09-10: 지금 탭 배경 — 포커스 --accent-subtle / 비포커스 --bg-selected-inactive)
  readonly focused: string | null;
  readonly setFocused: (terminalId: string | null) => void;
  readonly queueInput: (text: string) => void;
  readonly takeInput: () => string | null;
  readonly pendingRun: TerminalRun | null;
  readonly requestRun: (run: TerminalRun) => void;
  readonly takeRun: () => TerminalRun | null;
  readonly add: (tab: Omit<TerminalTab, "exitCode">) => void;
  readonly exited: (terminalId: string, code: number, output?: string) => void;
  // 터미널 프로세스가 죽음: 아직 돌던 탭을 모두 끝남으로 (다시 연결된 Host엔 그 셸이 없음)
  readonly hostLost: () => void;
  readonly foreground: (terminalId: string, process: string) => void;
  readonly fellBack: (terminalId: string, fallback: LoginFallback) => void;
  // 빈 이름이면 자동 이름으로 되돌림
  readonly rename: (terminalId: string, name: string) => void;
  // 출력 지우기 요청 (터미널별 번호가 바뀌면 화면이 지움)
  readonly clearTokens: Readonly<Record<string, number>>;
  readonly requestClear: (terminalId: string) => void;
  readonly remove: (terminalId: string) => void;
  readonly activate: (terminalId: string) => void;
  readonly reset: () => void;
};

// 터미널 탭 (TM-03)
export const useTerminalStore = create<TerminalState>()((set, get) => ({
  tabs: [],
  active: null,
  pendingInput: null,
  failure: null,
  setFailure: (failure) => set({ failure }),
  focused: null,
  setFocused: (focused) => set({ focused }),
  queueInput: (text) => set({ pendingInput: text }),
  takeInput: () => {
    const text = get().pendingInput;
    text !== null && set({ pendingInput: null });
    return text;
  },
  pendingRun: null,
  requestRun: (run) => set({ pendingRun: run }),
  takeRun: () => {
    const run = get().pendingRun;
    run !== null && set({ pendingRun: null });
    return run;
  },
  add: (tab) => set((state) => ({ tabs: [...state.tabs, { ...tab, exitCode: null }], active: tab.terminalId })),
  exited: (terminalId, code, output) =>
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.terminalId === terminalId ? { ...tab, exitCode: code, ...(output ? { exitOutput: output } : {}) } : tab,
      ),
    })),
  hostLost: () =>
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.exitCode === null ? { ...tab, exitCode: LOST_EXIT_CODE, lost: true as const } : tab,
      ),
    })),
  foreground: (terminalId, process) =>
    set((state) => ({
      tabs: state.tabs.map((tab) => (tab.terminalId === terminalId ? { ...tab, process } : tab)),
    })),
  fellBack: (terminalId, loginFallback) =>
    set((state) => ({
      tabs: state.tabs.map((tab) => (tab.terminalId === terminalId ? { ...tab, loginFallback } : tab)),
    })),
  rename: (terminalId, name) =>
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.terminalId === terminalId ? { ...tab, customName: name.trim() || null } : tab,
      ),
    })),
  clearTokens: {},
  requestClear: (terminalId) =>
    set((state) => ({ clearTokens: { ...state.clearTokens, [terminalId]: (state.clearTokens[terminalId] ?? 0) + 1 } })),
  remove: (terminalId) =>
    set((state) => {
      const index = state.tabs.findIndex((tab) => tab.terminalId === terminalId);
      const tabs = state.tabs.filter((tab) => tab.terminalId !== terminalId);
      const active =
        state.active === terminalId ? (tabs[Math.min(index, tabs.length - 1)]?.terminalId ?? null) : state.active;
      return { tabs, active };
    }),
  activate: (terminalId) => set({ active: terminalId }),
  reset: () =>
    set({
      tabs: [],
      active: null,
      pendingInput: null,
      pendingRun: null,
      clearTokens: {},
      failure: null,
      focused: null,
    }),
}));
