import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "../../components/ui/Menu.tsx";
import { cn } from "../../lib/cn.mts";
import { countDiagnostics, useDiagnosticsStore } from "../../stores/diagnostics.mts";
import { Icon } from "../../theme/icons.tsx";
import { canRestart, showsInStatusBar, tsMenuSummaryOf, tsStatusView } from "./ts-model.mts";
import { useStaleDiagnostics } from "./stale-diagnostics.mts";
import { Spinner } from "../../components/ui/Spinner.tsx";

type TsStatusItemProps = {
  readonly onRestart: () => void;
  readonly onShowProblems: () => void;
  // TS 로그 보기 (목업 15-03): 진단 서버 기록 시트
  readonly onShowLog: () => void;
};

const TONE = { normal: "", warning: "text-warning", danger: "text-danger" } as const;

/**
 * 상태 바 TS 항목 + 메뉴 (TS-03·04): 누르면 재시작·문제 패널·로그
 */
export const TsStatusItem: React.FC<TsStatusItemProps> = ({ onRestart, onShowProblems, onShowLog }) => {
  const status = useDiagnosticsStore((state) => state.status);
  const files = useDiagnosticsStore((state) => state.files);
  const counts = countDiagnostics(files);
  const view = showsInStatusBar(status) ? tsStatusView(status, counts) : null;
  // 메뉴 머리 (목업 15-03): 어느 TypeScript가 검사하는지 · 오류·경고 수 — 누를 수 없는 요약
  const summary = tsMenuSummaryOf(status, counts);
  // 낡은 진단 (TS-06, 목업 15-02 ④): "오래됨" warning — 누르면 같은 메뉴에서 재시작
  const stale = useStaleDiagnostics() !== null;
  return view ? (
    <Menu>
      <MenuTrigger
        data-component="TsStatusItem"
        title={stale ? `${view.title} · 진단이 오래되었을 수 있습니다` : view.title}
        className={cn(
          "hit-area relative flex h-full items-center gap-1 rounded-xs px-1 hover:bg-hover",
          stale ? TONE.warning : TONE[view.tone],
        )}
      >
        {view.busy && <Spinner />}
        {status.state === "crashed" && <Icon concept="blocked" size={12} />}
        {view.text}
        {stale && (
          <span data-component="TsStaleMark" className="flex items-center gap-1">
            <Icon concept="warning" size={12} />
            오래됨
          </span>
        )}
      </MenuTrigger>
      <MenuContent side="top" align="start">
        {summary && (
          <>
            <div data-component="TsMenuSummary" className="flex flex-col px-4 py-2">
              <span className="text-callout font-semibold text-fg">{summary.title}</span>
              <span className="text-caption text-fg-secondary numeric">{summary.detail}</span>
            </div>
            <MenuSeparator />
          </>
        )}
        <MenuItem disabled={!canRestart(status)} onClick={onRestart}>
          TypeScript 서버 재시작
        </MenuItem>
        <MenuItem shortcut="view.problems" onClick={onShowProblems}>
          문제 패널 열기
        </MenuItem>
        <MenuItem onClick={onShowLog}>TS 로그 보기</MenuItem>
      </MenuContent>
    </Menu>
  ) : null;
};
