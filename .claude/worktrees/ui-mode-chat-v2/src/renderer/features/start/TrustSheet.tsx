import { useRef } from "react";
import { Button } from "../../components/ui/Button.tsx";
import { Disclosure } from "../../components/ui/Disclosure.tsx";
import { Sheet } from "../../components/ui/Sheet.tsx";
import {
  type TrustReport,
  type TrustRisk,
  allowRuleRisk,
  hookKey,
  mcpKey,
  permissionsRisk,
  ruleKey,
  trustChangesOf,
} from "#shared/domain/trust.mts";
import { Badge } from "../../components/ui/Badge.tsx";
import { projectNameOf } from "./start-model.mts";

type TrustSheetProps = {
  readonly root: string;
  readonly report: TrustReport;
  // 전에 신뢰한 뒤 설정이 바뀌어 다시 묻는 경우 그때의 항목 키 (목업 01-11), 첫 확인이면 null
  readonly previous?: readonly string[] | null;
  readonly onAccept: () => void;
  readonly onReject: () => void;
};

// 위험 캡슐 색 (목업 01-11): 권한을 넓히지 않음 중립 · 명령 실행·특정 허용 warning · 무엇이든·파괴적 허용 danger
const RISK_TONE: Readonly<Record<TrustRisk, "neutral" | "warning" | "danger">> = {
  neutral: "neutral",
  warning: "warning",
  danger: "danger",
};

// 항목 머리글: 종류 · 개수 · 파일 · 위험 캡슐 (색과 글을 함께 — 색만으로 위험을 알리지 않음)
const ItemSummary: React.FC<{
  readonly title: string;
  readonly file: string;
  readonly risk: string;
  readonly level: TrustRisk;
  // 지난번 신뢰한 뒤 새로 생긴 줄이 있음 (목업 01-11)
  readonly changed?: boolean;
}> = ({ title, file, risk, level, changed = false }) => (
  <span className="flex flex-1 items-center gap-stack-sm">
    <span className="font-medium">{title}</span>
    <span className="font-mono text-caption text-fg-tertiary">{file}</span>
    <span className="ml-auto flex items-center gap-2">
      {changed && (
        <Badge data-component="TrustChanged" tone="info">
          지난번 이후 변경
        </Badge>
      )}
      {risk && (
        <Badge data-risk={level} tone={RISK_TONE[level]}>
          {risk}
        </Badge>
      )}
    </span>
  </span>
);

// 새로 생긴 줄 표시 (색과 글을 함께)
const NewMark: React.FC<{ readonly shown: boolean }> = ({ shown }) =>
  shown ? <span className="text-caption text-info"> · 새로 추가</span> : null;

const Code: React.FC<{ readonly children: React.ReactNode }> = ({ children }) => (
  <code className="font-mono text-code text-fg">{children}</code>
);

/**
 * 신뢰 확인 시트 (WS-03, 목업 TrustSheet): 발견된 항목만, hooks → MCP → 권한 규칙 → 읽을 수 없는 파일 순
 * 기본 포커스와 Esc는 "열지 않기"
 */
