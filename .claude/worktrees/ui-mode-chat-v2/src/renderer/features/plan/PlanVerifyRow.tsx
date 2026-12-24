import { useState } from "react";
import { FINISH_STEP_TEXT, type Plan, checkCandidatesOf, checkFixRequestOf } from "#shared/domain/plan.mts";
import { Button } from "../../components/ui/Button.tsx";
import { Checkbox } from "../../components/ui/Checkbox.tsx";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "../../components/ui/Menu.tsx";
import { cn } from "../../lib/cn.mts";
import { useNow } from "../../lib/use-now.mts";
import { type WorkspaceClient, useTaskGitState } from "../../queries/fs.mts";
import { useChatStore } from "../../stores/chat.mts";
import { saveRepoSettings, useRepoSettings } from "../../stores/repo-settings.mts";
import { useScope } from "../../stores/scope.mts";
import { useChatTabs } from "../chat-tabs/chat-tabs.mts";
import { openSettings } from "../settings/open-settings.mts";
import { commandToAdd } from "../settings/settings-model.mts";
import {
  CHECK_TONE_CLASS,
  type CheckLineState,
  attachedChatsOf,
  checkCommandsOf,
  checkRowOf,
  fixStepOf,
  sendCheckFix,
} from "./plan-checks.mts";

export type PlanVerifyRowProps = {
  readonly plan: Plan;
  readonly planKey: string;
  readonly update: (change: (plan: Plan) => Plan) => void;
  readonly client: WorkspaceClient;
  // 지금 돌리는 명령 (Git 패널 [로컬 검증]과 같이 씀, 쉬는 중이면 null)
  readonly checking: readonly string[] | null;
  readonly onRunChecks: () => void;
  readonly onError: (message: string) => void;
};

const STATE_TEXT: Record<CheckLineState, string> = {
  running: "text-info",
  passed: "text-success",
  failed: "text-danger",
  stale: "text-fg-tertiary",
};

const inputClass =
  "h-control-sm min-w-0 flex-1 rounded-md border border-separator-strong bg-surface px-4 font-mono text-code text-fg outline-none focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-solid";

/**
 * 마무리 검증 행 (목업 24-09): 검사는 Host가 직접 돌림, 명령마다 실행 중·통과·실패·변경 전 결과
 */
