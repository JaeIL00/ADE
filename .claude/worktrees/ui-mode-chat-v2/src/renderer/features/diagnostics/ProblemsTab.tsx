import { useState } from "react";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { useNow } from "../../lib/use-now.mts";
import type { Diagnostic } from "#shared/domain/diagnostics.mts";
import { Button } from "../../components/ui/Button.tsx";
import { EmptyState } from "../../components/ui/EmptyState.tsx";
import { cn } from "../../lib/cn.mts";
import { countDiagnostics, problemCountText, sortedProblems, useDiagnosticsStore } from "../../stores/diagnostics.mts";
import { Icon } from "../../theme/icons.tsx";
import { Tooltip } from "../../components/ui/Tooltip.tsx";
import { diagnosticAttachment } from "#shared/domain/attachment.mts";
import { StaleDiagnosticsBanner } from "./StaleDiagnosticsBanner.tsx";
import { Disclosure } from "../../components/ui/Disclosure.tsx";
import { FileIcon } from "../explorer/FileIcon.tsx";
import { isChord } from "../../lib/keys.mts";
import { moveListFocus } from "../../lib/list-keys.mts";
import { addAttachmentToChat } from "../../stores/selection-bridge.mts";
import { requestComposerRestore } from "../../stores/composer-focus.mts";
import {
  canRestart,
  clockText,
  crashedNoteOf,
  fixPromptOf,
  lastDiagnosedAt,
  problemGroupLabel,
  problemsEmptyOf,
  problemsHeaderOf,
  restartProgressOf,
  tsStatusView,
} from "./ts-model.mts";
import { Spinner } from "../../components/ui/Spinner.tsx";

// 재시작 진행 (목업 15-04): "재시작 중… 2.1초", 3초가 넘으면 무엇을 하는지 — 재시작하는 동안만 그려져 그때부터 셈
const RestartProgress: React.FC = () => {
  const [started] = useState(() => Date.now());
  const now = useNow(100);
  const progress = restartProgressOf(now - started);
  return (
    <span data-component="TsRestartProgress" className="flex min-w-0 items-center gap-1 numeric">
      {progress.text}
      {progress.detail && <span className="truncate text-fg-tertiary">· {progress.detail}</span>}
    </span>
  );
};

type ProblemsTabProps = {
  readonly onOpen: (path: ProjectPath, line: number, column: number) => void;
  readonly onRestart: () => void;
};

const ProblemRow: React.FC<{
  readonly item: Diagnostic;
  readonly stale: boolean;
  readonly onOpen: () => void;
  // Claude에게 고치게 하기 (TS-07): 입력창에 진단 첨부
  readonly onAskClaude: () => void;
}> = ({ item, stale, onOpen, onAskClaude }) => (
  // 묶음 머리의 파일 아이콘 아래로 들여씀 (목업 15-10 "그룹 chevron만큼"): 어느 파일의 행인지 줄로 보이게
  <li className="group flex items-start gap-1 pr-2 pl-(--problems-row-indent)">
    <button
      type="button"
      data-problem-row
      onClick={onOpen}
      // ⌘⏎ = Claude에게 고치게 하기 (목업 15-10 키보드, 승인·질문 카드의 ⌘⏎과 같은 "다음 단계로")
      onKeyDown={(event) => {
        const ask = isChord(event, "CmdOrCtrl+Enter");
        ask && event.preventDefault();
        ask && onAskClaude();
      }}
      className={cn(
        "flex min-w-0 flex-1 items-start gap-2 rounded-md px-4 py-1 text-left text-callout hover:bg-hover",
        stale && "opacity-50",
      )}
    >
      <Icon
        // 오류 octagon-alert · 경고 triangle-alert (DS 11.25·상태 바 TS 오류 수와 같음 — circle-x는 도구 실행 결과 실패)
        concept={item.severity === "error" ? "blocked" : "warning"}
        size={12}
        className={cn("mt-1 shrink-0", item.severity === "error" ? "text-danger" : "text-warning")}
      />
      <span className="sr-only">{item.severity === "error" ? "오류" : "경고"}</span>
      <span className="min-w-0 flex-1 text-fg">{item.message}</span>
      <span className="shrink-0 text-caption text-fg-tertiary numeric">
        {item.code !== null && `TS${item.code} · `}
        {item.startLine}:{item.startColumn}
      </span>
    </button>
    {/* 행에 올리거나 포커스하면 보임 (줄마다 상시 아이콘은 소음) */}
    <Tooltip label="Claude에게 고치게 하기">
      <button
        type="button"
        aria-label="Claude에게 고치게 하기"
        onClick={onAskClaude}
        className="hit-area relative mt-px flex size-control-sm shrink-0 items-center justify-center rounded-md text-fg-secondary opacity-0 group-hover:opacity-100 hover:bg-hover hover:text-fg focus-visible:opacity-100"
      >
        <Icon concept="aiGenerate" size={12} />
      </button>
    </Tooltip>
  </li>
);

// 문제 없음 빈 상태 (목업 15-05): 가운데 circle-check + 근거 한 줄 — 검사 전이면 중립 아이콘으로 구분
const ProblemsEmpty: React.FC<{ readonly empty: ReturnType<typeof problemsEmptyOf> }> = ({ empty }) => (
  <EmptyState
    component="ProblemsEmpty"
    role="status"
    icon={empty.checked ? "resultSuccess" : "fileCode"}
    tone={empty.checked ? "success" : "neutral"}
    title={empty.title}
    description={<span className="numeric">{empty.detail}</span>}
  />
);

