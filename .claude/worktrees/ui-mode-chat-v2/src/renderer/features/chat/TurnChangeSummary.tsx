import { useQuery } from "@tanstack/react-query";
import { moveListFocus } from "../../lib/list-keys.mts";
import { PathText } from "../../components/ui/PathText.tsx";
import { useState } from "react";
import type { ProjectPath, TurnId } from "#shared/domain/brand.mts";
import { AlertDialog } from "../../components/ui/AlertDialog.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Icon } from "../../theme/icons.tsx";
import { isHtmlPath } from "#shared/domain/html-preview.mts";
import { OpenInBrowserButton } from "./OpenInBrowserButton.tsx";
import { totalsOf, useTurnActions, visibleRows } from "./turn-actions.mts";
import { useChatStore } from "../../stores/chat.mts";
import { useCachedGitStatus } from "../../queries/fs.mts";
import { OtherChangesNote } from "./OtherChangesNote.tsx";
import { startTurnReview, useTurnReview } from "../../stores/turn-review.mts";
import { cn } from "../../lib/cn.mts";
import { type GitBadge, buildGitIndex } from "../explorer/tree-model.mts";
import { GitStatusBadge } from "../git/GitStatusBadge.tsx";
import { Tooltip } from "../../components/ui/Tooltip.tsx";
import { buildExplainRequest } from "#shared/domain/skill-retention.mts";

const fileName = (path: string): string => path.split("/").at(-1) ?? path;
const dirName = (path: string): string => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");

// 상태 배지 (DS 3.6: 색과 모양을 함께, 뜻은 툴팁·읽기 프로그램 이름)
// 지금 바뀐 것이 없으면(커밋함·되돌림) 표시 없음
const TurnFileBadge: React.FC<{ readonly badge: GitBadge | undefined }> = ({ badge }) =>
  badge ? <GitStatusBadge badge={badge} component="TurnFileBadge" /> : null;

/**
 * 턴 변경 요약 카드 (M4-06, DS 11.20, CH-12): 이 턴에서 성공한 Edit·Write 파일만
 * 행 클릭 → 검토 패널 diff, [모두 검토] [변경 설명] [모두 stage] [이 턴 되돌리기](R3)
 * [변경 설명](EX-01)은 커밋 뒤에도 남음
 * 이 턴 파일을 다 커밋하면 할 일이 없는 버튼(검토·stage·되돌리기)을 숨김 (UX-AUDIT G3)
 * 커밋 상태 문구는 쓰지 않음: 커밋·푸시·PR 정보는 Git 패널에서만
 */
