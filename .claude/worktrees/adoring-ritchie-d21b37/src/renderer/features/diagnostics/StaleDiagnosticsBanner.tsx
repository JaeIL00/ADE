import { Button } from "../../components/ui/Button.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { useDiagnosticsStore } from "../../stores/diagnostics.mts";
import { Icon } from "../../theme/icons.tsx";
import {
  type StaleDiagnostics,
  useStaleAfterMs,
  useStaleDiagnostics,
  useStaleDismissStore,
} from "./stale-diagnostics.mts";

// 닫기 기억 키: tsc 실행 또는 갱신 없음의 마지막 수정
const keyOf = (stale: StaleDiagnostics): string => (stale.kind === "tsc" ? stale.toolUseId : stale.key);

const nameOf = (path: string): string => path.split("/").at(-1) ?? path;

// 배너 문장: 두 숫자 또는 갱신되지 않은 파일 (사실만)
const messageOf = (stale: StaleDiagnostics, variant: "editor" | "problems", seconds: number): string =>
  stale.kind === "tsc"
    ? variant === "editor"
      ? `진단이 오래되었을 수 있습니다. tsc는 오류 ${stale.tsc}개를 보고했지만 에디터는 ${stale.editor}개를 표시합니다.`
      : `진단이 오래되었을 수 있습니다 · tsc ${stale.tsc}개, 에디터 ${stale.editor}개`
    : variant === "editor"
      ? `진단이 오래되었을 수 있습니다. Claude가 고친 ${stale.paths.map(nameOf).join(", ")}의 진단이 ${seconds}초 넘게 갱신되지 않았습니다.`
      : `진단이 오래되었을 수 있습니다 · ${stale.paths.map(nameOf).join(", ")} 수정 뒤 갱신 없음`;

type StaleDiagnosticsBannerProps = {
  // 에디터 위는 문장으로, 문제 패널 위는 짧게 (목업 15-02 ②·③)
  readonly variant: "editor" | "problems";
  readonly onRestart: () => void;
};

/**
 * 낡은 진단 배너 (TS-06, 목업 15-02): 두 숫자를 그대로 — 추측하지 않고 사실만 (P5). 재시작 한 번으로 복구, 닫으면 그 tsc 결과로는 다시 뜨지 않음
 */
export const StaleDiagnosticsBanner: React.FC<StaleDiagnosticsBannerProps> = ({ variant, onRestart }) => {
  const stale = useStaleDiagnostics();
  const seconds = Math.round(useStaleAfterMs() / 1000);
  const dismiss = useStaleDismissStore((state) => state.dismiss);
  // 서버가 멈췄으면 멈춤 안내가 먼저 (같은 원인을 두 배너로 말하지 않게)
  const crashed = useDiagnosticsStore((state) => state.status.state === "crashed");
  return (
    stale &&
    !crashed && (
      <div
        data-component="StaleDiagnosticsBanner"
        role="status"
        className="flex min-h-bar-md shrink-0 items-center gap-2 bg-warning-subtle px-inset-panel py-1 text-callout text-fg"
      >
        <Icon concept="warning" className="shrink-0 text-warning" />
        <span className="min-w-0">{messageOf(stale, variant, seconds)}</span>
        {/* 재시작한 뒤에도 남는 오류는 진짜 오류 (목업 15-06): 같은 tsc 결과로 다시 띄우지 않음 */}
        <Button
          size="sm"
          variant="plain"
          onClick={() => {
            dismiss(keyOf(stale));
            onRestart();
          }}
        >
          <Icon concept="restart" size={12} />
          TS 서버 재시작
        </Button>
        <IconButton icon="close" label="닫기" className="ml-auto" onClick={() => dismiss(keyOf(stale))} />
      </div>
    )
  );
};
