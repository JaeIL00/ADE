import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  RULE_KINDS,
  type RuleEdit,
  type RuleKind,
  type RuleSource,
  countRules,
} from "#shared/domain/permission-rules.mts";
import { Badge } from "../../components/ui/Badge.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { InlineError } from "../../components/ui/InlineError.tsx";
import { Segmented } from "../../components/ui/Segmented.tsx";
import { Sheet } from "../../components/ui/Sheet.tsx";
import { failureMessage } from "../../lib/error-text.mts";
import type { WorkspaceClient } from "../../queries/fs.mts";
import { useChatStore } from "../../stores/chat.mts";
import { Icon } from "../../theme/icons.tsx";
import { RULE_KIND_LABEL, type RuleGroup, ruleGroupsOf, ruleIconOf } from "./rules-model.mts";
import { AddRuleForm } from "./AddRuleForm.tsx";

type PermissionRulesSheetProps = {
  readonly client: WorkspaceClient;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  // 이 대화의 "항상 허용" 모두 해제 (SDK는 하나씩 빼지 못함, CH-17)
  readonly onClearSession: (() => void) | undefined;
};

const RULES_KEY = ["permissions", "rules"] as const;

// 규칙 행 (목업 14-12 RuleRow): 도구 아이콘 + 규칙 원문(mono) + 해제(머무름·포커스 때)
const RuleRow: React.FC<{ readonly rule: string; readonly onRemove: (() => void) | null }> = ({ rule, onRemove }) => (
  <li data-component="RuleRow" className="group flex h-tree-row items-center gap-2 rounded-md px-2 hover:bg-hover">
    <Icon concept={ruleIconOf(rule)} size={12} className="shrink-0 text-fg-secondary" />
    <span className="min-w-0 flex-1 truncate font-mono text-callout">{rule}</span>
    {onRemove && (
      <Button
        variant="plain"
        size="sm"
        aria-label={`${rule} 해제`}
        onClick={onRemove}
        className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
      >
        해제
      </Button>
    )}
  </li>
);

// 출처 그룹: 머리(출처 · 파일 경로 · Git 추적) + 규칙 행
const RuleGroupView: React.FC<{
  readonly group: RuleGroup;
  // 이 대화 규칙은 하나씩 빼지 못해 없음
  readonly onRemove: ((rule: string) => void) | null;
  readonly sessionAction: React.ReactNode;
}> = ({ group, onRemove, sessionAction }) => (
  <section data-component="RuleGroup" data-source={group.key} className="flex flex-col gap-px">
    <header className="flex h-tree-row items-center gap-2 px-2 text-caption text-fg-secondary">
      <span className="font-semibold">{group.title}</span>
      {group.path ? (
        <span className="min-w-0 truncate font-mono text-fg-tertiary">{group.path}</span>
      ) : (
        <span className="text-fg-tertiary">대화가 끝나면 사라짐</span>
      )}
      <span className="flex-1" />
      {group.tracked && (
        <Badge tone="warning" title="Git에 추적되는 팀 공유 파일">
          <Icon concept="git" size={12} />
          Git 추적
        </Badge>
      )}
      {group.key === "session" && sessionAction}
    </header>
    {group.unreadable ? (
      <p className="px-2 text-callout text-danger">
        JSON을 읽을 수 없어 규칙을 보이지 않습니다. 파일을 고친 뒤 다시 여세요.
      </p>
    ) : (
      <ul className="flex flex-col">
        {group.rules.map((rule) => (
          <RuleRow key={rule} rule={rule} onRemove={onRemove && (() => onRemove(rule))} />
        ))}
      </ul>
    )}
  </section>
);

/**
 * 권한 규칙 시트 (목업 14-12): 허용·확인·거부 규칙을 출처별로 보고 하나씩 해제
 * 해제는 되돌릴 수 있어 확인 없이 바로 — 아래 "해제됨 · 되돌리기" 한 줄. 추가도 같은 줄로 되돌림
 */
