import { execFile } from "node:child_process";
import { freemem, totalmem } from "node:os";
import { promisify } from "node:util";
import {
  type MemoryPressure,
  parsePsRows,
  pressureOfFree,
  pressureOfLevel,
  treeMemoryOf,
} from "#shared/domain/resources.mts";

// 앱 전체 메모리 측정 (상태 바 리소스): 앱과 자식 프로세스(Host·claude CLI·TS 서버)의 RSS 합 + 시스템 압력

const run = promisify(execFile);

// 짧게 끝나야 하는 측정 (멈추면 지난 값 대신 0이 아니라 실패로)
const SAMPLE_TIMEOUT_MS = 2_000;

export type MemorySample = {
  readonly appMemory: number;
  readonly totalMemory: number;
  readonly pressure: MemoryPressure;
};

// macOS는 여유 메모리(캐시 제외)가 늘 작게 보여 커널 압력 수준으로, 다른 OS는 여유 비율로
const pressureNow = async (): Promise<MemoryPressure> =>
  process.platform === "darwin"
    ? run("sysctl", ["-n", "kern.memorystatus_vm_pressure_level"], { timeout: SAMPLE_TIMEOUT_MS }).then(
        ({ stdout }) => pressureOfLevel(Number(stdout.trim()) || 1),
        () => "normal" as const,
      )
    : pressureOfFree(freemem(), totalmem());

// ps로 앱 프로세스 트리 RSS (실패하면 Main 자신만)
const appMemoryNow = (): Promise<number> =>
  run("ps", ["-A", "-o", "pid=,ppid=,rss="], { timeout: SAMPLE_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 }).then(
    ({ stdout }) => treeMemoryOf(parsePsRows(stdout), process.pid),
    () => process.memoryUsage().rss,
  );

/**
 * 지금 메모리 (상태 바가 5초마다 물음)
 */
export const sampleMemory = async (): Promise<MemorySample> => {
  const [appMemory, pressure] = await Promise.all([appMemoryNow(), pressureNow()]);
  return { appMemory, totalMemory: totalmem(), pressure };
};
