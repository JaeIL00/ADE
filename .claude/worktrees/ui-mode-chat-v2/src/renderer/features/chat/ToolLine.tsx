import { type ChatTool, blockedByHook, toolFailed } from "../../stores/chat.mts";
import { cn } from "../../lib/cn.mts";
import { Icon } from "../../theme/icons.tsx";
import { describeTool } from "./tool-summary.mts";
import { useTurnActions } from "./turn-actions.mts";
import { openablePathOf } from "#shared/domain/html-preview.mts";
import { isExternalPath } from "#shared/domain/fs.mts";
import { Spinner } from "../../components/ui/Spinner.tsx";

// 카드 헤더 아이콘 배지 색 (위험도, UX 1)
export type ToolTone = "neutral" | "warning" | "danger";

const TONE_CLASS: Readonly<Record<ToolTone, string>> = {
  neutral: "bg-surface-sunken text-fg-secondary",
  warning: "bg-warning-subtle text-warning",
  danger: "bg-danger-subtle text-danger",
};

// 도구 한 줄 (목업 ToolLine): 실행 중·승인 대기·완료·실패·거부 표시, 카드 헤더면 아이콘을 톤 배지로
export const ToolLine: React.FC<{
  readonly entry: ChatTool;
  readonly tone?: ToolTone | undefined;
  // 사용자 결정을 기다리는 중: 회전(작업 중)이 아니라 정지 표시 (P5)
  readonly waiting?: boolean;
  // 상태 표시 앞에 놓을 바뀐 줄 수 (diff 카드 머리 줄)
  readonly stat?: React.ReactNode;
}> = ({ entry, tone, waiting = false, stat }) => {
  const actions = useTurnActions();
  const root = actions?.root;
  const { icon, verb, target } = describeTool(entry.tool, root);
  // 파일 도구의 경로는 눌러서 열기 (편집·작성은 저장소면 검토 diff, 아니면 파일) — 대화의 파일 링크(DG·DH)와 같은 동작
  const tool = entry.tool;
  const path = tool.kind === "read" || tool.kind === "edit" || tool.kind === "write" ? tool.path : null;
  const file = actions && root && path ? openablePathOf(path, root) : null;
  const open = (): void => {
    const changed = tool.kind === "edit" || tool.kind === "write";
    file &&
      // 프로젝트 밖 파일은 이 저장소의 diff가 없어 파일 자체를 엶
      (changed && actions?.repo && !isExternalPath(file)
        ? actions.review(file)
        : actions?.openAt
          ? actions.openAt(file, null)
          : actions?.open(file));
  };
  const failed = toolFailed(entry);
  // 파일 경로는 폴더와 이름을 나눔: 좁은 대화(< 440px)에서 폴더를 숨겨 이름이 잘리지 않게 (theme.css chat-area)
  const dir = target && path ? target.slice(0, target.lastIndexOf("/") + 1) : "";
  const label = target && (
    <>
      {dir && <span data-tool-dir>{dir}</span>}
      {target.slice(dir.length)}
    </>
  );
  return (
    <div
      data-component="ToolLine"
      className={cn(
        "flex min-h-control-sm items-center gap-2 text-callout",
        failed ? "text-danger" : "text-fg-secondary",
        entry.parentToolUseId && "pl-inset-card",
      )}
    >
      {tone ? (
        <span
          aria-hidden
          className={cn("flex size-control-mini shrink-0 items-center justify-center rounded-xs", TONE_CLASS[tone])}
        >
          <Icon concept={icon} size={12} />
        </span>
      ) : (
        <Icon concept={icon} size={12} />
      )}
      <span className="flex min-w-0 flex-1 items-baseline gap-2">
        <span className={cn("shrink-0", !target && "min-w-0 truncate")}>{verb}</span>
        {/* 읽기 텍스트("읽기 src/a.ts")를 위한 공백. flex 안에서는 그려지지 않음 */}
        {target && " "}
        {target && file ? (
          <button
            type="button"
            title="편집기에서 열기"
            onClick={open}
            className="min-w-0 cursor-pointer truncate text-left font-mono text-code hover:text-fg hover:underline"
          >
            {label}
          </button>
        ) : (
          target && (
            <span title={(dir && path) || undefined} className="min-w-0 truncate font-mono text-code">
              {label}
            </span>
          )
        )}
      </span>
      {stat}
      {entry.declined ? (
        // 사용자 결정이라 실패(빨강)가 아니라 중립. 승인 결정 줄과 같은 말 ("거부됨")
        // 결과보다 먼저: 중단으로 끝나 결과가 오지 않은 도구도 돌지 않고 "중단됨" (목업 05-09)
        <span
          data-status="declined"
          title={entry.declined.by === "auto" ? (entry.declined.reason ?? undefined) : undefined}
          className={cn(
            "text-caption text-fg-tertiary",
            entry.declined.by === "auto" ? "max-w-1/2 min-w-0 truncate" : "shrink-0",
          )}
        >
          {entry.declined.by === "auto"
            ? `자동 거부 · ${entry.declined.reason}`
            : entry.declined.by === "denied"
              ? "거부됨"
              : "중단됨"}
        </span>
      ) : entry.result === null && waiting ? (
        <span data-status="waiting" className="flex text-accent">
          <Icon concept="approvalNeeded" size={12} />
        </span>
      ) : entry.result === null ? (
        <Spinner />
      ) : blockedByHook(entry) ? (
        // 훅(저장소 규칙)이 막음: 거부처럼 중립 — 이유는 카드 아래 훅 줄에
        <span data-status="blocked" className="text-caption text-fg-tertiary">
          막힘
        </span>
      ) : failed ? (
        <span className="text-caption">실패</span>
      ) : (
        <Icon concept="resultSuccess" size={12} className="text-success" />
      )}
    </div>
  );
};
