import { useQuery } from "@tanstack/react-query";
import { Button } from "../../components/ui/Button.tsx";
import { Sheet } from "../../components/ui/Sheet.tsx";
import type { WorkspaceClient } from "../../queries/fs.mts";
import { publishPlanOf } from "./git-model.mts";

type PublishSheetProps = {
  readonly client: WorkspaceClient;
  readonly open: boolean;
  readonly busy: boolean;
  readonly onCancel: () => void;
  readonly onPublish: () => void;
};

/**
 * 브랜치 게시 확인 (GT-07, 목업 08-10): 커밋 & 푸시가 원격에 없는 브랜치를 만났을 때 — 어디로 무엇을 실행하는지 그대로
 * 예전엔 원격이 늘 "origin"이라 말했고(Host도 그렇게 실행), 실행할 명령·원격 주소가 없었음
 */
export const PublishSheet: React.FC<PublishSheetProps> = ({ client, open, busy, onCancel, onPublish }) => {
  const target = useQuery({
    queryKey: ["git", "publishTarget"],
    queryFn: async () => {
      const result = await client.request("git.publishTarget", {});
      return result.ok ? result.value : Promise.reject(result.error);
    },
    enabled: open,
  });
  const value = target.data ?? null;
  const plan = value ? publishPlanOf(value) : null;
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => next || onCancel()}
      // 버튼 "브랜치 게시"와 같은 말
      title="브랜치를 게시할까요?"
      description={
        plan?.description ??
        (target.isFetching
          ? "게시할 원격을 확인하는 중…"
          : "게시할 원격을 정할 수 없습니다. 원격을 추가한 뒤 다시 시도하세요.")
      }
      actions={
        <>
          <Button onClick={onCancel}>취소</Button>
          <Button variant="primary" loading={busy} disabled={!plan} onClick={onPublish}>
            브랜치 게시
          </Button>
        </>
      }
    >
      {value && plan && (
        <dl
          data-component="PublishTarget"
          className="grid grid-cols-(--request-field-grid) gap-x-stack-md gap-y-1 text-callout"
        >
          <dt className="text-fg-secondary">원격</dt>
          <dd className="min-w-0 truncate" title={value.url ?? undefined}>
            <code className="font-mono text-code">{value.remote}</code>
            {value.url && <span className="ml-2 text-fg-tertiary">{value.url}</span>}
          </dd>
          <dt className="text-fg-secondary">원격 브랜치</dt>
          <dd className="truncate font-mono text-code">{value.branch}</dd>
          {/* 실행할 명령을 숨기지 않음 (Git 친화, PR 시트·보호 브랜치 명령 줄과 같은 원칙) */}
          <dt className="text-fg-secondary">실행할 명령</dt>
          <dd className="rounded-md bg-surface-sunken px-2 py-1 font-mono text-code wrap-anywhere">{plan.command}</dd>
        </dl>
      )}
    </Sheet>
  );
};
