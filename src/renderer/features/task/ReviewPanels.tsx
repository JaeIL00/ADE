import { useState } from "react";
import {
  type Finding,
  type ReviewSkill,
  SEVERITY_TEXT,
  type Severity,
  VERDICT_TEXT,
  VERDICTS,
  type Verdict,
  sortedFindings,
} from "#shared/domain/task-review.mts";
import { Badge } from "../../components/ui/Badge.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Segmented } from "../../components/ui/Segmented.tsx";
import { Select } from "../../components/ui/Select.tsx";

const SEVERITY_TONE: Record<Severity, "danger" | "warning" | "neutral"> = {
  important: "danger",
  normal: "warning",
  minor: "neutral",
};

const whereText = (finding: Finding): string =>
  [finding.skill ?? "리뷰", finding.where, finding.criterion ? `기준 ${finding.criterion}` : null]
    .filter(Boolean)
    .join(" · ");

/**
 * 지적 판정 (목업 23-G-07·07b): 중요한 것부터, 행마다 고치기·기각·나중, 중요 지적 기각은 그 행 아래에서 사유
 * 판정 함수가 없으면 읽기만 (고칠 것을 보낸 뒤)
 */
export const FindingsBoard: React.FC<{
  readonly findings: readonly Finding[];
  readonly onVerdict?: (id: string, verdict: Verdict) => void;
  readonly onReason?: (id: string, reason: string) => void;
}> = ({ findings, onVerdict, onReason }) => (
  <div data-component="FindingsBoard" className="flex flex-col gap-1">
    <ul aria-label="리뷰 지적" className="flex flex-col gap-1">
      {sortedFindings(findings).map((finding) => (
        <li key={finding.id} className="flex flex-col gap-2 rounded-md bg-surface-sunken px-4 py-2">
          <div className="flex items-center gap-3">
            <Badge tone={SEVERITY_TONE[finding.severity]}>{SEVERITY_TEXT[finding.severity]}</Badge>
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="text-callout text-fg">{finding.title}</span>
              <span className="truncate text-caption text-fg-secondary">{whereText(finding)}</span>
            </div>
            {onVerdict ? (
              <Segmented
                label={`${finding.title} 판정`}
                value={finding.verdict}
                onValueChange={(verdict) => onVerdict(finding.id, verdict)}
                options={VERDICTS.map((verdict) => ({ value: verdict, label: VERDICT_TEXT[verdict] }))}
              />
            ) : (
              <Badge>{VERDICT_TEXT[finding.verdict]}</Badge>
            )}
          </div>
          {onReason && finding.severity === "important" && finding.verdict === "dismiss" && (
            <textarea
              aria-label={`${finding.title} 기각 이유`}
              placeholder="중요 지적을 기각하는 이유를 남기세요"
              value={finding.reason ?? ""}
              // 저장 형식 상한(1000자)을 넘으면 계획 저장이 거부됨
              maxLength={1000}
              onChange={(event) => onReason(finding.id, event.target.value.slice(0, 1000))}
              rows={2}
              className="rounded-md border border-separator-strong bg-surface px-4 py-2 text-callout text-fg"
            />
          )}
        </li>
      ))}
    </ul>
    {onVerdict && (
      <p className="text-caption text-fg-tertiary">
        중요·보통은 고치기, 사소는 나중으로 미리 골라 두었어요. 바꿀 것만 바꾸세요. 기각한 이유는 판정 기록에 남아요.
      </p>
    )}
  </div>
);

/**
 * 리뷰 계획 (목업 23-G-06·06b): 고른 스킬과 이유, 스킬 더하기, 이번 PR만 건너뛰기 (Q-3·Q-4)
 */