/**
 * 문제 패널 (TS-02·04): 열린 파일의 오류·경고, 클릭하면 해당 위치로 이동. 재시작 중에는 흐리게
 */
export const ProblemsTab: React.FC<ProblemsTabProps> = ({ onOpen, onRestart }) => {
  const status = useDiagnosticsStore((state) => state.status);
  const files = useDiagnosticsStore((state) => state.files);
  const stale = useDiagnosticsStore((state) => state.stale);
  // 멈췄을 때 남은 진단이 언제 것인지 (목업 15-11 "14:02 기준 진단")
  const lastAt = useDiagnosticsStore((state) => lastDiagnosedAt(state.updatedAt));
  // 진단을 받은 파일 수 (빈 상태의 근거, 목업 15-05)
  const checked = useDiagnosticsStore((state) => Object.keys(state.updatedAt).length);
  const counts = countDiagnostics(files);
  const problems = sortedProblems(files);
  const view = tsStatusView(status, counts);
  const header = problemsHeaderOf(status);
  // 빈 상태(목업 15-05)가 보이는지
  const emptyShown = problems.length === 0 && status.state === "ready";
  return (
    <div data-component="ProblemsTab" className="flex min-h-0 flex-1 flex-col">
      {/* 낡은 진단 (TS-06, 목업 15-02 ③): 어느 쪽을 보고 있든 한 번의 클릭으로 복구 */}
      <StaleDiagnosticsBanner variant="problems" onRestart={onRestart} />
      {/* 보일 것이 없으면 머리 줄도 없음 (빈 바가 안내 문구를 밀어내지 않게) */}
      {(header.counts || header.restart || view?.busy) && (
        <header className="flex h-bar-md shrink-0 items-center gap-2 px-inset-panel text-caption text-fg-secondary">
          {/* 빈 상태가 결과를 말하면 머리 개수는 뺌 — "문제 없음" 두 번, 검사 전엔 빈 상태와 엇갈렸음 */}
          {header.counts && !emptyShown && <span className="numeric">{problemCountText(counts)}</span>}
          {view?.busy && <Spinner />}
          {status.state === "restarting" && <RestartProgress />}
          {header.restart && (
            <Button size="sm" variant="plain" className="ml-auto" disabled={!canRestart(status)} onClick={onRestart}>
              TS 서버 재시작
            </Button>
          )}
        </header>
      )}
      {status.state === "crashed" && (
        <p
          data-component="TsCrashedNote"
          role="alert"
          className="mx-inset-panel mb-stack-xs rounded-lg bg-danger-subtle p-inset-card text-callout text-fg"
        >
          {crashedNoteOf(status.message, "problems", lastAt === null ? null : clockText(lastAt))}
        </p>
      )}
      {status.state === "unavailable" && view && (
        <p role="status" className="mx-inset-panel mb-stack-xs text-callout text-fg-secondary">
          {view.title}
        </p>
      )}
      {problems.length === 0 ? (
        emptyShown &&
        status.state === "ready" && <ProblemsEmpty empty={problemsEmptyOf(status.server.version, checked, lastAt)} />
      ) : (
        // ↑↓·Home/End로 행 사이를 오감 (접힌 묶음의 행은 DOM에 없어 건너뜀, 목업 15-10 키보드 — 앱 목록 공통 키)
        <div
          className="min-h-0 flex-1 overflow-y-auto pb-stack-sm"
          onKeyDown={(event) => moveListFocus(event, "[data-problem-row]")}
        >
          {problems.map(({ path, diagnostics }) => (
            <section key={path} aria-label={path} data-component="ProblemGroup">
              {/* 묶음 머리 24px (목업 15-10): 펼침 · 파일 아이콘 · 이름 · 폴더(흐리게) · 개수 — 접으면 개수만 남음 */}
              <Disclosure
                defaultOpen
                triggerClassName="h-tree-row rounded-none px-inset-panel text-caption"
                summary={
                  <>
                    <FileIcon name={problemGroupLabel(path).name} isDir={false} expanded={false} />
                    <span className="shrink-0 font-semibold text-fg">{problemGroupLabel(path).name}</span>
                    <span className="min-w-0 truncate text-fg-tertiary">{problemGroupLabel(path).dir}</span>
                    <span className="ml-auto shrink-0 text-fg-tertiary numeric">{diagnostics.length}</span>
                  </>
                }
              >
                <ul>
                  {diagnostics.map((item, index) => (
                    <ProblemRow
                      key={`${item.startLine}:${item.startColumn}:${index}`}
                      item={item}
                      stale={stale.has(path)}
                      onOpen={() => onOpen(path, item.startLine, item.startColumn)}
                      onAskClaude={() => {
                        addAttachmentToChat(diagnosticAttachment(path, item, crypto.randomUUID()));
                        // 입력창이 비었으면 기본 요청을 채워 ⏎ 한 번에 (쓰던 글은 덮지 않음, 목업 15-07)
                        requestComposerRestore(fixPromptOf(item.severity));
                      }}
                    />
                  ))}
                </ul>
              </Disclosure>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};