export const TrustSheet: React.FC<TrustSheetProps> = ({ root, report, previous = null, onAccept, onReject }) => {
  // 기본 포커스는 "열지 않기" (Enter 한 번으로 신뢰되지 않게, R3와 같은 원칙)
  const rejectRef = useRef<HTMLButtonElement>(null);
  // 재확인 (목업 01-11): 바뀐 묶음만 펼치고 새 줄을 표시 — 같은 시트를 다시 보면 무엇이 생겼는지 몰라 그냥 신뢰하게 됨
  const changes = previous ? trustChangesOf(previous, report) : null;
  const isNew = (key: string): boolean => changes?.added.has(key) ?? false;
  const hooksChanged = report.hooks.some((hook) => hook.commands.some((command) => isNew(hookKey(hook, command))));
  const mcpChanged = report.mcpServers.some((server) => isNew(mcpKey(server)));
  const rulesChanged = (rule: TrustReport["permissions"][number]): boolean =>
    rule.allow.some((item) => isNew(ruleKey(rule.file, "allow", item))) ||
    rule.deny.some((item) => isNew(ruleKey(rule.file, "deny", item)));
  return (
    <Sheet
      open
      initialFocus={rejectRef}
      onOpenChange={(open) => open || onReject()}
      title={
        changes
          ? `${projectNameOf(root)} 프로젝트 설정이 바뀌었습니다`
          : `${projectNameOf(root)} 프로젝트를 신뢰하나요?`
      }
      description={
        changes
          ? "지난번 신뢰한 뒤 바뀐 항목만 펼쳐 두었습니다. 새로 생긴 것을 확인한 뒤 다시 여세요."
          : "이 프로젝트의 설정은 Claude가 실행될 때 확인 없이 명령을 실행합니다. 아래 항목을 확인한 뒤 여세요."
      }
      actions={
        <>
          <Button ref={rejectRef} onClick={onReject}>
            열지 않기
          </Button>
          <Button variant="primary" onClick={onAccept}>
            신뢰하고 열기
          </Button>
        </>
      }
    >
      <div data-component="TrustItemList" className="flex flex-col gap-stack-sm text-body">
        <p className="font-mono text-caption break-all text-fg-secondary">{root}</p>
        {report.hooks.length > 0 && (
          <Disclosure
            // 재확인이면 바뀐 묶음만 펼침 (목업 01-11 "변경 없는 항목은 접힌 채")
            defaultOpen={changes ? hooksChanged : true}
            summary={
              <ItemSummary
                title={`Hooks ${report.hooks.length}개`}
                file=".claude/settings*.json"
                risk="명령 실행"
                level="warning"
                changed={hooksChanged}
              />
            }
          >
            <ul className="flex flex-col gap-stack-xs py-2 pl-6">
              {report.hooks.map((hook, index) => (
                <li key={`${hook.file}-${hook.event}-${index}`} className="flex flex-col">
                  <span className="text-caption text-fg-secondary">
                    {hook.event}
                    {hook.matcher ? ` · ${hook.matcher}` : ""}
                  </span>
                  {hook.commands.map((command) => (
                    <span key={command} data-new={isNew(hookKey(hook, command)) || undefined}>
                      <Code>{command}</Code>
                      <NewMark shown={isNew(hookKey(hook, command))} />
                    </span>
                  ))}
                </li>
              ))}
            </ul>
          </Disclosure>
        )}
        {report.mcpServers.length > 0 && (
          <Disclosure
            defaultOpen={changes ? mcpChanged : true}
            summary={
              <ItemSummary
                title={`MCP 서버 ${report.mcpServers.length}개`}
                file=".mcp.json"
                risk="프로세스 실행"
                level="warning"
                changed={mcpChanged}
              />
            }
          >
            <ul className="flex flex-col gap-stack-xs py-2 pl-6">
              {report.mcpServers.map((server) => (
                <li key={server.name} data-new={isNew(mcpKey(server)) || undefined}>
                  <span className="font-medium">{server.name}</span> — <Code>{server.command}</Code>
                  <NewMark shown={isNew(mcpKey(server))} />
                </li>
              ))}
            </ul>
          </Disclosure>
        )}
        {report.permissions.map((rule) => (
          <Disclosure
            key={rule.file}
            // 무엇이든·파괴적 명령을 확인 없이 허용하면 펼친 채 (접힌 줄 안에 숨지 않게, 목업 01-04)
            defaultOpen={permissionsRisk(rule.allow) === "danger" || rulesChanged(rule)}
            summary={
              <ItemSummary
                title="권한 규칙"
                file={rule.file}
                level={permissionsRisk(rule.allow)}
                changed={rulesChanged(rule)}
                // 위험하면 무엇이 위험한지, 아니면 아래 목록과 같은 말(허용·거부), 0인 쪽은 생략
                risk={
                  permissionsRisk(rule.allow) === "danger"
                    ? "확인 없이 위험한 명령 실행"
                    : [
                        ...(rule.allow.length > 0 ? [`허용 ${rule.allow.length}`] : []),
                        ...(rule.deny.length > 0 ? [`거부 ${rule.deny.length}`] : []),
                      ].join(" · ")
                }
              />
            }
          >
            <ul className="flex flex-col gap-stack-xs py-2 pl-6">
              {rule.allow.map((item) => (
                <li
                  key={`a-${item}`}
                  data-risk={allowRuleRisk(item)}
                  className={allowRuleRisk(item) === "danger" ? "text-danger" : undefined}
                >
                  허용 <Code>{item}</Code>
                  {allowRuleRisk(item) === "danger" && <span className="text-caption"> · 묻지 않고 실행</span>}
                  <NewMark shown={isNew(ruleKey(rule.file, "allow", item))} />
                </li>
              ))}
              {rule.deny.map((item) => (
                <li key={`d-${item}`}>
                  거부 <Code>{item}</Code>
                  <NewMark shown={isNew(ruleKey(rule.file, "deny", item))} />
                </li>
              ))}
            </ul>
          </Disclosure>
        ))}
        {report.unreadable.map((file) => (
          <p key={file} className="text-callout text-danger">
            {file} 파일을 읽을 수 없습니다. JSON 형식을 확인하세요. 내용을 판단할 수 없어 신뢰 확인이 필요합니다.
          </p>
        ))}
        {changes && changes.removed.length > 0 && (
          <p data-component="TrustRemoved" className="text-caption text-fg-tertiary">
            지난번 뒤 없어진 항목: {changes.removed.join(", ")}
          </p>
        )}
        <p className="text-caption text-fg-secondary">
          이 폴더를 신뢰된 프로젝트로 기억합니다. 위 설정 파일이 바뀌면 다시 확인합니다.
        </p>
      </div>
    </Sheet>
  );
};
