import { useQuery } from "@tanstack/react-query";
import { useScope } from "../../stores/scope.mts";
import { useState } from "react";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { InlineError } from "../../components/ui/InlineError.tsx";
import { PathText } from "../../components/ui/PathText.tsx";
import { Select } from "../../components/ui/Select.tsx";
import { type WorkspaceClient, useShipInfo } from "../../queries/fs.mts";
import { Icon } from "../../theme/icons.tsx";
import { useWorkspacesStore } from "../workspaces/use-workspaces.mts";
import { selfInfoOf } from "../workspaces/workspace-model.mts";

const CHANGE_LETTER = { added: "A", modified: "M", deleted: "D", renamed: "R" } as const;

const fileName = (path: string): string => path.split("/").at(-1) ?? path;
const dirName = (path: string): string => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");

/**
 * 브랜치 비교 (설계 6.4.1, 목업 17-09): 비교 대상(기본 = 기준 브랜치)과 지금 브랜치의 merge-base..HEAD
 * 커밋된 내용끼리만 — 다른 작업 공간의 저장 안 된 파일은 읽지 않음 (층 2에 다른 작업 공간이 섞이지 않게)
 * @param onOpenDiff - 파일 → 공통 조상 ↔ HEAD diff
 */
export const BranchCompare: React.FC<{
  readonly client: WorkspaceClient;
  readonly onOpenDiff: (path: ProjectPath, from: string, to: string, label: string) => void;
}> = ({ client, onOpenDiff }) => {
  const selfId = useScope().id;
  const selfBase = useWorkspacesStore((state) => selfInfoOf(state.snapshot, selfId)?.base ?? null);
  const info = useShipInfo(client, selfBase, true);
  const defaultTarget = selfBase ?? info?.base ?? "main";
  const [picked, setPicked] = useState<string | null>(null);
  const target = picked ?? defaultTarget;
  const branches = useQuery({
    queryKey: ["git", "branches"],
    queryFn: async () => {
      const result = await client.request("git.branches", {});
      return result.ok ? result.value.local.map((branch) => branch.name) : [];
    },
    staleTime: 30_000,
  }).data;
  const compare = useQuery({
    queryKey: ["git", "compare", target],
    queryFn: async () => {
      const result = await client.request("git.compare", { target });
      return result.ok ? result.value : Promise.reject(new Error(result.error.message));
    },
    staleTime: 10_000,
  });
  const data = compare.data;
  return (
    <div data-component="BranchCompare" className="flex min-h-0 flex-1 flex-col gap-stack-sm">
      <div className="flex items-center gap-2 px-inset-panel">
        <span className="shrink-0 text-caption text-fg-secondary">비교 대상</span>
        <Select
          label="비교 대상 브랜치"
          value={target}
          onValueChange={setPicked}
          options={[...new Set([defaultTarget, ...(branches ?? [])])].map((name) => ({ value: name, label: name }))}
        />
      </div>
      {data && (
        <p className="px-inset-panel text-caption text-fg-secondary">
          {target} 이후 커밋 {data.commits}개 · 파일 {data.files.length}개 — PR에 들어갈 내용
        </p>
      )}
      {compare.isError && (
        <div className="px-inset-panel">
          <InlineError component="BranchCompareError" message={compare.error.message} />
        </div>
      )}
      <ul className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2">
        {data?.files.map((file) => (
          <li key={file.path}>
            <button
              type="button"
              data-list-row
              onClick={() => onOpenDiff(file.path, data.mergeBase, data.head, `${target}…HEAD`)}
              className="flex h-control-md w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-callout hover:bg-hover"
            >
              <Icon concept="diff" size={12} className="shrink-0 text-fg-tertiary" />
              <span className="truncate text-fg">{fileName(file.path)}</span>
              <PathText path={dirName(file.path)} className="min-w-0 flex-1 text-caption text-fg-tertiary" />
              <span className="flex gap-1 text-caption numeric">
                {file.added > 0 && <span className="text-git-added">+{file.added}</span>}
                {file.deleted > 0 && <span className="text-git-deleted">−{file.deleted}</span>}
              </span>
              <span className="w-6 shrink-0 text-center text-caption font-semibold text-fg-secondary">
                {CHANGE_LETTER[file.change]}
              </span>
            </button>
          </li>
        ))}
        {data && data.files.length === 0 && (
          <li className="px-2 text-callout text-fg-secondary">{target}와 다른 커밋된 변경이 없습니다.</li>
        )}
      </ul>
    </div>
  );
};
