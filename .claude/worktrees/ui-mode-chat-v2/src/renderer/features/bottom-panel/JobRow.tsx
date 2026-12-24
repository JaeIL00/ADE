import { DelayedLoading } from "../../components/ui/DelayedLoading.tsx";
import { useEffect, useState } from "react";
import { type Job, jobMetaOf, localUrlOf } from "#shared/domain/jobs.mts";
import { cn } from "../../lib/cn.mts";
import { Icon, type IconConcept } from "../../theme/icons.tsx";
import { LoadingText } from "../../components/ui/Spinner.tsx";

type JobRowProps = {
  readonly job: Job;
  readonly now: number;
  readonly onStop: (taskId: string) => void;
  readonly loadOutput: (taskId: string) => Promise<string | null>;
};

const KIND_ICON: Readonly<Record<Job["kind"], IconConcept>> = {
  bash: "terminalCommand",
  agent: "subagent",
  other: "backgroundTask",
};

// 상태 점 (DS 11.22): 실행 중 success(펄스 없음), 실패 danger, 그 밖은 tertiary
const dotClass = (status: string): string =>
  status === "running" ? "bg-success" : status === "failed" ? "bg-danger" : "bg-fg-tertiary";

// 실행 중 출력 다시 읽기 간격: 열어 둔 출력 갱신, 닫혀 있으면 주소를 찾을 때까지만
const OUTPUT_POLL_MS = 2_000;

const actionClass =
  "flex h-control-sm shrink-0 items-center gap-1 rounded-md px-2 text-caption whitespace-nowrap text-fg-secondary hover:bg-hover hover:text-fg";

/**
 * 작업 한 행: 상태 점 + 명령 + 시작 주체 + 경과 + 포트 링크, 출력 보기·중지 (DS 11.22)
 */
export const JobRow: React.FC<JobRowProps> = ({ job, now, onStop, loadOutput }) => {
  const [output, setOutput] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const running = job.status === "running";
  const url = localUrlOf(`${job.description}\n${output ?? ""}`);
  // 실행 중인 명령(개발 서버 등): 출력을 열어 두면 계속 갱신, 닫혀 있어도 주소("localhost:5173")가 나올 때까지 확인
  // 출력은 끝난 뒤에만 열 수 있어서 실행 중 서버의 주소 링크·로그가 보이지 않았음
  const polling = running && job.kind === "bash" && (open || url === null);
  useEffect(() => {
    const read = (): void => void loadOutput(job.taskId).then((text) => text !== null && setOutput(text));
    const timer = polling ? setInterval(read, OUTPUT_POLL_MS) : undefined;
    polling && read();
    return () => clearInterval(timer);
  }, [polling, job.taskId, loadOutput]);
  const toggleOutput = (): void => {
    const next = !open;
    setOpen(next);
    next && void loadOutput(job.taskId).then((text) => setOutput(text ?? "출력을 읽을 수 없습니다."));
  };
  return (
    <li data-component="JobRow" data-status={job.status} className="flex flex-col border-b border-separator">
      {/* 두 줄: 명령이 가장 중요한 정보라 링크·버튼에 밀려 사라지지 않게 (좁은 검토 패널에서 명령이 0폭이 됐음) */}
      <div className="flex items-center gap-2 px-inset-panel py-1">
        <span aria-hidden className={cn("size-2 shrink-0 rounded-full", dotClass(job.status))} />
        <Icon concept={KIND_ICON[job.kind]} size={12} className="shrink-0 text-fg-secondary" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className={cn("truncate text-callout text-fg", job.kind === "bash" && "font-mono")}>
            {job.description}
            {running && job.progress && (
              <span className="ml-2 font-ui text-caption text-fg-secondary">{job.progress}</span>
            )}
          </span>
          <span className="flex min-w-0 items-center gap-2 text-caption text-fg-secondary">
            {/* 포트가 가장 중요한 정보라 주소가 우선, 공간이 모자라면 주체·상태가 줄어듦 */}
            {/* 종류 · 상태 · 경과 · 토큰: 대화 개요와 같은 조각·같은 구분자 (jobMetaOf) */}
            <span className="min-w-0 truncate numeric">{jobMetaOf(job, now).join(" · ")}</span>
            {url && (
              <a href={url} target="_blank" rel="noreferrer" className="shrink-0 text-link hover:underline">
                {url.replace(/^https?:\/\//, "")}
              </a>
            )}
          </span>
        </div>
        <button type="button" aria-expanded={open} onClick={toggleOutput} className={actionClass}>
          <Icon concept="terminalCommand" size={12} />
          {open ? "출력 닫기" : "출력 보기"}
        </button>
        {running && (
          <button type="button" onClick={() => onStop(job.taskId)} className={actionClass}>
            {/* 채운 사각형 ■ (DS 11.10): 윤곽선 사각형은 체크박스로 읽힘 */}
            <Icon concept="stop" size={12} className="fill-current" />
            중지
          </button>
        )}
      </div>
      {open && (
        <pre
          data-component="JobOutput"
          className="max-h-(--output-max-h) overflow-auto bg-surface-sunken px-inset-panel py-2 font-mono text-code whitespace-pre-wrap text-fg-secondary"
        >
          {output ?? (
            <DelayedLoading>
              <LoadingText>불러오는 중…</LoadingText>
            </DelayedLoading>
          )}
        </pre>
      )}
    </li>
  );
};