export const ReviewPlanPanel: React.FC<{
  readonly skills: readonly ReviewSkill[];
  // 더할 수 있는 스킬 이름 (계획에 없는 것)
  readonly available: readonly string[];
  readonly onAdd: (name: string) => void;
  readonly onSkip: () => void;
}> = ({ skills, available, onAdd, onSkip }) => {
  const [picked, setPicked] = useState("");
  return (
    <div data-component="ReviewPlan" className="flex flex-col gap-2 pb-2">
      <ul aria-label="리뷰 스킬" className="flex flex-col gap-1">
        {skills.map((skill) => (
          <li key={skill.name} className="flex items-center gap-3 rounded-md bg-surface-sunken px-4 py-2">
            <span className="min-w-0 flex-1 truncate font-mono text-callout text-fg">{skill.name}</span>
            <span className="text-caption text-fg-secondary">{skill.reason}</span>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2">
        {available.length > 0 && (
          <>
            <Select
              label="더할 리뷰 스킬"
              value={picked}
              onValueChange={setPicked}
              options={[
                { value: "", label: "스킬 고르기" },
                ...available.map((name) => ({ value: name, label: name })),
              ]}
            />
            <Button
              size="sm"
              disabled={picked === ""}
              onClick={() => {
                onAdd(picked);
                setPicked("");
              }}
            >
              스킬 더하기
            </Button>
          </>
        )}
        <span className="flex-1" />
        <Button size="sm" variant="plain" onClick={onSkip}>
          이번 PR만 건너뛰기
        </Button>
      </div>
      <p className="text-caption text-fg-tertiary">건너뛰면 병합할 때 "리뷰 건너뜀"으로 기록에 남아요.</p>
    </div>
  );
};

/**
 * 병합 뒤 (목업 23-G-10·11): 규칙 제안 근거 · [문제 있었음] · [되돌리기 PR 만들기]
 */
export const AfterMergePanel: React.FC<{
  readonly promotion: { readonly title: string; readonly refs: readonly string[] } | null;
  readonly problem: string | null;
  readonly watching: boolean;
  readonly onDismissPromotion: () => void;
  // 규칙 PR을 새 작업 공간의 첫 요청으로
  readonly onPromote: () => void;
  readonly onProblem: (note: string) => void;
  readonly onRevert: () => void;
}> = ({ promotion, problem, watching, onDismissPromotion, onPromote, onProblem, onRevert }) => {
  const [note, setNote] = useState("");
  return (
    <div data-component="AfterMerge" className="flex flex-col gap-2 pb-2">
      {promotion && (
        <div className="flex flex-col gap-1 rounded-md bg-surface-sunken px-4 py-2">
          <span className="text-callout text-fg">같은 지적: {promotion.title}</span>
          <span className="text-caption text-fg-secondary">{promotion.refs.join(", ")}에서 고쳤어요</span>
          <span className="text-caption text-fg-tertiary">
            규칙 PR은 새 작업 공간의 작업으로 시작해요. Claude가 먼저 과거 실수 커밋에서 새 규칙이 실패하는지 확인해요.
          </span>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="plain" onClick={onDismissPromotion}>
              제안 닫기
            </Button>
            <Button size="sm" variant="primary" onClick={onPromote}>
              규칙 PR 만들기…
            </Button>
          </div>
        </div>
      )}
      {problem ? (
        <p className="text-callout text-fg-secondary">병합 뒤 문제: {problem}</p>
      ) : (
        watching && (
          <form
            className="flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              onProblem(note.trim() || "문제 있었음");
            }}
          >
            <input
              aria-label="병합 뒤 문제"
              placeholder="무엇이 문제였나요 (선택)"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              className="h-control-sm min-w-0 flex-1 rounded-md border border-separator-strong bg-surface px-4 text-callout text-fg"
            />
            <Button size="sm" type="submit">
              문제 있었음
            </Button>
          </form>
        )
      )}
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 text-caption text-fg-tertiary">
          문제는 사고 보관함에 남아 다음 리뷰에서 같은 실수를 찾는 데 쓰여요.
        </span>
        <Button size="sm" variant="plain" onClick={onRevert}>
          되돌리기 PR 만들기…
        </Button>
      </div>
    </div>
  );
};
