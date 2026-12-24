import { access, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { projectDirNameOf } from "#shared/domain/session.mts";

// Claude Code 설정 폴더 (Agent Host와 같은 규칙: CLAUDE_CONFIG_DIR 우선)
export const claudeProjectsDir = (env: NodeJS.ProcessEnv = process.env): string =>
  join(env["CLAUDE_CONFIG_DIR"] ?? join(homedir(), ".claude"), "projects");

export { projectDirNameOf };

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  );

/**
 * 대화 원본 JSONL 위치 (목업 10-04 "Finder에서 JSONL 보기")
 * 프로젝트 폴더 이름 규칙으로 먼저 찾고, 없으면(이름 규칙이 다른 버전·옮긴 프로젝트) 프로젝트 폴더들을 한 단계만 훑음
 * @returns 절대 경로, 없으면 null
 */
export const findSessionFile = async (projectsDir: string, cwd: string, sessionId: string): Promise<string | null> => {
  const file = `${sessionId}.jsonl`;
  const direct = join(projectsDir, projectDirNameOf(cwd), file);
  return (await exists(direct)) ? direct : scanProjects(projectsDir, file);
};

// 프로젝트 폴더들 바로 아래에서 파일 찾기 (없으면 null)
const scanProjects = async (projectsDir: string, file: string): Promise<string | null> => {
  const candidates = await readdir(projectsDir, { withFileTypes: true }).then(
    (entries) => entries.filter((entry) => entry.isDirectory()).map((entry) => join(projectsDir, entry.name, file)),
    () => [],
  );
  const found = await Promise.all(candidates.map(async (path) => ((await exists(path)) ? path : null)));
  return found.find((path) => path !== null) ?? null;
};
