import { useEffect, useId, useState } from "react";
import {
  FINISH_STEPS,
  FINISH_STEP_TEXT,
  type Plan,
  addStep,
  moveStep,
  removeStep,
  renameStep,
  withDraft,
} from "#shared/domain/plan.mts";
import { Badge } from "../../components/ui/Badge.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Checkbox } from "../../components/ui/Checkbox.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { ThinkingPulse } from "../../components/ui/ThinkingPulse.tsx";
import { Icon } from "../../theme/icons.tsx";

export type PlanDraft = { readonly steps: readonly string[]; readonly decisions: readonly string[] };

type PlanEditorProps = {
  readonly plan: Plan;
  readonly update: (change: (plan: Plan) => Plan) => void;
  // 목표로 단계 초안 받기 (실패하면 빈 초안)
  readonly requestDraft: (goal: string) => Promise<PlanDraft>;
  // 초안일 때만: [이대로 시작]
  readonly onStart: () => void;
  // 초안이면 만들기 취소, 시작한 계획이면 편집 끝
  readonly onClose: () => void;
};

const inputClass =
  "h-control-sm min-w-0 flex-1 rounded-md border border-separator-strong bg-surface px-4 text-callout text-fg placeholder:text-fg-tertiary";

const labelClass = "text-caption font-medium text-fg-secondary";

// 확정 사항: 한 줄에 하나
const decisionsOf = (text: string): string[] =>
  text
    .split("\n")
    .map((line) => line.trim().slice(0, 300))
    .filter(Boolean)
    .slice(0, 20);

/**
 * 계획 만들기·단계 고치기 (목업 24-02·24-03): 목표 → Claude 초안 → 단계·확정 사항·마무리 보이기 편집
 * 초안을 받는 동안에도 채팅은 막지 않음 (대화 열 위에서만 그림)
 */
