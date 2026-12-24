import { type WorkspaceScope, activeScope, createScoped } from "./scope.mts";
import { type GitMark, addGitMark } from "#shared/domain/git-marks.mts";
import type { BranchSnapshot, PrSnapshot } from "../features/chat/git-mark-detect.mts";
import { hasAdeBridge } from "../lib/runtime.mts";

// 대화 타임라인 Git 표식 (설계 4.9): 지금 대화의 표식 + 누가 했는지 판정용 앱 동작 기록
type GitMarksState = {
  readonly sessionId: string | null;
  readonly marks: readonly GitMark[];
  // 앱 Git 패널로 만든 커밋 (짧은 해시, 최근 것만)
  readonly appCommits: readonly string[];
  // 앱 Git 패널로 푸시한 시각
  readonly appPushAt: number | null;
  // 마지막으로 본 브랜치·PR (푸시·PR 변화 감지 기준)
  readonly branchSeen: BranchSnapshot | null;
  readonly prSeen: PrSnapshot | null;
};

// 앱 커밋 기록 상한
const MAX_APP_COMMITS = 20;

export const useGitMarksStore = createScoped<GitMarksState>(() => ({
  sessionId: null,
  marks: [],
  appCommits: [],
  appPushAt: null,
  branchSeen: null,
  prSeen: null,
}));

/**
 * 브랜치 관찰: 이번 값을 기억하고 지난 값을 돌려줌
 */
export const observeBranch = (
  branch: BranchSnapshot | null,
  scope: WorkspaceScope = activeScope(),
): BranchSnapshot | null => {
  const store = useGitMarksStore.of(scope);
  const previous = store.getState().branchSeen;
  store.setState({ branchSeen: branch });
  return previous;
};

// PR 관찰 (알 수 없는 값이면 지난 기준 유지)
export const observePr = (pr: PrSnapshot | null, scope: WorkspaceScope = activeScope()): PrSnapshot | null => {
  const store = useGitMarksStore.of(scope);
  const previous = store.getState().prSeen;
  pr && store.setState({ prSeen: pr });
  return previous;
};

// 대화를 바꾸면 저장된 표식으로
export const loadGitMarks = (
  sessionId: string | null,
  marks: readonly GitMark[],
  scope: WorkspaceScope = activeScope(),
): void => useGitMarksStore.of(scope).setState({ sessionId, marks });

// 앱 Git 패널 커밋 (HEAD 변화 감지 때 "나"로 판정)
export const noteAppCommit = (shortHash: string): void =>
  useGitMarksStore.setState((state) => ({ appCommits: [...state.appCommits, shortHash].slice(-MAX_APP_COMMITS) }));

export const noteAppPush = (at: number): void => useGitMarksStore.setState({ appPushAt: at });

/**
 * 표식 남기기: 화면에 바로, sessions.json에 저장 (대화가 아직 없으면 남기지 않음)
 * @param target - 표식을 받을 대화 (기본은 보이는 대화). 숨긴 탭의 대화면 저장만 하고, 그 탭을 열 때 불러옴
 */
export const recordGitMark = (
  mark: GitMark,
  scope: WorkspaceScope = activeScope(),
  target: string | null = useGitMarksStore.of(scope).getState().sessionId,
): void => {
  const store = useGitMarksStore.of(scope);
  const { sessionId, marks } = store.getState();
  const shown = target !== null && target === sessionId;
  const next = shown ? addGitMark(marks, mark) : marks;
  next !== marks && store.setState({ marks: next });
  const save = shown ? next !== marks : target !== null;
  save && hasAdeBridge() && target && void window.ade.invoke("sessions.addGitMark", { sessionId: target, mark });
};