export const PlanVerifyRow: React.FC<PlanVerifyRowProps> = ({
  plan,
  planKey,
  update,
  client,
  checking,
  onRunChecks,
  onError,
}) => {
  const settings = useRepoSettings((state) => state.settings);
  // Claude가 일하는 동안은 파일이 바뀔 때마다 git을 돌리지 않음 (끝나면 한 번)
  const chatRunning = useChatStore((state) => state.running);
  const { facts } = useTaskGitState(client, null, !chatRunning);
  const now = useNow();
  const scope = useScope();
  const tabs = useChatTabs();
  const [shown, setShown] = useState<ReadonlySet<number>>(new Set());
  const [adding, setAdding] = useState(false);
  const commands = checkCommandsOf(settings.checkCommands, plan.extraChecks);
  // 지문을 아직 못 받았으면 검사 때 것으로 (불러오는 동안 "변경 전 결과"로 깜빡이지 않게)
  const tree = facts ? facts.tree : (plan.checks?.tree ?? null);
  const row = checkRowOf(plan.checks, tree, checking, now);
  const toggle = (index: number): void =>
    setShown((current) => new Set(current.has(index) ? [...current].filter((i) => i !== index) : [...current, index]));
  const fix = (index: number, target: { readonly step: string } | { readonly tab: string }): void => {
    const result = plan.checks?.results[index];
    result &&
      void sendCheckFix(scope, planKey, target, checkFixRequestOf(result)).then(
        (sent) => sent || onError("Claude 연결을 기다리는 중입니다."),
      );
  };
  const newChat = fixStepOf(plan);
  const attached = attachedChatsOf(plan, tabs.ids);

  return (
    <div data-component="PlanVerifyRow" className="flex items-start gap-3 px-inset-panel py-1">
      <span className="flex h-control-sm w-10 shrink-0 items-center text-caption font-medium text-fg-secondary">
        {FINISH_STEP_TEXT.verify}
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-h-control-sm items-center gap-3">
          <span className={cn("min-w-0 flex-1 truncate text-caption numeric", CHECK_TONE_CLASS[row.tone])}>
            {row.summary}
          </span>
          {commands.length > 0 && (
            <Button size="sm" variant="plain" disabled={checking !== null} onClick={onRunChecks}>
              {checking ? "실행 중" : plan.checks ? "검사 다시 돌리기" : "검사 돌리기"}
            </Button>
          )}
        </div>
        {row.lines.length > 0 && (
          <ul aria-label="검사 명령" className="flex flex-col">
            {row.lines.map((line, index) => (
              <li key={`${index}:${line.command}`} className="flex flex-col">
                <div className="flex min-h-control-sm items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-mono text-code text-fg-secondary">{line.command}</span>
                  <span className={cn("shrink-0 text-caption", STATE_TEXT[line.state])}>{line.text}</span>
                  {line.state === "failed" && (
                    <Menu>
                      <MenuTrigger className="flex h-control-sm shrink-0 items-center rounded-md bg-accent-fill px-4 text-caption font-medium text-on-accent hover:bg-accent-fill-hover">
                        Claude에게 고치게 하기
                      </MenuTrigger>
                      <MenuContent align="end">
                        <MenuItem onClick={() => fix(index, { step: newChat.step })}>
                          새 채팅 · {newChat.label}에 붙임
                        </MenuItem>
                        {attached.map((chat) => (
                          <MenuItem key={chat.tab} onClick={() => fix(index, { tab: chat.tab })}>
                            {chat.label}
                          </MenuItem>
                        ))}
                      </MenuContent>
                    </Menu>
                  )}
                  {line.tail !== null && (
                    <Button size="sm" variant="plain" aria-expanded={shown.has(index)} onClick={() => toggle(index)}>
                      {shown.has(index) ? "출력 접기" : "출력 보기"}
                    </Button>
                  )}
                </div>
                {line.tail !== null && shown.has(index) && (
                  <pre className="mb-1 max-h-(--output-max-h) overflow-auto rounded-md border border-separator bg-surface p-2 font-mono text-code whitespace-pre-wrap text-fg-secondary">
                    {line.tail || "출력 없음"}
                  </pre>
                )}
              </li>
            ))}
          </ul>
        )}
        {settings.checkCommands.length === 0 && checking === null && (
          <CheckSetup candidates={checkCandidatesOf(facts?.scripts ?? [])} />
        )}
        <div>
          {adding ? (
            <ExtraChecks
              configured={settings.checkCommands}
              extra={plan.extraChecks}
              onChange={(extraChecks) => update((current) => ({ ...current, extraChecks: [...extraChecks] }))}
              onDone={() => setAdding(false)}
            />
          ) : (
            <Button size="sm" variant="plain" className="text-fg-tertiary" onClick={() => setAdding(true)}>
              이 계획에만 검사 더하기
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};

// 검사 명령이 없을 때: package.json 후보를 골라 저장소 설정에 (설정 창은 package.json을 못 읽음)
const CheckSetup: React.FC<{ readonly candidates: readonly string[] }> = ({ candidates }) => {
  // 손대기 전(null)은 모두 고른 채로 (후보는 지문 조회 뒤 늦게 올 수 있음)
  const [picked, setPicked] = useState<readonly string[] | null>(null);
  const chosen = picked ?? candidates;
  return candidates.length === 0 ? (
    <Button size="sm" variant="plain" className="self-start text-accent" onClick={() => openSettings("git")}>
      검사 명령이 없어요 · 저장소 설정에서 정하기
    </Button>
  ) : (
    <div className="flex flex-col gap-1 py-1">
      {candidates.map((command) => (
        <Checkbox
          key={command}
          checked={chosen.includes(command)}
          onCheckedChange={(checked) =>
            setPicked(checked ? [...chosen, command] : chosen.filter((item) => item !== command))
          }
        >
          <span className="font-mono text-code">{command}</span>
        </Checkbox>
      ))}
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={chosen.length === 0}
          // 후보 순서대로 저장 (고른 순서가 아니라 typecheck → test → lint)
          onClick={() => void saveRepoSettings({ checkCommands: candidates.filter((c) => chosen.includes(c)) })}
        >
          이 명령으로 정하기
        </Button>
        <Button size="sm" variant="plain" className="text-accent" onClick={() => openSettings("git")}>
          저장소 설정에서 직접 쓰기
        </Button>
      </div>
    </div>
  );
};

type ExtraChecksProps = {
  readonly configured: readonly string[];
  readonly extra: readonly string[];
  readonly onChange: (extra: readonly string[]) => void;
  readonly onDone: () => void;
};

// 이 계획에만 더한 검사 (설정 명령 뒤에 실행): 행마다 빼기, 아래 입력으로 더하기
const ExtraChecks: React.FC<ExtraChecksProps> = ({ configured, extra, onChange, onDone }) => {
  const [input, setInput] = useState("");
  // 설정 명령과 겹치거나 합쳐 10개를 넘으면 막음 (실행 목록 상한)
  const attempt = commandToAdd(input, [...configured, ...extra]);
  const add = (): void => {
    attempt.name && onChange([...extra, attempt.name]);
    attempt.name && setInput("");
  };
  return (
    <div className="flex flex-col gap-1 py-1">
      {extra.map((command) => (
        <div key={command} className="flex min-h-control-sm items-center gap-2">
          <span className="min-w-0 flex-1 truncate font-mono text-code text-fg-secondary">{command}</span>
          <Button size="sm" variant="plain" onClick={() => onChange(extra.filter((item) => item !== command))}>
            빼기
          </Button>
        </div>
      ))}
      <div className="flex items-center gap-2">
        <input
          aria-label="이 계획에만 더할 검사 명령"
          value={input}
          placeholder="예: npx playwright test"
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            const enter = event.key === "Enter" && !event.nativeEvent.isComposing;
            enter && event.preventDefault();
            enter && add();
            event.key === "Escape" && onDone();
          }}
          className={inputClass}
        />
        <Button size="sm" onClick={add} disabled={attempt.name === null}>
          더하기
        </Button>
        <Button size="sm" variant="plain" onClick={onDone}>
          닫기
        </Button>
      </div>
      {attempt.error && (
        <span role="alert" className="text-caption text-danger">
          {attempt.error}
        </span>
      )}
    </div>
  );
};
