import {
  PRESSURE_TEXT,
  type ResourceLevel,
  memoryText,
  resourceLevelOf,
  resourceStatusText,
} from "#shared/domain/resources.mts";
import { Button } from "../../components/ui/Button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/Popover.tsx";
import { cn } from "../../lib/cn.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { IdentityDot } from "../workspaces/WorkspaceTile.tsx";
import { useIsEntered } from "../workspaces/use-workspaces.mts";
import { refreshResources, useResourcePolling, useResourceStore } from "./use-resources.mts";

// 상태 색 (상태 바 항목 tone과 같은 토큰)
const TONE: Readonly<Record<ResourceLevel, string>> = {
  normal: "text-fg-secondary",
  caution: "text-warning",
  danger: "text-danger",
};

// 쉬는 대화 탭 닫기 (모든 창): 응답 중·차례 대기·승인 대기가 아닌 더한 탭, 보이는 탭은 남김
const closeIdleChats = (): void =>
  void (
    hasAdeBridge() &&
    window.ade.invoke("workspaces.closeIdleChats", {}).then(() => setTimeout(() => void refreshResources(), 500))
  );

/**
 * 앱 전체 리소스 (대화 탭마다 Claude 프로세스): "대화 3/4 · 메모리 2.1 GB", 누르면 작업 공간별 상세
 * 대화 N/M = 응답 중인 대화 탭 / 동시 응답 한도. 주의·위험이면 [쉬는 대화 닫기]
 */
export const ResourceStatusItem: React.FC = () => {
  const entered = useIsEntered();
  useResourcePolling(entered);
  const snapshot = useResourceStore((state) => state.snapshot);
  const level = snapshot ? resourceLevelOf(snapshot) : "normal";
  return snapshot ? (
    <Popover>
      <PopoverTrigger
        data-component="ResourceStatusItem"
        data-level={level}
        aria-label={`리소스: ${resourceStatusText(snapshot)}`}
        className={cn("flex h-full items-center px-2 text-caption numeric hover:bg-hover hover:text-fg", TONE[level])}
      >
        {resourceStatusText(snapshot)}
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        material="solid"
        data-component="ResourcePopover"
        className="w-(--workspace-card-w)"
      >
        <dl className="flex flex-col gap-1 text-caption">
          <div className="flex justify-between gap-4">
            <dt className="text-fg-secondary">열린 대화</dt>
            <dd className="numeric">
              {snapshot.chats}개 · 응답 중 {snapshot.running}/{snapshot.maxRunning}
              {snapshot.queued > 0 ? ` · 대기 ${snapshot.queued}` : ""}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-fg-secondary">앱 메모리</dt>
            <dd className={cn("numeric", TONE[level])}>{memoryText(snapshot.appMemory)}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-fg-secondary">시스템 메모리</dt>
            <dd className={cn(snapshot.pressure !== "normal" && TONE[level])}>
              {PRESSURE_TEXT[snapshot.pressure]} · 전체 {memoryText(snapshot.totalMemory)}
            </dd>
          </div>
        </dl>
        {snapshot.workspaces.length > 1 && (
          <ul data-component="ResourceWorkspaces" className="flex flex-col gap-1 border-t border-separator pt-2">
            {snapshot.workspaces.map((workspace) => (
              <li key={workspace.id} className="flex items-center gap-2 text-caption">
                <IdentityDot color={workspace.color} />
                <span className="min-w-0 flex-1 truncate">{workspace.name}</span>
                <span className="shrink-0 text-fg-secondary numeric">
                  대화 {workspace.chats}
                  {workspace.running > 0 ? ` · 응답 중 ${workspace.running}` : ""}
                  {workspace.queued > 0 ? ` · 대기 ${workspace.queued}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-caption text-fg-tertiary">대화 탭마다 Claude 프로세스가 따로 떠 있습니다.</p>
        {level !== "normal" && (
          <Button size="sm" variant="secondary" onClick={closeIdleChats}>
            쉬는 대화 닫기
          </Button>
        )}
      </PopoverContent>
    </Popover>
  ) : null;
};
