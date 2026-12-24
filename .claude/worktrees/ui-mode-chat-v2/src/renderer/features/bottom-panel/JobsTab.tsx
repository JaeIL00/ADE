import { useEffect, useMemo, useState } from "react";
import { EmptyState } from "../../components/ui/EmptyState.tsx";
import { JOBS_EMPTY, type Job, jobGroupsOf, runningJobs, visibleJobs } from "#shared/domain/jobs.mts";
import { useChatStore } from "../../stores/chat.mts";
import { Icon } from "../../theme/icons.tsx";
import { JobRow } from "./JobRow.tsx";

type JobsTabProps = {
  readonly onStop: (taskId: string) => void;
  readonly loadOutput: (taskId: string) => Promise<string | null>;
};

// 경과 시간: 실행 중이면 1초마다, 끝난 작업만 있으면 1분마다 다시 그림 (30분 지난 작업을 목록에서 내리려고)
const useNow = (tick: "second" | "minute" | null): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = tick ? setInterval(() => setNow(Date.now()), tick === "second" ? 1000 : 60_000) : undefined;
    return () => clearInterval(timer);
  }, [tick]);
  return now;
};

// 묶음 머리 (목업 14-08 섹션 헤더 24px): 이름 · 개수 · 오른쪽 동작
const GroupHeader: React.FC<{
  readonly id: string;
  readonly title: string;
  readonly count: number;
  readonly action?: React.ReactNode;
}> = ({ id, title, count, action }) => (
  <div className="flex h-tree-row shrink-0 items-center gap-2 px-inset-panel text-caption text-fg-secondary">
    <h3 id={id} className="font-semibold">
      {title}
    </h3>
    <span className="text-fg-tertiary numeric">{count}</span>
    <span className="flex-1" />
    {action}
  </div>
);

/**
 * 작업 탭 (M3-06, CH-14, 목업 14-08): Claude가 실행한 백그라운드 작업 — 실행 중 · 종료됨 묶음, 각각 최근 것이 위
 * 끝난 작업은 30분 뒤 내리고 [지우기]로 바로 비움 (섞여 있으면 끝난 작업이 쌓일수록 도는 서버가 밀려 남)
 */
export const JobsTab: React.FC<JobsTabProps> = ({ onStop, loadOutput }) => {
  const all = useChatStore((state) => state.jobs);
  const chatApi = useChatStore.useApi();
  const visible = useMemo(() => visibleJobs(all), [all]);
  const now = useNow(runningJobs(visible).length > 0 ? "second" : visible.length > 0 ? "minute" : null);
  const { running, finished } = useMemo(() => jobGroupsOf(all, now), [all, now]);
  const row = (job: Job): React.ReactNode => (
    <JobRow key={job.taskId} job={job} now={now} onStop={onStop} loadOutput={loadOutput} />
  );
  return running.length + finished.length === 0 ? (
    <EmptyState component="JobsTab" icon="backgroundTask" title="백그라운드 작업 없음" description={JOBS_EMPTY} />
  ) : (
    <div data-component="JobsTab" className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      {running.length > 0 && (
        <section data-component="JobGroup" data-group="running" aria-labelledby="jobs-running">
          <GroupHeader id="jobs-running" title="실행 중" count={running.length} />
          <ul aria-labelledby="jobs-running">{running.map(row)}</ul>
        </section>
      )}
      {finished.length > 0 && (
        <section data-component="JobGroup" data-group="finished" aria-labelledby="jobs-finished">
          <GroupHeader
            id="jobs-finished"
            title="종료됨"
            count={finished.length}
            action={
              <button
                type="button"
                title="끝난 작업을 목록에서 지웁니다 (끝난 지 30분이 지나면 저절로 지워짐)"
                onClick={() => chatApi.getState().dispatch({ type: "local.finishedJobsCleared" })}
                className="rounded-xs px-1 hover:bg-hover hover:text-fg"
              >
                지우기
              </button>
            }
          />
          <ul aria-labelledby="jobs-finished">{finished.map(row)}</ul>
        </section>
      )}
    </div>
  );
};

// 탭 이름 옆 실행 중 개수
export const JobsCount: React.FC = () => {
  const count = useChatStore((state) => runningJobs(state.jobs).length);
  return count > 0 ? <span className="ml-1 text-caption text-fg-secondary numeric">{count}</span> : null;
};

// 상태 바 항목 (DS 11.22): 실행 중 작업 개수, 누르면 작업 탭
export const JobsStatusItem: React.FC<{ readonly onShow: () => void }> = ({ onShow }) => {
  const count = useChatStore((state) => runningJobs(state.jobs).length);
  return count > 0 ? (
    // 아이콘+숫자만으로는 무엇의 개수인지 알 수 없어 다른 상태 바 항목처럼 글자로
    <button
      type="button"
      aria-label={`백그라운드 작업 ${count}개`}
      title={`백그라운드 작업 ${count}개 실행 중 · 누르면 작업 탭`}
      onClick={onShow}
      className="flex items-center gap-1 rounded-xs px-1 hover:bg-hover"
    >
      <Icon concept="backgroundTask" size={12} />
      <span aria-hidden className="numeric">
        백그라운드 {count}
      </span>
    </button>
  ) : null;
};