export const PlanEditor: React.FC<PlanEditorProps> = ({ plan, update, requestDraft, onStart, onClose }) => {
  const [goal, setGoal] = useState(plan.goal);
  // "이 대화를 계획으로": 목표가 채워져 열리면 바로 초안 요청 (처음 그릴 때부터 쓰는 중)
  const [auto] = useState(() => plan.draft && plan.goal.trim() !== "" && plan.steps.length === 0);
  const [drafting, setDrafting] = useState(auto);
  const [empty, setEmpty] = useState(false);
  const [newStep, setNewStep] = useState("");
  // 작업 공간마다 따로 그려져 있어 고정 id면 겹침
  const id = useId();

  const fetchDraft = (text: string): void => {
    // 기다리는 동안 계획을 닫고 새로 만들었으면 그 계획에 넣지 않음
    const createdAt = plan.createdAt;
    void requestDraft(text).then((result) => {
      setDrafting(false);
      setEmpty(result.steps.length === 0);
      // 기다리는 동안 직접 적은 단계가 있거나 시작·취소했으면 초안을 버림
      // 빈 초안이면 withDraft를 부르지 않음 ("이 대화를 계획으로"로 붙인 채팅이 떨어지므로)
      update((current) =>
        current.createdAt !== createdAt || !current.draft || current.closedAt !== null || current.steps.length > 0
          ? current
          : result.steps.length > 0
            ? withDraft(current, result.steps, result.decisions)
            : result.decisions.length > 0
              ? { ...current, decisions: decisionsOf(result.decisions.join("\n")) }
              : current,
      );
    });
  };
  const draft = (text: string): void => {
    update((current) => ({ ...current, goal: text.slice(0, 2000) }));
    setDrafting(true);
    setEmpty(false);
    fetchDraft(text);
  };

  useEffect(() => {
    auto && fetchDraft(plan.goal.trim());
    // 처음 열 때 한 번
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const trimmed = goal.trim();
  return (
    <section
      data-component="PlanEditor"
      aria-label={plan.draft ? "새 계획" : "단계 고치기"}
      className="flex max-h-(--plan-sheet-max-h) shrink-0 flex-col border-b border-separator bg-surface-sunken"
    >
      <div className="flex h-bar-md shrink-0 items-center gap-3 px-inset-panel">
        <Icon concept="plan" size={16} className="text-accent" />
        <h3 className="min-w-0 flex-1 truncate text-callout font-semibold text-fg">
          {plan.draft ? "새 계획" : `${plan.goal.split("\n")[0]} 단계 고치기`}
        </h3>
        {plan.draft && <Badge tone="info">초안</Badge>}
        {plan.draft ? (
          <Button
            size="sm"
            variant="primary"
            disabled={plan.steps.length === 0 || !trimmed}
            onClick={() => {
              update((current) => ({ ...current, goal: trimmed.slice(0, 2000) }));
              onStart();
            }}
          >
            이대로 시작
          </Button>
        ) : (
          <Button size="sm" variant="plain" onClick={onClose}>
            다 고침
          </Button>
        )}
        {plan.draft && <IconButton icon="close" label="계획 만들기 취소" onClick={onClose} />}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-inset-panel pb-3">
        <form
          className="flex flex-col gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            trimmed && !drafting && draft(trimmed);
          }}
        >
          <label htmlFor={`${id}-goal`} className={labelClass}>
            목표
          </label>
          <div className="flex items-center gap-2">
            <input
              id={`${id}-goal`}
              value={goal}
              placeholder="이 작업 공간에서 끝낼 일"
              onChange={(event) => setGoal(event.target.value)}
              onBlur={() => trimmed && update((current) => ({ ...current, goal: trimmed.slice(0, 2000) }))}
              className={inputClass}
            />
            {plan.draft && plan.steps.length === 0 && (
              <Button size="sm" variant="plain" type="submit" disabled={!trimmed || drafting}>
                단계 초안 받기
              </Button>
            )}
          </div>
        </form>
        <div className="flex flex-col gap-1">
          <span className={labelClass}>단계</span>
          {drafting && (
            <span className="flex items-center gap-2 text-callout text-fg-secondary">
              <ThinkingPulse label="단계 초안을 쓰는 중" />
              단계 초안을 쓰는 중
            </span>
          )}
          {empty && !drafting && plan.steps.length === 0 && (
            <span className="text-callout text-fg-secondary">초안을 받지 못했어요. 단계를 직접 적어 주세요.</span>
          )}
          <ol aria-label="단계" className="flex flex-col gap-1">
            {plan.steps.map((step, index) => (
              <li key={step.id} className="flex items-center gap-2">
                <span className="w-6 shrink-0 font-mono text-caption text-fg-tertiary">{index + 1}</span>
                <input
                  // 저장된 이름이 바뀌면(초안·되돌림) 새 값으로
                  key={step.name}
                  aria-label={`${index + 1}단계 이름`}
                  defaultValue={step.name}
                  onBlur={(event) => update((current) => renameStep(current, step.id, event.target.value))}
                  className={inputClass}
                />
                <IconButton
                  icon="moveUp"
                  label="위로"
                  ariaLabel={`${index + 1}단계 위로`}
                  disabled={index === 0}
                  onClick={() => update((current) => moveStep(current, step.id, index - 1))}
                />
                <IconButton
                  icon="moveDown"
                  label="아래로"
                  ariaLabel={`${index + 1}단계 아래로`}
                  disabled={index === plan.steps.length - 1}
                  onClick={() => update((current) => moveStep(current, step.id, index + 1))}
                />
                <IconButton
                  icon="trash"
                  label="단계 지우기"
                  ariaLabel={`${index + 1}단계 지우기`}
                  // 초안에서는 붙인 채팅을 남김 ([이대로 시작] 때 첫 단계로 옮김)
                  onClick={() =>
                    update((current) =>
                      current.draft
                        ? { ...removeStep(current, step.id), chats: current.chats }
                        : removeStep(current, step.id),
                    )
                  }
                />
              </li>
            ))}
          </ol>
          {plan.steps.length < 12 && (
            <form
              className="flex items-center gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                newStep.trim() && update((current) => addStep(current, newStep));
                setNewStep("");
              }}
            >
              <span className="w-6 shrink-0" />
              <input
                aria-label="새 단계 이름"
                placeholder="단계 추가"
                value={newStep}
                onChange={(event) => setNewStep(event.target.value)}
                className={inputClass}
              />
              <Button size="sm" variant="plain" type="submit" disabled={!newStep.trim()}>
                단계 추가
              </Button>
            </form>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-decisions`} className={labelClass}>
            확정 사항
          </label>
          <textarea
            id={`${id}-decisions`}
            // 초안이 확정 사항을 채우면 새 값으로
            key={plan.decisions.join("\n")}
            rows={3}
            defaultValue={plan.decisions.join("\n")}
            placeholder="Claude가 지켜야 하는 결정·규칙·금지 사항"
            onBlur={(event) => update((current) => ({ ...current, decisions: decisionsOf(event.target.value) }))}
            className="min-h-control-md rounded-md border border-separator-strong bg-surface px-4 py-1 font-mono text-caption text-fg placeholder:font-ui placeholder:text-fg-tertiary"
          />
          <span className="text-caption text-fg-tertiary">한 줄에 하나씩</span>
        </div>
        <div className="flex flex-col gap-1">
          <span className={labelClass}>마무리에 보일 것</span>
          <div className="flex flex-wrap items-center gap-4">
            {FINISH_STEPS.map((finish) => (
              <Checkbox
                key={finish}
                checked={!plan.hiddenFinish.includes(finish)}
                onCheckedChange={(shown) =>
                  update((current) => ({
                    ...current,
                    hiddenFinish: shown
                      ? current.hiddenFinish.filter((f) => f !== finish)
                      : [...current.hiddenFinish, finish],
                  }))
                }
              >
                {FINISH_STEP_TEXT[finish]}
              </Checkbox>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
