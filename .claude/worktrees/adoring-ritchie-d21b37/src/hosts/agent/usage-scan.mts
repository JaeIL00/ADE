import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { type UsageEntry, usageEntryOf } from "#shared/domain/usage-report.mts";

type CachedFile = { readonly mtimeMs: number; readonly size: number; readonly entries: readonly UsageEntry[] };

// 폴더 안 항목 이름 (없으면 빈 목록)
const listDir = (dir: string): Promise<readonly string[]> => readdir(dir).catch(() => []);

/**
 * 로컬 대화 기록(JSONL)에서 응답별 사용량 읽기 (US-05)
 * 기간 시작 전에 마지막으로 바뀐 파일은 건너뛰고, 크기·수정 시각이 같은 파일은 지난번 결과를 씀 (바뀐 파일만 다시 읽음)
 * @param projectsDir - ~/.claude/projects (CLAUDE_CONFIG_DIR 우선)
 */
export const createUsageScanner = (projectsDir: string) => {
  const cache = new Map<string, CachedFile>();
  const readEntries = async (path: string, mtimeMs: number, size: number): Promise<readonly UsageEntry[]> => {
    const cached = cache.get(path);
    const fresh =
      cached && cached.mtimeMs === mtimeMs && cached.size === size
        ? cached.entries
        : (await readFile(path, "utf8").catch(() => "")).split("\n").flatMap((line) => usageEntryOf(line) ?? []);
    cache.set(path, { mtimeMs, size, entries: fresh });
    return fresh;
  };
  return async (sinceMs: number): Promise<readonly UsageEntry[]> => {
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
    const lists = await Promise.all(
      files.map(async (path) => {
        const info = await stat(path).catch(() => null);
        return info && info.mtimeMs >= sinceMs ? readEntries(path, info.mtimeMs, info.size) : [];
      }),
    );
    return lists.flat();
  };
};
