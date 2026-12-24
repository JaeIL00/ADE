import { useEffect, useState } from "react";
import { type Job, localUrlOf } from "#shared/domain/jobs.mts";

// 출력 다시 읽기 간격 (작업 행과 같음)
const OUTPUT_POLL_MS = 2_000;

/**
 * 실행 중인 백그라운드 명령의 로컬 서버 주소 (목업 14-09 포트 링크): 주소가 나올 때까지만 출력을 다시 읽음
 * @returns 실행 중이고 주소를 찾았으면 그 주소 (끝난 서버의 링크는 열어도 아무것도 없어 숨김)
 */
export const useJobLocalUrl = (
  job: Job | undefined,
  loadOutput: ((taskId: string) => Promise<string | null>) | undefined,
): string | null => {
  const [output, setOutput] = useState<string | null>(null);
  const running = job?.status === "running";
  const url = job && running ? localUrlOf(`${job.description}\n${output ?? ""}`) : null;
  const taskId = job?.taskId ?? null;
  const polling = running && job?.kind === "bash" && url === null && taskId !== null && loadOutput !== undefined;
  useEffect(() => {
    const read = (): void => {
      taskId && loadOutput && void loadOutput(taskId).then((text) => text !== null && setOutput(text));
    };
    const timer = polling ? setInterval(read, OUTPUT_POLL_MS) : undefined;
    polling && read();
    return () => clearInterval(timer);
  }, [polling, taskId, loadOutput]);
  return url;
};
