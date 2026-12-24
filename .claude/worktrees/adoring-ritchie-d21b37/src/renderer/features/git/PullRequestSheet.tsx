import { useQuery } from "@tanstack/react-query";
import { InlineError } from "../../components/ui/InlineError.tsx";
import { useState } from "react";
import type { PrRequestContext } from "#shared/domain/pr-request.mts";
import { Button } from "../../components/ui/Button.tsx";
import { Select } from "../../components/ui/Select.tsx";
import { Sheet } from "../../components/ui/Sheet.tsx";
import { Switch } from "../../components/ui/Switch.tsx";
import type { WorkspaceClient } from "../../queries/fs.mts";
import { Icon } from "../../theme/icons.tsx";
import type { IpcError } from "#shared/ipc/rpc.mts";
import { isUnpushedCommit, prSheetCopy } from "./pr-model.mts";

// 시트에서 고른 값 + 저장소 정보 (호스트·도구·모드는 호출하는 쪽이 채움)
export type PrSheetResult = Pick<
  PrRequestContext,
  "base" | "head" | "draft" | "assignMe" | "template" | "commits" | "diffStat" | "rules"
>;

type PullRequestSheetProps = {
  readonly client: WorkspaceClient;
  readonly mode: "create" | "edit";
  // 푸시 안 된 커밋 수 (upstream 없으면 null) → 상단 배너 "먼저 푸시합니다"
  readonly unpushed: number | null;
  // Claude가 다른 턴을 실행 중 → 요청은 대화 대기열로 (목업 16-11)
  readonly queueing?: boolean;
  // 요청 전 푸시가 실패한 이유 (시트 뒤 Git 패널 배너만으론 보이지 않음, 목업 16-03)
  readonly pushError?: IpcError | null;
  // 푸시 거부(양쪽에 새 커밋): 시트를 닫고 터미널에 합치기 명령을 입력해 둠
  readonly onMergeInTerminal?: () => void;
  readonly onClose: () => void;
  readonly onSubmit: (result: PrSheetResult) => Promise<void>;
};

/**
 * PR 확인 시트 (M4-10, DS 11.26, PR-05): base·초안·담당자 @me, 템플릿 경로, 포함될 커밋
 * 확인하면 메인 대화에 요청을 보냄 (앱은 PR API를 직접 부르지 않음)
 */
