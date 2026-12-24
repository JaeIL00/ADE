import { z } from "zod";

// 앱 전체 리소스 (대화 탭마다 Claude 프로세스가 따로라 탭이 늘수록 무거워짐): 상태 바 "대화 3/4 · 메모리 2.1 GB"

// 시스템 메모리 압력 (macOS kern.memorystatus_vm_pressure_level 1·2·4, 다른 OS는 여유 비율로 추정)
export const MEMORY_PRESSURES = ["normal", "warn", "critical"] as const;
export type MemoryPressure = (typeof MEMORY_PRESSURES)[number];

export const ResourceWorkspaceSchema = z.object({
  id: z.string(),
  name: z.string(),
  color: z.number(),
  // 열린 대화 탭 (= Claude 프로세스)
  chats: z.number().int().min(0),
  running: z.number().int().min(0),
  queued: z.number().int().min(0),
});
export type ResourceWorkspace = z.infer<typeof ResourceWorkspaceSchema>;

export const ResourceSnapshotSchema = z.object({
  // 앱 전체 (모든 창·작업 공간)
  chats: z.number().int().min(0),
  running: z.number().int().min(0),
  queued: z.number().int().min(0),
  // 동시 응답 한도 (설정, 대화 탭 단위)
  maxRunning: z.number().int().min(1),
  // 앱과 그 자식 프로세스(Host·claude CLI·TS 서버) 메모리 합 (바이트)
  appMemory: z.number().min(0),
  totalMemory: z.number().min(0),
  pressure: z.enum(MEMORY_PRESSURES),
  workspaces: z.array(ResourceWorkspaceSchema).readonly(),
});
export type ResourceSnapshot = z.infer<typeof ResourceSnapshotSchema>;

export type ResourceLevel = "normal" | "caution" | "danger";

const GB = 1024 ** 3;
// 앱 메모리 주의·위험 (디자인 검토: 6 GB·8 GB)
export const APP_MEMORY_CAUTION = 6 * GB;
export const APP_MEMORY_DANGER = 8 * GB;

/**
 * 리소스 상태: 위험은 메모리(앱이 크거나 시스템 압력 높음), 주의는 응답 한도가 참·메모리가 커지는 중
 */
export const resourceLevelOf = (snapshot: ResourceSnapshot): ResourceLevel =>
  snapshot.appMemory >= APP_MEMORY_DANGER || snapshot.pressure === "critical"
    ? "danger"
    : snapshot.appMemory >= APP_MEMORY_CAUTION ||
        snapshot.pressure === "warn" ||
        snapshot.running >= snapshot.maxRunning
      ? "caution"
      : "normal";

// 메모리 글자 ("2.1 GB", 1 GB 미만은 MB)
export const memoryText = (bytes: number): string =>
  bytes >= GB ? `${(bytes / GB).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;

/**
 * 상태 바 글자: "대화 3/4 · 메모리 2.1 GB" (+ "· 대기 1", 위험이면 "· 여유 없음")
 * 대화 N/M: 응답 중인 대화 탭 / 동시 응답 한도
 */
export const resourceStatusText = (snapshot: ResourceSnapshot): string =>
  [
    `대화 ${snapshot.running}/${snapshot.maxRunning}`,
    `메모리 ${memoryText(snapshot.appMemory)}`,
    ...(snapshot.queued > 0 ? [`대기 ${snapshot.queued}`] : []),
    ...(resourceLevelOf(snapshot) === "danger" ? ["여유 없음"] : []),
  ].join(" · ");

// 시스템 압력 문구 (팝오버)
export const PRESSURE_TEXT: Readonly<Record<MemoryPressure, string>> = {
  normal: "여유 있음",
  warn: "빠듯함",
  critical: "부족함",
};

/**
 * 프로세스 트리의 메모리 합 (ps 결과: pid·ppid·rss KB)
 * @param root - 앱 Main pid
 * @returns 바이트
 */
export const treeMemoryOf = (
  rows: readonly { readonly pid: number; readonly ppid: number; readonly rss: number }[],
  root: number,
): number => {
  const children = Map.groupBy(rows, (row) => row.ppid);
  const collect = (pid: number, seen: ReadonlySet<number>): ReadonlySet<number> =>
    (children.get(pid) ?? [])
      .map((row) => row.pid)
      .filter((child) => !seen.has(child))
      .reduce((acc, child) => collect(child, new Set([...acc, child])), seen);
  const tree = collect(root, new Set([root]));
  return rows.filter((row) => tree.has(row.pid)).reduce((sum, row) => sum + row.rss * 1024, 0);
};

// ps -A -o pid=,ppid=,rss= 출력 → 행
export const parsePsRows = (output: string): readonly { pid: number; ppid: number; rss: number }[] =>
  output
    .split("\n")
    .map((line) => line.trim().split(/\s+/).map(Number))
    .filter((parts) => parts.length === 3 && parts.every((value) => Number.isFinite(value)))
    .map(([pid = 0, ppid = 0, rss = 0]) => ({ pid, ppid, rss }));

// macOS 압력 수준 → 단계 (1 정상, 2 경고, 4 위험)
export const pressureOfLevel = (level: number): MemoryPressure =>
  level >= 4 ? "critical" : level >= 2 ? "warn" : "normal";

// 다른 OS: 여유 비율로 추정 (10% 미만 위험, 20% 미만 경고)
export const pressureOfFree = (free: number, total: number): MemoryPressure =>
  total <= 0 ? "normal" : free / total < 0.1 ? "critical" : free / total < 0.2 ? "warn" : "normal";