export const TurnChangeSummary: React.FC<{ readonly turnId: TurnId; readonly paths: readonly ProjectPath[] }> = ({
  turnId,
  paths,
}) => {
  const actions = useTurnActions();
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState<"staged" | "reverted" | null>(null);
  const stats = useQuery({
    queryKey: ["git", "turnStat", turnId, ...paths],
    enabled: actions !== null,
    queryFn: () => actions?.loadStat(paths) ?? Promise.resolve([]),
  });
  // 통계가 없는 파일(되돌려져 변경 없음 등)도 목록에는 둠
  const rows = paths.map(
    (path) => stats.data?.find((stat) => stat.path === path) ?? { path, added: 0, deleted: 0, binary: false },
  );
  // 저장소가 아니거나 통계를 못 받으면 줄 수를 모름: 0으로 보이면 "바뀐 것 없음"으로 읽힘 (P5)
  const repo = actions?.repo ?? true;
  // 같은 안내가 턴마다 반복되면 소음: 최근 턴의 요약에만
  const latest = useChatStore((state) => state.turns.at(-1)?.id === turnId);
  const counted = repo && Array.isArray(stats.data);
  const totals = totalsOf(rows);
  // 파일마다 지금 Git 상태 글자 (목업 05·14 "+9 −1 M"): 새로 만든 파일과 고친 파일을 한눈에, Git 패널·탐색기와 같은 글자·색
  // 차례 검토 (목업 14-04): 고른 파일부터 검토 패널에서 "n / m"으로 이어 봄 — 보고 있는 행은 선택 배경
  const reviewing = useTurnReview((state) =>
    state.review?.turnId === turnId ? (state.review.paths[state.review.index] ?? null) : null,
  );
  const status = useCachedGitStatus().data;
  const badges = repo ? buildGitIndex(status?.files ?? []).badge : new Map<ProjectPath, GitBadge>();
  // 이 턴 파일 중 아직 커밋 안 된 것: [커밋…] 노출을 가름
  const dirty = new Set(paths.filter((path) => badges.has(path)));
  const committed = repo && status !== undefined && dirty.size === 0;
  // 다 커밋함: 성공한 편집만 담으므로 지금 바뀐 것이 없으면 커밋됐거나 밖에서 되돌린 것 — 어느 쪽이든 stage·되돌릴 것이 없음
  // (커밋한 새 파일에 [이 턴 되돌리기]를 누르면 "새 파일은 삭제됩니다" 경고가 떠 혼란스러웠음)
  const settled = committed && done !== "reverted";
  // 행은 그대로 검토 패널로: 커밋한 파일은 "변경 없음", 없는 파일은 그 이유를 보여 줌
  const review = (index: number): void =>
    actions
      ? startTurnReview({
          turnId,
          paths,
          index,
          open: (path) => (repo ? actions.review(path) : actions.open(path)),
        })
      : undefined;
  // [커밋…]: 이 턴의 커밋 안 된 파일을 stage하고 Git 패널 커밋 입력으로 (stage 여부와 상관없이)
  const commitTurn = (): void =>
    void (dirty.size > 0 && actions ? actions.stageAll([...dirty]) : Promise.resolve()).then(() => actions?.commit());
  const [expanded, setExpanded] = useState(false);
  const { shown, hidden } = visibleRows(rows, expanded);
  // [변경 설명] (EX-01): 같은 대화로 고정 요청, 응답 중에는 비활성
  const running = useChatStore((state) => state.running);
  const explain = actions?.sendMessage;
  const requestExplain = (): void =>
    explain?.(
      buildExplainRequest(
        rows.map((row) => ({
          path: row.path,
          added: counted && !row.binary ? row.added : null,
          deleted: counted && !row.binary ? row.deleted : null,
        })),
      ),
    );
  const gitActions = repo && !settled;
  const collapsible = expanded || hidden > 0;
  return actions ? (
    <section
      data-component="TurnChangeSummary"
      aria-label="이 턴의 변경"
      // ↑↓·Home/End: 파일 행 사이 (앱 목록 공통 키, lib/list-keys)
      onKeyDown={(event) => moveListFocus(event, "[data-list-row]")}
      className="flex flex-col gap-2 rounded-lg border border-separator bg-surface-raised p-inset-card"
    >
      <header className="flex items-center gap-2 text-callout">
        <Icon concept="diff" size={12} className="text-fg-secondary" />
        <span className="font-semibold text-fg">이 턴에서 파일 {paths.length}개 변경</span>
        {counted && (
          <>
            {/* 0인 쪽은 생략 (git --shortstat처럼, 도구 카드 diff와 같은 규칙) */}
            {totals.added > 0 && <span className="text-git-added numeric">+{totals.added}</span>}
            {totals.deleted > 0 && <span className="text-git-deleted numeric">−{totals.deleted}</span>}
          </>
        )}
        {done && (
          <span className="ml-auto text-caption text-fg-secondary">
            {done === "staged" ? "모두 stage함" : "되돌림"}
          </span>
        )}
      </header>
      {/* 명령 등으로 바뀐 파일 (목업 14-03): 되돌리기 대상이 아님을 헤더 바로 아래에 */}
      <OtherChangesNote turnId={turnId} touched={paths} />
      <ul className="flex flex-col">
        {shown.map((row) => (
          <li key={row.path} className="flex items-center gap-1">
            <button
              type="button"
              data-list-row
              aria-current={row.path === reviewing || undefined}
              onClick={() => review(paths.indexOf(row.path))}
              className={cn(
                "flex h-control-md min-w-0 flex-1 items-center gap-2 rounded-md px-1 text-left text-callout hover:bg-hover",
                // 검토 패널에 보이는 파일 (목업 14-04: 대화와 검토 패널의 연결)
                row.path === reviewing && "bg-accent-subtle hover:bg-accent-subtle",
              )}
            >
              <span className="truncate text-fg">{fileName(row.path)}</span>
              {/* 좁은 대화(< 440px)에서는 숨김 (theme.css chat-area) */}
              <span data-change-dir className="flex min-w-0 flex-1">
                <PathText path={dirName(row.path)} className="min-w-0 text-caption text-fg-tertiary" />
              </span>
              {!counted ? null : row.binary ? (
                <span className="text-caption text-fg-tertiary">바이너리</span>
              ) : (
                <span className="flex gap-1 text-caption numeric">
                  {row.added > 0 && <span className="text-git-added">+{row.added}</span>}
                  {row.deleted > 0 && <span className="text-git-deleted">−{row.deleted}</span>}
                </span>
              )}
              <TurnFileBadge badge={badges.get(row.path)} />
            </button>
            {isHtmlPath(row.path) && <OpenInBrowserButton target={row.path} name={fileName(row.path)} />}
          </li>
        ))}
      </ul>
      {/* 파일이 많으면 앞부분만 (DS 11.20 점진적 공개) */}
      {collapsible && (
        <button
          type="button"
          data-list-row
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="-mt-1 flex h-control-sm items-center gap-1 self-start rounded-md px-1 text-callout text-fg-secondary hover:bg-hover hover:text-fg"
        >
          <Icon concept="expand" size={12} className={expanded ? "-rotate-90" : "rotate-90"} />
          {expanded ? "접기" : `파일 ${hidden}개 더 보기`}
        </button>
      )}
      {/* 비교·stage·되돌리기는 모두 Git 기준: 저장소가 아니면 누르면 실패할 버튼 대신 이유 */}
      {!repo && latest && (
        <p data-component="NoRepoNote" className="text-caption text-fg-secondary">
          Git 저장소가 아니라 변경 비교·stage·되돌리기를 할 수 없습니다. 파일을 누르면 엽니다.
        </p>
      )}
      {/* 커밋한 뒤에는 stage·되돌리기가 할 일이 아님 (되돌리면 "새 파일 삭제" 경고로 혼란) */}
      <div className={gitActions || explain ? "flex items-center gap-2" : "hidden"}>
        {gitActions && (
          <Button size="sm" variant="secondary" onClick={() => review(0)}>
            모두 검토
          </Button>
        )}
        {explain && (
          <Tooltip label={running ? "응답이 끝나면 요청할 수 있습니다" : "이 턴의 변경을 같은 대화에서 설명받기"}>
            <Button size="sm" variant="plain" disabled={running} focusableWhenDisabled onClick={requestExplain}>
              <Icon concept="explainChange" size={12} />
              변경 설명
            </Button>
          </Tooltip>
        )}
        {gitActions && done !== "staged" && (
          <Button
            size="sm"
            variant="secondary"
            disabled={done !== null}
            onClick={() => void actions.stageAll(paths).then(() => setDone("staged"))}
          >
            <Icon concept="stage" size={12} />
            모두 stage
          </Button>
        )}
        {/* 커밋 메시지로 (말줄임표 = 입력이 더 필요함, HIG): stage 여부와 상관없이, 다 커밋했으면 없음 */}
        {gitActions && done !== "reverted" && !committed && (
          <Button size="sm" variant="secondary" onClick={commitTurn}>
            <Icon concept="commit" size={12} />
            커밋…
          </Button>
        )}
        <span className="flex-1" />
        {gitActions && (
          <Button
            size="sm"
            variant="destructivePlain"
            disabled={done === "reverted"}
            onClick={() => setConfirming(true)}
          >
            <Icon concept="discard" size={12} />이 턴 되돌리기
          </Button>
        )}
      </div>
      {/* R3: 되돌릴 수 없음, 기본 포커스 취소 */}
      <AlertDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`이 턴에서 바뀐 파일 ${paths.length}개를 되돌릴까요?`}
        description={`마지막 커밋·stage 상태로 되돌릴 파일: ${paths.join(", ")}. 이 턴 전에 있던 커밋 안 된 변경도 함께 사라지고, 새 파일은 삭제됩니다. 이 작업은 되돌릴 수 없습니다.`}
        confirmLabel="되돌리기"
        destructive
        onConfirm={() =>
          void actions
            .revert(paths)
            .then(() => setDone("reverted"))
            .then(() => stats.refetch())
        }
      />
    </section>
  ) : null;
};