export const PullRequestSheet: React.FC<PullRequestSheetProps> = ({
  client,
  mode,
  unpushed,
  queueing = false,
  pushError = null,
  onMergeInTerminal,
  onClose,
  onSubmit,
}) => {
  const [base, setBase] = useState<string | null>(null);
  const [draft, setDraft] = useState(false);
  const [assignMe, setAssignMe] = useState(true);
  const [busy, setBusy] = useState(false);
  // 이 시트에서 요청해 본 뒤에만 푸시 실패를 보임 (전에 패널에서 난 실패와 섞지 않게)
  const [attempted, setAttempted] = useState(false);
  const context = useQuery({
    queryKey: ["pr", "prepare", base],
    queryFn: async () => {
      const result = await client.request("pr.prepare", { base });
      return result.ok ? result.value : Promise.reject(result.error);
    },
  });
  const data = context.data;
  const copy = prSheetCopy(mode, unpushed, queueing);
  const failure = attempted ? pushError : null;
  const submit = async (): Promise<void> => {
    setBusy(true);
    setAttempted(true);
    data && (await onSubmit({ ...data, draft, assignMe }));
    setBusy(false);
  };
  return (
    <Sheet
      open
      onOpenChange={(open) => open || onClose()}
      title={mode === "create" ? "PR 만들기" : "PR 수정"}
      description="Claude가 메인 대화에서 gh·tea·Gitea MCP로 작업합니다. 인증은 CLI 설정을 그대로 씁니다."
      actions={
        <>
          <Button onClick={onClose}>취소</Button>
          <Button variant="primary" loading={busy} disabled={!data} onClick={() => void submit()}>
            <Icon concept="aiGenerate" size={12} />
            {copy.primary}
          </Button>
        </>
      }
    >
      <div data-component="PullRequestSheet" className="flex flex-col gap-stack-sm text-callout">
        {/* 지금 턴을 끊지 않음: 메인 대화로 가는 요청이라 순서를 기다림 */}
        {queueing && (
          <p
            data-component="PullRequestQueueNote"
            role="status"
            className="rounded-lg bg-info-subtle px-inset-card py-2 text-fg"
          >
            Claude가 다른 작업을 하는 중입니다. 지금 턴이 끝나면 이 요청을 보냅니다.
          </p>
        )}
        {/* 푸시가 실패하면 같은 자리 안내가 danger로 바뀌고 요청은 보내지 않음 (목업 16-03) */}
        {failure ? (
          <div
            data-component="PullRequestPushError"
            role="alert"
            className="flex flex-col items-start gap-2 rounded-lg bg-danger-subtle px-inset-card py-2 text-fg"
          >
            <p className="whitespace-pre-line">{failure.message}</p>
            {failure.code === "GIT_PUSH_REJECTED" && onMergeInTerminal && (
              <Button size="sm" variant="secondary" onClick={onMergeInTerminal}>
                <Icon concept="terminalCommand" size={12} />
                터미널에서 합치기
              </Button>
            )}
          </div>
        ) : (
          copy.pushNote && (
            <p
              data-component="PullRequestPushNote"
              role="status"
              className="rounded-lg bg-warning-subtle px-inset-card py-2 text-fg"
            >
              {copy.pushNote}
            </p>
          )
        )}
        {context.isError ? (
          <InlineError
            component="PullRequestContextError"
            message="저장소 정보를 읽지 못했습니다."
            detail={(context.error as { readonly message?: string } | null)?.message}
            onRetry={() => void context.refetch()}
            retrying={context.isFetching}
          />
        ) : !data ? (
          <p className="text-fg-tertiary">저장소 정보를 읽는 중…</p>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <span className="text-fg-secondary">base</span>
              <Select
                size="md"
                label="base 브랜치"
                value={data.base}
                onValueChange={setBase}
                options={[...new Set([data.base, ...data.branches])].map((name) => ({ value: name, label: name }))}
              />
              <span className="text-fg-tertiary">← {data.head}</span>
            </div>
            {/* 스위치 옆에 보이는 이름: 전엔 aria-label뿐이라 화면엔 이름 없는 스위치 두 개만 있었음. 글자를 눌러도 켜고 끔. 플래그는 도구(gh·tea·MCP)마다 달라 적지 않음 */}
            {mode === "create" && (
              <label data-component="PrOption" className="flex w-fit items-center gap-2">
                <Switch label="초안(draft)으로 만들기" checked={draft} onCheckedChange={setDraft} />
                초안(draft)으로 만들기
              </label>
            )}
            <label data-component="PrOption" className="flex w-fit items-center gap-2">
              <Switch label="담당자를 나로 지정 (@me)" checked={assignMe} onCheckedChange={setAssignMe} />
              담당자를 나로 지정 (@me)
            </label>
            <p className="text-fg-secondary">
              템플릿:{" "}
              {data.template ? <code className="font-mono text-code">{data.template.path}</code> : "없음 (기본 양식)"}
              {data.rules && " · CLAUDE.md PR 규칙 포함"}
            </p>
            <div>
              <p className="text-fg-secondary">포함될 커밋 {data.commits.length}개</p>
              <ul data-component="PrCommits" className="max-h-(--output-max-h) overflow-y-auto font-mono text-caption">
                {data.commits.map((commit, index) => (
                  <li key={commit.shortHash} className="flex items-center gap-1">
                    <span className="min-w-0 flex-1 truncate">
                      <span className="text-fg-tertiary">{commit.shortHash}</span> {commit.subject}
                    </span>
                    {/* 이 요청과 함께 푸시될 커밋 (Git 패널 최근 커밋의 푸시 안 됨 표시와 같은 아이콘) */}
                    {isUnpushedCommit(index, unpushed) && (
                      <span title="푸시 안 됨" className="flex shrink-0 text-accent">
                        <Icon concept="push" size={12} />
                        <span className="sr-only">푸시 안 됨</span>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
};
