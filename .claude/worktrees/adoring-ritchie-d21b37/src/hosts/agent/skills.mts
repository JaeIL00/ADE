import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { SkillEntry, SkillSource } from "#shared/domain/skill.mts";

type Frontmatter = Readonly<Record<string, string>>;

const unquote = (value: string): string => value.replace(/^(["'])(.*)\1$/, "$2");

/**
 * SKILL.md·명령 .md 머리말에서 한 줄 값만 읽음 (name·description·argument-hint)
 * 접힘(>)·리터럴(|) 블록은 들여쓴 다음 줄들을 이어 붙임
 */
export const parseFrontmatter = (source: string): Frontmatter => {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source);
  const lines = match?.[1]?.split(/\r?\n/) ?? [];
  const keyed = lines
    .map((line, index) => ({ line, index, key: /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line) }))
    .filter((item) => item.key !== null);
  return Object.fromEntries(
    keyed.map(({ index, key }, i) => {
      const [, name = "", raw = ""] = key ?? [];
      const end = keyed[i + 1]?.index ?? lines.length;
      const block = /^[>|][-+]?$/.test(raw.trim())
        ? lines
            .slice(index + 1, end)
            .map((line) => line.trim())
            .filter(Boolean)
            .join(raw.trim().startsWith(">") ? " " : "\n")
        : unquote(raw.trim());
      return [name, block];
    }),
  );
};

const readText = (path: string): Promise<string | null> => readFile(path, "utf8").catch(() => null);
const listDir = (dir: string): Promise<readonly string[]> => readdir(dir).catch(() => []);

// <dir>/<skill>/SKILL.md
const scanSkillDir = async (dir: string, source: SkillSource, prefix = ""): Promise<readonly SkillEntry[]> => {
  const names = await listDir(dir);
  const entries = await Promise.all(
    names.map(async (folder): Promise<SkillEntry | null> => {
      const text = await readText(join(dir, folder, "SKILL.md"));
      const meta = text === null ? null : parseFrontmatter(text);
      return meta
        ? {
            name: `${prefix}${meta["name"] || folder}`,
            description: meta["description"] ?? "",
            argumentHint: meta["argument-hint"] ?? "",
            source,
          }
        : null;
    }),
  );
  return entries.filter((entry): entry is SkillEntry => entry !== null);
};

// <dir>/<command>.md (커스텀 명령)
const scanCommandDir = async (dir: string, source: SkillSource, prefix = ""): Promise<readonly SkillEntry[]> => {
  const files = (await listDir(dir)).filter((file) => file.endsWith(".md"));
  return Promise.all(
    files.map(async (file): Promise<SkillEntry> => {
      const meta = parseFrontmatter((await readText(join(dir, file))) ?? "");
      return {
        name: `${prefix}${basename(file, ".md")}`,
        description: meta["description"] ?? "",
        argumentHint: meta["argument-hint"] ?? "",
        source,
      };
    }),
  );
};

type InstalledPlugins = { readonly plugins?: Readonly<Record<string, readonly { readonly installPath?: string }[]>> };
type UserSettings = { readonly enabledPlugins?: Readonly<Record<string, boolean>> };

const readJson = async <T,>(path: string): Promise<T | null> => {
  const text = await readText(path);
  // JSON.parse는 예외로만 실패를 알림
  try {
    return text === null ? null : (JSON.parse(text) as T);
  } catch {
    return null;
  }
};

// 설치·활성화된 플러그인: 이름은 "플러그인:스킬" (SDK 표기와 같음)
const scanPlugins = async (configDir: string): Promise<readonly SkillEntry[]> => {
  const installed = await readJson<InstalledPlugins>(join(configDir, "plugins", "installed_plugins.json"));
  const settings = await readJson<UserSettings>(join(configDir, "settings.json"));
  const plugins = Object.entries(installed?.plugins ?? {}).filter(([key]) => settings?.enabledPlugins?.[key] !== false);
  const lists = await Promise.all(
    plugins.flatMap(([key, installs]) => {
      const path = installs.at(-1)?.installPath;
      const prefix = `${key.split("@")[0] ?? key}:`;
      return path
        ? [
            scanSkillDir(join(path, "skills"), "plugin", prefix),
            scanCommandDir(join(path, "commands"), "plugin", prefix),
          ]
        : [];
    }),
  );
  return lists.flat();
};

/**
 * 세션 전 스킬 목록 (M3-05, SK-03): 프로젝트·사용자 skills/commands 폴더와 플러그인
 * @param options.configDir - ~/.claude (CLAUDE_CONFIG_DIR)
 */
export const scanSkills = async (options: {
  readonly configDir: string;
  readonly cwd: string;
}): Promise<readonly SkillEntry[]> => {
  const lists = await Promise.all([
    scanSkillDir(join(options.cwd, ".claude", "skills"), "project"),
    scanCommandDir(join(options.cwd, ".claude", "commands"), "project"),
    scanSkillDir(join(options.configDir, "skills"), "user"),
    scanCommandDir(join(options.configDir, "commands"), "user"),
    scanPlugins(options.configDir),
  ]);
  return lists.flat();
};
