import { type WorkspaceInfo, initialsOf } from "#shared/domain/workspace.mts";
import {
  IDLE_AGENT_STATUS,
  type WorkspaceState,
  attentionSummaryOf,
  isQuiet,
  needsAttention,
  workspaceStateOf,
} from "#shared/domain/workspace-status.mts";
import type { WorkspaceRuntime, WorkspacesSnapshot } from "#shared/domain/workspace-snapshot.mts";
import { mruOrderOf } from "#shared/domain/workspace-switch.mts";

// 작업 공간 화면 계산 (순수 함수): 레일·전환기·캡슐·상태 바가 같은 규칙으로

export type WorkspaceRow = {
  readonly info: WorkspaceInfo;
  readonly runtime: WorkspaceRuntime | null;
  readonly state: WorkspaceState;
  readonly initials: string;
  // ⌃n 번호 (레일 순서, 10개째부터 없음)
  readonly number: number | null;
  readonly active: boolean;
};

const IDLE_STATE: WorkspaceState = { kind: "idle", at: null };

// 작업 공간 상태 하나 (런타임이 없으면 대기)
export const stateOfRuntime = (runtime: WorkspaceRuntime | null): WorkspaceState =>
  runtime
    ? workspaceStateOf({
        status: runtime.status ?? IDLE_AGENT_STATUS,
        queuedPosition: runtime.queued,
        setup: runtime.setup,
        unseen: runtime.unseen,
      })
    : IDLE_STATE;

// 레일에 보일 작업 공간 (보관·사라진 폴더 제외는 하지 않음 — 사라진 폴더는 ⚠로 보임, 6.7)
export const railRowsOf = (snapshot: WorkspacesSnapshot): readonly WorkspaceRow[] =>
  snapshot.items
    .filter((item) => !item.archived)
    .map((info, index) => {
      const runtime = snapshot.runtime[info.id] ?? null;
      return {
        info,
        runtime,
        state: stateOfRuntime(runtime),
        initials: initialsOf(info.name),
        number: index < 9 ? index + 1 : null,
        active: snapshot.activeId === info.id,
      };
    });

// 작업 공간 기능이 보이는지: 두 번째 작업 공간이 생기면 (4.2 — 하나뿐이면 지금 화면과 같음)
export const isMultiWorkspace = (snapshot: WorkspacesSnapshot): boolean =>
  snapshot.items.filter((item) => !item.archived).length >= 2;

// 전환기 순서: 최근 사용순 (주의는 칩으로만, 순서를 흔들지 않음 — 4.3)
export const switcherRowsOf = (snapshot: WorkspacesSnapshot): readonly WorkspaceRow[] => {
  const rows = railRowsOf(snapshot).filter((row) => !row.info.missing);
  const order = mruOrderOf(
    snapshot.history,
    rows.map((row) => row.info.id),
  );
  return order.flatMap((id) => rows.filter((row) => row.info.id === id));
};

// 지금 작업 공간 정보
export const activeInfoOf = (snapshot: WorkspacesSnapshot): WorkspaceInfo | null =>
  snapshot.items.find((item) => item.id === snapshot.activeId) ?? null;

// 이 화면의 작업 공간 정보 (화면마다 자기 작업 공간)
export const selfInfoOf = (snapshot: WorkspacesSnapshot, selfId: string): WorkspaceInfo | null =>
  snapshot.items.find((item) => item.id === selfId) ?? null;

/**
 * 다른 작업 공간의 주의 수 (캡슐 숫자 ②: 승인+질문, 0이면 숨김)
 */
export const othersAttentionOf = (snapshot: WorkspacesSnapshot, selfId: string): number =>
  railRowsOf(snapshot)
    .filter((row) => row.info.id !== selfId && needsAttention(row.state))
    .reduce(
      (sum, row) => sum + (row.state.kind === "approval" || row.state.kind === "question" ? row.state.count : 0),
      0,
    );

// 상태 바 주의 요약 입력
export const attentionOf = (snapshot: WorkspacesSnapshot) =>
  attentionSummaryOf(railRowsOf(snapshot).map((row) => row.state));

// 정체성 색 CSS 변수
export const colorVarOf = (color: number): string => `var(--ws-${color})`;

// 정체성 색 16% 바탕 (레일 아이콘)
export const tintOf = (color: number): string => `color-mix(in srgb, var(--ws-${color}) 16%, transparent)`;

/**
 * 첫 요청 (설계 v0.4): 이 작업 공간을 무엇을 하려고 시작했는지 — 기록된 값, 없으면 지금 대화의 첫 메시지
 * @returns 아직 요청이 없으면 null
 */
export const firstPromptOf = (row: Pick<WorkspaceRow, "info" | "runtime">): string | null =>
  row.info.firstPrompt ?? row.runtime?.status.firstPrompt ?? null;

// 레일·카드 이름: 브랜치 (저장소 폴더 작업 공간은 지금 브랜치, 워크트리는 만든 이름)
export const displayNameOf = (info: WorkspaceInfo): string => info.name;

/**
 * 레일 항목 읽기 프로그램 이름 (12장): "token-refresh, 승인 대기 1건, 커밋 안 한 파일 4"
 */
export const railAriaLabelOf = (row: WorkspaceRow, stateText: string): string =>
  [
    displayNameOf(row.info),
    row.state.kind === "approval" ? `승인 대기 ${row.state.count}건` : stateText,
    row.runtime?.ship && row.runtime.ship.uncommitted > 0 ? `커밋 안 한 파일 ${row.runtime.ship.uncommitted}` : null,
    hasSuggestionOf(row) ? `Claude 제안 ${planLineOfRow(row)?.suggestions}` : null,
    row.info.missing ? "폴더 없음" : null,
    row.info.note ? `메모: ${row.info.note}` : null,
  ]
    .filter(Boolean)
    .join(", ");

// 급한 상태가 없을 때 보일 계획 줄 (목업 24-14): 승인·질문·오류·한도·준비·조용해짐이 먼저
const URGENT: ReadonlySet<string> = new Set(["approval", "question", "error", "rateLimit", "setup", "queued"]);
export const planLineOfRow = (row: Pick<WorkspaceRow, "state" | "runtime">) =>
  URGENT.has(row.state.kind) || isQuiet(row.state) ? null : (row.runtime?.ship?.plan ?? null);

// 레일 점: Claude 제안이 있고 지금 일하는 중이 아님
export const hasSuggestionOf = (row: Pick<WorkspaceRow, "state" | "runtime">): boolean =>
  row.state.kind !== "running" && (planLineOfRow(row)?.suggestions ?? 0) > 0;
