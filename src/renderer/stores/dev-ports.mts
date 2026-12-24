import { type WorkspaceScope, activeScope, createScoped } from "./scope.mts";
import { addPorts, devtoolsPortsIn, electronHintIn, portsIn } from "#shared/domain/dev-ports.mts";

// 이 작업 공간 터미널에서 본 포트 (설계 7장·E3·E10): 웹 dev 서버, Electron 디버깅 포트, electron-vite 흔적
type DevPortsState = {
  readonly ports: readonly number[];
  readonly debugPorts: readonly number[];
  readonly electronSeen: boolean;
};

export const useDevPorts = createScoped<DevPortsState>(() => ({ ports: [], debugPorts: [], electronSeen: false }));

// 새로 본 포트를 더한 목록 (바뀐 게 없으면 그대로)
const merged = (current: readonly number[], found: readonly number[]): readonly number[] => {
  const next = addPorts(current, found);
  return next.join() === current.join() ? current : next;
};

// 작업 공간마다 직전 출력 끝: 한 줄이 두 덩어리로 나뉘어 와도 찾게
const tails = new WeakMap<WorkspaceScope, string>();
const TAIL_CHARS = 200;

// 터미널 출력 한 덩어리를 살핌 (무언가 새로 보일 때만 갱신)
export const notePtyOutput = (chunk: string, scope: WorkspaceScope = activeScope()): void => {
  const data = (tails.get(scope) ?? "") + chunk;
  tails.set(scope, data.slice(-TAIL_CHARS));
  const store = useDevPorts.of(scope);
  const state = store.getState();
  const hasPort = data.includes(":");
  const ports = merged(state.ports, hasPort ? portsIn(data) : []);
  const debugPorts = merged(state.debugPorts, hasPort ? devtoolsPortsIn(data) : []);
  const electronSeen = state.electronSeen || electronHintIn(data);
  (ports !== state.ports || debugPorts !== state.debugPorts || electronSeen !== state.electronSeen) &&
    store.setState({ ports, debugPorts, electronSeen });
};
