import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { type HabitEvent, habitEventsOf } from "#shared/domain/usage-habits.mts";
import { type UsageEntry, usageEntryOf } from "#shared/domain/usage-report.mts";

type Parsed = { readonly entries: readonly UsageEntry[]; readonly habits: readonly HabitEvent[] };
type CachedFile = Parsed & { readonly mtimeMs: number; readonly size: number };

// 폴더 안 항목 이름 (없으면 빈 목록)
const listDir = (dir: string): Promise<readonly string[]> => readdir(dir).catch(() => []);

// 한 번에 읽는 파일 수 (기록이 수천 개여도 메모리가 한꺼번에 치솟거나 EMFILE이 나지 않게)
const READ_CONCURRENCY = 8;

/**
 * 항목을 limit개씩 묶어 차례로 처리 (묶음 안에서는 동시에)
 * @returns 입력 순서대로 결과
 */
const mapInBatches = <T, R>(items: readonly T[], limit: number, task: (item: T) => Promise<R>): Promise<readonly R[]> =>
  [...Array(Math.ceil(items.length / limit)).keys()]
    .map((index) => items.slice(index * limit, (index + 1) * limit))
    .reduce<Promise<R[]>>(
      (done, batch) =>
        done.then(async (results) => {
          results.push(...(await Promise.all(batch.map(task))));
          return results;
        }),
      Promise.resolve([]),
    );

type UsageScannerOptions = {
  // 파일 읽기 (테스트에서 동시 읽기 수를 셈)
  readonly read?: (path: string) => Promise<string>;
};

/**
 * 로컬 대화 기록(JSONL)에서 응답별 사용량 읽기 (US-05)
 * 기간 시작 전에 마지막으로 바뀐 파일은 건너뛰고, 크기·수정 시각이 같은 파일은 지난번 결과를 씀 (바뀐 파일만 다시 읽음)
 * 이번 목록에 없는 파일(지워진 기록)은 캐시에서도 지움
 * @param projectsDir - ~/.claude/projects (CLAUDE_CONFIG_DIR 우선)
 */
export const createUsageScanner = (
  projectsDir: string,
  { read = (path) => readFile(path, "utf8") }: UsageScannerOptions = {},
) => {
  const cache = new Map<string, CachedFile>();
  // 같은 파일을 한 번 읽어 토큰과 작업 습관(HB-02)을 함께 셈
  const parseFile = (text: string): Parsed => ({
    entries: text.split("\n").flatMap((line) => usageEntryOf(line) ?? []),
    habits: habitEventsOf(text),
  });
  const readEntries = async (path: string, mtimeMs: number, size: number): Promise<Parsed> => {
    const cached = cache.get(path);
    const fresh =
      cached && cached.mtimeMs === mtimeMs && cached.size === size
        ? cached
        : parseFile(await read(path).catch(() => ""));
    cache.set(path, { ...fresh, mtimeMs, size });
    return fresh;
  };
  // 마지막 scan이 읽은 파일들의 습관 기록
  const last: { habits: readonly HabitEvent[] } = { habits: [] };
  const scan = async (sinceMs: number): Promise<readonly UsageEntry[]> => {
    const projects = await listDir(projectsDir);
    const files = (
      await Promise.all(
        projects.map(async (project) =>
          (await listDir(join(projectsDir, project)))
            .filter((name) => name.endsWith(".jsonl"))
            .map((name) => join(projectsDir, project, name)),
        ),
      )
    ).flat();
    const present = new Set(files);
    [...cache.keys()].filter((path) => !present.has(path)).forEach((path) => cache.delete(path));
    const lists = await mapInBatches(files, READ_CONCURRENCY, async (path) => {
      const info = await stat(path).catch(() => null);
      return info && info.mtimeMs >= sinceMs ? readEntries(path, info.mtimeMs, info.size) : null;
    });
    const parsed = lists.flatMap((item) => item ?? []);
    last.habits = parsed.flatMap((item) => item.habits);
    return parsed.flatMap((item) => item.entries);
  };
  // 캐시에 남은 파일 수 (테스트·진단), 마지막 scan의 습관 기록
  return Object.assign(scan, {
    cachedFiles: (): number => cache.size,
    habits: (): readonly HabitEvent[] => last.habits,
  });
};
