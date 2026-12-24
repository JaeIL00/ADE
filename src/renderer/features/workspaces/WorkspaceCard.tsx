import { isQuiet, workspaceStateText } from "#shared/domain/workspace-status.mts";
import { resetLabel } from "#shared/domain/usage.mts";
import { Badge } from "../../components/ui/Badge.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { cn } from "../../lib/cn.mts";
import { useNow } from "../../lib/use-now.mts";
import { Icon } from "../../theme/icons.tsx";
import { forget, requestArchive, requestNote, restore } from "./workspace-actions.mts";
import { enterWorkspace, useWorkspacesStore } from "./use-workspaces.mts";
import { sharedPorts } from "#shared/domain/dev-ports.mts";
import { IdentityDot } from "./WorkspaceTile.tsx";
import { type WorkspaceRow, displayNameOf, firstPromptOf } from "./workspace-model.mts";

// 상태 칩 색 (DS 상태 토큰)
const STATE_TONE: Readonly<Record<string, string>> = {
  approval: "text-warning",
  question: "text-warning",
  error: "text-danger",
  rateLimit: "text-info",
  running: "text-accent",
  setup: "text-info",
  unseen: "text-accent",
};

/**
 * 첫 요청 한 덩어리: "첫 요청" 라벨 + 글 (없으면 "아직 요청 없음")
 * @param lines - 보일 줄 수 (넘치면 말줄임, 전체는 title로)
 */
export const FirstPrompt: React.FC<{ readonly text: string | null; readonly lines: 1 | 2 | 3 }> = ({ text, lines }) => (
  <p
    data-component="WorkspaceFirstPrompt"
    title={text ?? undefined}
    className={cn(
      "text-caption",
      lines === 1 ? "line-clamp-1" : lines === 2 ? "line-clamp-2" : "line-clamp-3",
      text ? "text-fg" : "text-fg-tertiary",
    )}
  >
    <span className="mr-1 text-caption-2 font-semibold text-fg-tertiary">첫 요청</span>
    {text ?? "아직 요청 없음"}
  </p>
);

/**
 * 메모 한 덩어리 (보류 사유 등): 눌러서 고치기
 * @param lines - 보일 줄 수 (없으면 전부)
 */
export const WorkspaceNote: React.FC<{ readonly id: string; readonly text: string; readonly lines?: 1 | 2 }> = ({
  id,
  text,
  lines,
}) => (
  <button
    type="button"
    data-component="WorkspaceNote"
    title={lines ? text : "메모 고치기"}
    onClick={(event) => {
      event.stopPropagation();
      requestNote(id);
    }}
    className="flex min-w-0 items-start gap-2 rounded-md bg-warning-subtle px-2 py-1 text-left text-caption text-fg hover:ring-1 hover:ring-warning"
  >
    <Icon concept="note" size={12} className="mt-px shrink-0 text-warning" />
    <span
      className={cn(
        "min-w-0 break-words whitespace-pre-wrap",
        lines === 1 ? "line-clamp-1" : lines === 2 ? "line-clamp-2" : undefined,
      )}
    >
      {text}
    </span>
  </button>
);

/**
 * 작업 공간 요약 (레일 hover 카드 17-02): 이름·상태·첫 요청·브랜치 ← 기준·진행 단계 + [들어가기]
 * 첫 요청은 이름 바로 아래 (무엇을 하려고 시작한 작업 공간인지가 가장 먼저 보이게, 설계 v0.4)
 */
export const WorkspaceSummary: React.FC<{ readonly row: WorkspaceRow; readonly compact?: boolean }> = ({
  row,
  compact = false,
}) => {
  const now = useNow();
  const { info, runtime, state } = row;
  const resetText = state.kind === "rateLimit" && state.resetAt ? resetLabel(state.resetAt, now) : null;
  const ship = runtime?.ship ?? null;
  const overlaps = runtime?.overlaps.length ?? 0;
  const ports = ship?.ports ?? [];
  // 다른 작업 공간과 같은 포트 (설계 7장 ⚠ 포트 겹침)
  const runtimes = useWorkspacesStore((state) => state.snapshot.runtime);
  const otherPorts = Object.entries(runtimes)
    .filter(([id]) => id !== info.id)
    .map(([, other]) => other.ship?.ports ?? []);
  const clashes = sharedPorts(ports, otherPorts);
  const firstPrompt = firstPromptOf(row);
  return (
    <div data-component="WorkspaceSummary" className="flex min-w-0 flex-col gap-stack-xs">
      <div className="flex items-center gap-2">
        <IdentityDot color={info.color} />
        <span className="min-w-0 flex-1 truncate font-semibold text-fg">{displayNameOf(info)}</span>
        {info.external && <Badge>외부</Badge>}
        <span
          className={cn(
            "shrink-0 text-caption",
            isQuiet(state) ? "text-warning" : (STATE_TONE[state.kind] ?? "text-fg-tertiary"),
          )}
        >
          {workspaceStateText(state, now, resetText)}
        </span>
      </div>
      {info.note && <WorkspaceNote id={info.id} text={info.note} {...(compact ? { lines: 2 as const } : {})} />}
      {!compact && <FirstPrompt text={firstPrompt} lines={3} />}
      <span className="truncate text-caption text-fg-secondary">
        {info.branch ?? "브랜치 없음"}
        {info.base ? ` ← ${info.base}` : ""}
      </span>
      {ship && ship.steps.length > 0 && (
        <span className="truncate text-caption text-fg-secondary" data-component="WorkspaceShipLine">
          {ship.steps.map((step) => step.label).join(" › ")}
        </span>
      )}
      {(overlaps > 0 || ports.length > 0) && (
        <span className="flex gap-2 text-caption">
          {overlaps > 0 && <span className="text-warning">⚠ 겹침 {overlaps}</span>}
          {ports.map((port) => (
            <span key={port} className={cn("numeric", clashes.includes(port) ? "text-warning" : "text-fg-secondary")}>
              :{port}
            </span>
          ))}
          {clashes.length > 0 && <span className="text-warning">⚠ 포트 겹침</span>}
        </span>
      )}
      {!compact && runtime?.status.approvalTitle && state.kind === "approval" && (
        <p className="truncate text-caption text-fg-secondary">{runtime.status.approvalTitle}</p>
      )}
    </div>
  );
};

/**
 * 동작 줄: 들어가기 하나 (폴더가 사라졌으면 다시 만들기·목록에서 제거, PR 병합됐으면 보관 제안)
 */
export const WorkspaceCardActions: React.FC<{ readonly row: WorkspaceRow }> = ({ row }) =>
  row.info.missing ? (
    <div className="flex gap-2">
      <span className="flex-1 text-caption text-warning">폴더 없음</span>
      <Button size="sm" variant="secondary" onClick={() => void restore(row.info.id)}>
        다시 만들기
      </Button>
      <Button size="sm" variant="plain" onClick={() => void forget(row.info.id)}>
        목록에서 제거
      </Button>
    </div>
  ) : (
    <div className="flex gap-2">
      {row.runtime?.ship?.merged && (
        <Button size="sm" variant="secondary" onClick={() => void requestArchive(row.info.id)}>
          <Icon concept="archive" size={12} />
          보관
        </Button>
      )}
      <span className="flex-1" />
      {!row.active && (
        <Button size="sm" variant="primary" onClick={() => enterWorkspace(row.info.id)}>
          들어가기 ⏎
        </Button>
      )}
    </div>
  );