export const PermissionRulesSheet: React.FC<PermissionRulesSheetProps> = ({
  client,
  open,
  onOpenChange,
  onClearSession,
}) => {
  const [kind, setKind] = useState<RuleKind>("allow");
  // 마지막으로 바꾼 규칙 (되돌리기는 반대 동작)
  const [lastChange, setLastChange] = useState<RuleEdit | null>(null);
  // 규칙 추가 폼 열림
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  // 열 때마다 다시 읽음 (CLI·편집기에서 파일을 바꿨을 수 있음)
  const files = useQuery({
    queryKey: RULES_KEY,
    queryFn: async () => {
      const result = await client.request("permissions.list", {});
      return result.ok ? result.value : Promise.reject(new Error(result.error.message));
    },
    enabled: open,
    refetchOnMount: "always",
  });
  const sessionRules = useChatStore((state) => state.sessionRules);
  const running = useChatStore((state) => state.running);
  const lists = (files.data ?? []).map((file) => file.rules);
  const counts = (target: RuleKind): number =>
    countRules(lists, target) + (target === "allow" ? sessionRules.length : 0);
  const groups = ruleGroupsOf(files.data ?? [], sessionRules, kind);
  const projectTracked = groups.some((group) => group.key === "project" && group.tracked);

  const edit = async (change: RuleEdit): Promise<boolean> => {
    const result = await client.request("permissions.edit", change);
    setError(result.ok ? null : failureMessage("규칙을 바꾸지 못했습니다.", result.error));
    await queryClient.invalidateQueries({ queryKey: RULES_KEY });
    return result.ok;
  };
  const remove = (source: RuleSource, rule: string): void => {
    const change: RuleEdit = { source, kind, rule, op: "remove" };
    void edit(change).then((done) => done && setLastChange(change));
  };
  const add = async (source: RuleSource, rule: string): Promise<boolean> => {
    const change: RuleEdit = { source, kind, rule, op: "add" };
    const done = await edit(change);
    done && setLastChange(change);
    done && setAdding(false);
    return done;
  };
  // 이 대화 규칙은 하나씩 빼지 못함
  const removerOf = (key: RuleGroup["key"]): ((rule: string) => void) | null =>
    key === "session" ? null : (rule) => remove(key, rule);
  const undo = (): void => {
    lastChange &&
      void edit({ ...lastChange, op: lastChange.op === "add" ? "remove" : "add" }).then(
        (done) => done && setLastChange(null),
      );
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        next || setLastChange(null);
        next || setAdding(false);
      }}
      title="권한 규칙"
      description="도구를 묻지 않고 허용하거나, 늘 확인하거나, 거부하는 규칙입니다. 해제하면 다음부터 다시 승인을 묻습니다."
      actions={
        <>
          {/* 왼쪽 끝 (목업 14-12): 완료와 무게를 나눔 */}
          <Button variant="plain" className="mr-auto" disabled={adding} onClick={() => setAdding(true)}>
            규칙 추가…
          </Button>
          <Button variant="primary" onClick={() => onOpenChange(false)}>
            완료
          </Button>
        </>
      }
    >
      <div data-component="PermissionRulesSheet" className="flex flex-col gap-stack-md">
        <Segmented
          size="md"
          label="규칙 종류"
          value={kind}
          onValueChange={setKind}
          className="self-start"
          options={RULE_KINDS.map((value) => ({
            value,
            label: (
              <span>
                {RULE_KIND_LABEL[value]} <span className="numeric">{counts(value)}</span>
              </span>
            ),
          }))}
        />
        {adding && <AddRuleForm kind={kind} files={files.data ?? []} onAdd={add} onCancel={() => setAdding(false)} />}
        {files.isError ? (
          <InlineError
            component="PermissionRulesError"
            message="규칙 파일을 읽지 못했습니다."
            detail={files.error.message}
            onRetry={() => void files.refetch()}
            retrying={files.isFetching}
          />
        ) : groups.length === 0 ? (
          <p className="px-2 text-callout text-fg-tertiary">
            {files.isPending ? "불러오는 중…" : `‘${RULE_KIND_LABEL[kind]}’ 규칙이 없습니다.`}
          </p>
        ) : (
          <div className="flex flex-col gap-stack-sm">
            {groups.map((group) => (
              <RuleGroupView
                key={group.key}
                group={group}
                onRemove={removerOf(group.key)}
                sessionAction={
                  onClearSession && (
                    // 해제는 같은 대화를 다시 시작하므로 응답 중에는 막음
                    <Button variant="plain" size="sm" disabled={running} onClick={onClearSession}>
                      {running ? "응답이 끝난 뒤 해제" : "모두 해제"}
                    </Button>
                  )
                }
              />
            ))}
          </div>
        )}
        {projectTracked && (
          <p className="flex items-start gap-2 text-caption text-fg-secondary">
            <Icon concept="info" size={12} className="mt-px shrink-0" />
            <span>
              프로젝트 규칙을 해제하면 <span className="font-mono">.claude/settings.json</span>이 바뀌어 Git 변경으로
              표시됩니다.
            </span>
          </p>
        )}
        {error && (
          <p role="alert" className="text-callout text-danger">
            {error}
          </p>
        )}
        {lastChange && (
          <p
            role="status"
            data-component="RuleChanged"
            className="flex h-control-md items-center gap-2 text-callout text-fg-secondary"
          >
            <span className="min-w-0 truncate">
              <span className="font-mono text-fg">{lastChange.rule}</span>{" "}
              {lastChange.op === "add" ? `${RULE_KIND_LABEL[lastChange.kind]}에 추가됨` : "해제됨"}
            </span>
            <Button variant="plain" size="sm" onClick={undo}>
              되돌리기
            </Button>
          </p>
        )}
      </div>
    </Sheet>
  );
};
