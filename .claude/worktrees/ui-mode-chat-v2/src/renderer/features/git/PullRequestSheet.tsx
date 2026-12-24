import { useQuery } from "@tanstack/react-query";
import { InlineError } from "../../components/ui/InlineError.tsx";
import { useEffect, useRef, useState } from "react";
import type { PrRequestContext } from "#shared/domain/pr-request.mts";
import {
  type Plan,
  type PlanChecks,
  type PlanPrContext,
  checksFreshness,
  planPrContextOf,
} from "#shared/domain/plan.mts";
import { Button } from "../../components/ui/Button.tsx";
import { Select } from "../../components/ui/Select.tsx";
import { Sheet } from "../../components/ui/Sheet.tsx";
import { Switch } from "../../components/ui/Switch.tsx";
import { type WorkspaceClient, useTaskGitState } from "../../queries/fs.mts";
import { Icon } from "../../theme/icons.tsx";
import type { IpcError } from "#shared/ipc/rpc.mts";
import { isUnpushedCommit, prSheetCopy } from "./pr-model.mts";

// 시트에서 고른 값 + 저장소 정보 (호스트·도구·모드는 호출하는 쪽이 채움)
export type PrSheetResult = Pick<
  PrRequestContext,
  "base" | "head" | "draft" | "assignMe" | "template" | "commits" | "diffStat" | "rules" | "plan"
>;

