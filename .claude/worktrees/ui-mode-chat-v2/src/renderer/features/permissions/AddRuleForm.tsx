import { useState } from "react";
import { type RuleFile, type RuleKind, type RuleSource, ruleInputError } from "#shared/domain/permission-rules.mts";
import { Button } from "../../components/ui/Button.tsx";
import { Field, Input } from "../../components/ui/Field.tsx";
import { Select } from "../../components/ui/Select.tsx";
import { RULE_KIND_LABEL } from "./rules-model.mts";

// 저장 위치 (기본은 로컬: 나만 쓰는 선택이 팀 설정을 바꾸지 않게)
const SOURCE_OPTIONS: readonly { readonly value: RuleSource; readonly label: string }[] = [
  { value: "local", label: "로컬 · 나만 (settings.local.json)" },
  { value: "project", label: "프로젝트 · 팀과 공유 (settings.json)" },
  { value: "user", label: "사용자 · 모든 프로젝트 (~/.claude)" },
];

type AddRuleFormProps = {
  readonly kind: RuleKind;
  readonly files: readonly RuleFile[];
  // 성공하면 true (폼을 닫음)
  readonly onAdd: (source: RuleSource, rule: string) => Promise<boolean>;
  readonly onCancel: () => void;
};

/**
 * 규칙 추가 (목업 14-12 "규칙 추가…"): 지금 고른 종류에 CLI 원문 그대로 — 형식·중복은 추가할 때 검사
 * 예시는 늘 보여 형식을 외우지 않아도 되게
 */
export const AddRuleForm: React.FC<AddRuleFormProps> = ({ kind, files, onAdd, onCancel }) => {
  const [source, setSource] = useState<RuleSource>("local");
  const [rule, setRule] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const existing = files.find((file) => file.source === source)?.rules[kind] ?? [];

  const submit = async (): Promise<void> => {
    const problem = ruleInputError(rule, existing);
    setError(problem);
    setBusy(problem === null);
    const added = problem === null && (await onAdd(source, rule.trim()));
    setBusy(false);
    added && setRule("");
  };

  return (
    <form
      data-component="AddRuleForm"
      className="flex flex-col gap-stack-sm rounded-lg bg-surface-sunken p-inset-card"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {/* 규칙 입력과 같은 라벨 모양 (선택 상자만 라벨 없이 떠 보이지 않게) */}
      <div className="flex flex-col gap-stack-xs">
        <span aria-hidden className="text-callout text-fg">
          저장 위치
        </span>
        <Select size="md" label="저장 위치" value={source} onValueChange={setSource} options={SOURCE_OPTIONS} />
      </div>
      <Field
        label={`${RULE_KIND_LABEL[kind]} 규칙`}
        description="예: Bash(npm test:*) · Edit(src/**) · WebFetch · mcp__github__*"
        {...(error ? { error } : {})}
      >
        <Input
          autoFocus
          value={rule}
          spellCheck={false}
          autoComplete="off"
          placeholder="Bash(npm run lint)"
          className="font-mono"
          onChange={(event) => {
            setRule(event.target.value);
            setError(null);
          }}
        />
      </Field>
      <div className="flex justify-end gap-stack-sm">
        <Button type="button" onClick={onCancel}>
          취소
        </Button>
        <Button type="submit" variant="primary" loading={busy}>
          {RULE_KIND_LABEL[kind]}에 추가
        </Button>
      </div>
    </form>
  );
};
