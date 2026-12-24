import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { runGit } from "./run.mts";

// 무시 줄을 더할 info/exclude 경로 (probe가 이미 무시되거나 저장소가 아니면 null)
const excludeFileOf = async (root: string, probe: string): Promise<string | null> => {
  const ignored = (await runGit(root, ["check-ignore", "-q", "--", probe])).ok;
  const gitPath = ignored
    ? null
    : await runGit(root, ["rev-parse", "--path-format=absolute", "--git-path", "info/exclude"]);
  return gitPath?.ok ? resolve(root, gitPath.value.stdout.trim()) : null;
};

// 파일 끝에 한 줄 덧붙이기 (같은 줄이 이미 있으면 그대로)
const appendLine = async (file: string, line: string): Promise<void> => {
  const text = await readFile(file, "utf8").catch(() => "");
  const present = text.split(/\r?\n/).some((each) => each.trim() === line);
  const separator = text === "" || text.endsWith("\n") ? "" : "\n";
  return present
    ? undefined
    : mkdir(dirname(file), { recursive: true }).then(() => appendFile(file, `${separator}${line}\n`));
};

/**
 * 앱이 만든 로컬 파일을 Git이 무시하게 (CLI는 전역 excludesfile에 쓰지만, 앱은 이 저장소에만 남는 info/exclude에)
 * @param probe - 무시되는지 확인할 프로젝트 기준 경로 (없는 파일도 됨)
 * @param pattern - 더할 무시 패턴
 */
export const excludeFromGit = async (root: string, probe: string, pattern: string): Promise<void> => {
  const exclude = await excludeFileOf(root, probe);
  return exclude === null ? undefined : appendLine(exclude, pattern);
};