type PullRequestSheetProps = {
  readonly client: WorkspaceClient;
  readonly mode: "create" | "edit";
  // 푸시 안 된 커밋 수 (upstream 없으면 null) → 상단 배너 "먼저 푸시합니다"
  readonly unpushed: number | null;
  // Claude가 다른 턴을 실행 중 → 요청 전에 지금 대화를 멈출지 확인함 (요청은 새 대화로)
  readonly queueing?: boolean;
  // 요청 전 푸시가 실패한 이유 (시트 뒤 Git 패널 배너만으론 보이지 않음, 목업 16-03)
  readonly pushError?: IpcError | null;
  // 푸시 거부(양쪽에 새 커밋): 시트를 닫고 터미널에 합치기 명령을 입력해 둠
  readonly onMergeInTerminal?: () => void;
  readonly onClose: () => void;
  readonly onSubmit: (result: PrSheetResult) => Promise<void>;
  // 열린 작업 계획 (목업 24-10c): 본문에 넣을 것 미리보기, 검사가 없거나 바뀌었으면 먼저 돌릴지 물음
  readonly plan?: Plan | null;
  // 계획 검사 실행 (계획표 검증 행과 같은 길), 실패하면 null
  readonly onRunPlanChecks?: () => Promise<PlanChecks | null>;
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
  plan = null,
  onRunPlanChecks,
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
  const copy = prSheetCopy(mode, unpushed);
  const failure = attempted ? pushError : null;
  const { facts } = useTaskGitState(client, null, plan !== null);
  const tree = facts?.tree ?? null;
  // 계획이 있으면 git 사실을 읽은 뒤에만 보냄 (읽는 중엔 검사가 지금 것인지 모름)
  const factsLoading = plan !== null && facts === null;
  const planContext = plan ? planPrContextOf(plan, tree) : null;
  // 검사가 없거나 검사 뒤 코드가 바뀌었으면 보내기 전에 물음 (순서는 강제하지 않음)
  const [askChecks, setAskChecks] = useState(false);
  // 검사가 도는 동안 시트를 닫았으면 끝난 뒤 PR을 보내지 않음 (닫기는 막지 않음)
  const cancelled = useRef(false);
  useEffect(() => {
    cancelled.current = false;
    return () => {
      cancelled.current = true;
    };
  }, []);
  const close = (): void => {
    cancelled.current = true;
    onClose();
  };
  const submit = async (withPlan: PlanPrContext | null): Promise<void> => {
    setBusy(true);
    setAttempted(true);
    data && (await onSubmit({ ...data, draft, assignMe, ...(withPlan ? { plan: withPlan } : {}) }));
    setBusy(false);
  };
  const primary = (): void =>
    plan && checksFreshness(plan.checks, tree) !== "fresh" ? setAskChecks(true) : void submit(planContext);
  // [검사 먼저]: 새 결과로 보냄 (돌리지 못했으면 묻는 줄을 남겨 그냥 만들기를 고를 수 있게)
  const checkFirst = async (): Promise<void> => {
    setBusy(true);
    const checks = plan && onRunPlanChecks ? await onRunPlanChecks() : null;
    setBusy(false);
    plan && checks && !cancelled.current && (await submit(planPrContextOf({ ...plan, checks }, checks.tree)));
  };
  return (
    <Sheet
      open
      onOpenChange={(open) => open || close()}
      title={mode === "create" ? "PR 만들기" : "PR 수정"}
      description="Claude가 새 대화에서 gh·tea·Gitea MCP로 작업합니다. 인증은 CLI 설정을 그대로 씁니다."
      actions={
        <>
          <Button onClick={close}>취소</Button>
          <Button variant="primary" loading={busy} disabled={!data || askChecks || factsLoading} onClick={primary}>
            <Icon concept="aiGenerate" size={12} />
            {copy.primary}
          </Button>
        </>
      }
    >
      <div data-component="PullRequestSheet" className="flex flex-col gap-stack-sm text-callout">
        {/* 요청은 새 대화 탭으로 (코드 리뷰와 같은 길): 돌고 있는 지금 대화는 멈추지 않음 */}
        {queueing && (
          <p
            data-component="PullRequestQueueNote"
            role="status"
            className="rounded-lg bg-info-subtle px-inset-card py-2 text-fg"
          >
            Claude가 다른 작업을 하는 중입니다. 요청은 새 대화 탭에서 하고, 지금 대화는 그대로 둡니다.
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
            {planContext && <PlanPrPreview context={planContext} />}
            {askChecks && (
              <div
                data-component="PrCheckFirst"
                role="alert"
                className="flex flex-wrap items-center gap-2 rounded-lg bg-warning-subtle px-inset-card py-2 text-fg"
              >
                <span className="min-w-0 flex-1">검사를 먼저 돌릴까요?</span>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={busy}
                  disabled={!onRunPlanChecks}
                  onClick={() => void checkFirst()}
                >
                  검사 먼저
                </Button>
                <Button size="sm" variant="plain" disabled={busy} onClick={() => void submit(planContext)}>
                  그냥 만들기
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
};

const previewLabel = "w-16 shrink-0 text-fg-tertiary";

const FRESHNESS_TEXT: Record<PlanPrContext["freshness"], string> = {
  fresh: "지금 코드 기준",
  stale: "검사 뒤 코드가 바뀜",
  unknown: "변경 여부를 알 수 없어요",
  none: "변경 여부를 알 수 없어요",
};

// 계획에서 PR 본문에 넣을 것 (목업 24-10c): 읽기 전용
const PlanPrPreview: React.FC<{ readonly context: PlanPrContext }> = ({ context }) => (
  <section
    data-component="PlanPrPreview"
    aria-label="계획에서 PR 본문에 넣을 것"
    className="flex flex-col gap-1 rounded-lg border border-separator bg-surface-sunken px-inset-card py-2 text-caption"
  >
    <p className="flex items-center gap-2 text-fg-secondary">
      <span className="font-semibold">계획에서 PR 본문에 넣을 것</span>
      <span className="text-fg-tertiary">읽기 전용</span>
    </p>
    <div className="flex gap-2">
      <span className={previewLabel}>목표</span>
      <span className="min-w-0 flex-1 text-fg">{context.goal.split("\n")[0]}</span>
    </div>
    <div className="flex gap-2">
      <span className={previewLabel}>단계 요약</span>
      <ol className="min-w-0 flex-1 text-fg">
        {context.steps.map((step, index) => (
          <li key={`${index}-${step.name}`} className="truncate">
            {index + 1} {step.name}
            {step.summary && <span className="text-fg-secondary">: {step.summary}</span>}
          </li>
        ))}
      </ol>
    </div>
    <div className="flex gap-2">
      <span className={previewLabel}>확정 사항</span>
      <span className="min-w-0 flex-1 font-mono text-fg">
        {context.decisions.length > 0 ? context.decisions.join(" · ") : "없음"}
      </span>
    </div>
    <div className="flex gap-2">
      <span className={previewLabel}>검사 결과</span>
      {context.checks.length > 0 ? (
        <ul className="min-w-0 flex-1 font-mono">
          {context.checks.map((check) => (
            <li key={check.command} className="truncate">
              <span className="text-fg">{check.command}</span> —{" "}
              <span className={check.passed ? "text-success" : "text-danger"}>{check.passed ? "통과" : "실패"}</span>{" "}
              <span className="text-fg-tertiary">({FRESHNESS_TEXT[context.freshness]})</span>
            </li>
          ))}
        </ul>
      ) : (
        <span className="min-w-0 flex-1 text-fg-tertiary">아직 돌리지 않음</span>
      )}
    </div>
    <p className="text-fg-tertiary">PR 요청은 새 채팅 → 마무리 · PR·병합 단계에 붙음</p>
  </section>
);
