import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import {
  EMPTY_RULES,
  type RuleEdit,
  type RuleFile,
  type RuleSource,
  editRules,
  rulesOf,
} from "#shared/domain/permission-rules.mts";
import { type IpcResult, ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";
import { excludeFromGit } from "./git/exclude.mts";
import { runGit } from "./git/run.mts";

// 프로젝트 기준 규칙 파일
const PROJECT_FILES: Readonly<Record<Exclude<RuleSource, "user">, string>> = {
  project: ".claude/settings.json",
  local: ".claude/settings.local.json",
};

// Claude Code 설정 폴더 (Agent Host와 같은 규칙: CLAUDE_CONFIG_DIR 우선)
export const claudeConfigDirOf = (env: NodeJS.ProcessEnv = process.env): string =>
  env["CLAUDE_CONFIG_DIR"] ?? join(homedir(), ".claude");

// 출처별 실제 경로와 보여 줄 경로
const locate = (
  root: string,
  configDir: string,
  source: RuleSource,
): { readonly file: string; readonly path: string } =>
  source === "user"
    ? {
        file: join(configDir, "settings.json"),
        path: join(configDir, "settings.json").replace(homedir(), "~"),
      }
    : { file: join(root, PROJECT_FILES[source]), path: PROJECT_FILES[source] };

type Parsed = { readonly exists: boolean; readonly ok: boolean; readonly json: unknown };

// 파일 읽기·파싱 (없으면 빈 settings, 깨졌으면 ok=false)
const readSettings = async (file: string): Promise<Parsed> => {
  const text = await readFile(file, "utf8").catch(() => null);
  const holder: { ok: boolean; json: unknown } = { ok: true, json: {} };
  // JSON.parse는 예외로만 실패를 알림
  try {
    holder.json = text === null ? {} : JSON.parse(text);
  } catch {
    holder.ok = false;
  }
  return { exists: text !== null, ...holder };
};

// 프로젝트 파일이 Git에 추적되는지 (저장소가 아니면 false)
const isTracked = async (root: string, path: string): Promise<boolean> =>
  (await runGit(root, ["ls-files", "--error-unmatch", "--", path])).ok;

// CLI와 같은 무시 패턴 (저장소 안 어느 폴더에 있어도 맞음)
const LOCAL_IGNORE_PATTERN = `**/${PROJECT_FILES.local}`;

// 앱이 처음 만든 로컬 설정을 Git이 무시하게
const excludeLocalSettings = (root: string): Promise<void> =>
  excludeFromGit(root, PROJECT_FILES.local, LOCAL_IGNORE_PATTERN);

/**
 * 권한 규칙 파일 목록 (목업 14-12): 있는 파일만, 출처 순서 프로젝트 → 로컬 → 사용자
 * @param root - 프로젝트 루트
 * @param configDir - ~/.claude
 */
export const listRuleFiles = async (root: string, configDir: string): Promise<IpcResult<readonly RuleFile[]>> => {
  const files = await Promise.all(
    (["project", "local", "user"] as const).map(async (source): Promise<RuleFile | null> => {
      const { file, path } = locate(root, configDir, source);
      const parsed = await readSettings(file);
      return parsed.exists
        ? {
            source,
            path,
            tracked: source === "project" && (await isTracked(root, path)),
            unreadable: !parsed.ok,
            rules: parsed.ok ? rulesOf(parsed.json) : EMPTY_RULES,
          }
        : null;
    }),
  );
  return ok(files.filter((file): file is RuleFile => file !== null));
};

/**
 * 규칙 하나 해제·되돌리기: 파일의 다른 설정은 그대로 두고 permissions의 그 종류만 바꿈
 * 깨진 JSON은 덮어쓰지 않음 (사용자가 고칠 내용을 지우지 않게)
 * 로컬 파일을 새로 만들면 Git이 무시하게 함 (CLI와 같음)
 */
export const editRuleFile = async (
  root: string,
  configDir: string,
  edit: RuleEdit,
): Promise<IpcResult<Record<string, never>>> => {
  const { file, path } = locate(root, configDir, edit.source);
  const parsed = await readSettings(file);
  const written = parsed.ok
    ? await mkdir(dirname(file), { recursive: true })
        .then(() => writeFile(file, `${JSON.stringify(editRules(parsed.json, edit), null, 2)}\n`))
        .then(
          () => null,
          (error: unknown) => (error instanceof Error ? error.message : String(error)),
        )
    : `${path}의 JSON을 읽을 수 없어 바꾸지 않았습니다.`;
  // 무시 설정은 덤: 실패해도 규칙 저장은 성공으로
  written === null &&
    edit.source === "local" &&
    !parsed.exists &&
    (await excludeLocalSettings(root).catch(() => undefined));
  return written === null ? ok({}) : err(ipcError("FILE_WRITE_FAILED", written));
};
