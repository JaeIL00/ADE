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

// <skillDir>/SKILL.md 하나 (없으면 null)
const readSkill = async (skillDir: string, source: SkillSource, prefix: string): Promise<SkillEntry | null> => {
  const text = await readText(join(skillDir, "SKILL.md"));
  const meta = text === null ? null : parseFrontmatter(text);
  return meta
    ? {
        name: `${prefix}${meta["name"] || basename(skillDir)}`,
        description: meta["description"] ?? "",
        argumentHint: meta["argument-hint"] ?? "",
        source,
      }
    : null;
};

// <dir>/<skill>/SKILL.md
const scanSkillDir = async (dir: string, source: SkillSource, prefix = ""): Promise<readonly SkillEntry[]> => {
  const names = await listDir(dir);
  const entries = await Promise.all(names.map((folder) => readSkill(join(dir, folder), source, prefix)));
  return entries.filter((entry): entry is SkillEntry => entry !== null);
};

// plugin.json "skills" 경로: 스킬 폴더 자체이거나 스킬 폴더들을 담은 폴더
const scanManifestSkills = async (path: string, prefix: string): Promise<readonly SkillEntry[]> => {
  const manifest = await readJson<{ readonly skills?: string | readonly string[] }>(
    join(path, ".claude-plugin", "plugin.json"),
  );
  const raw = manifest?.skills;
  const dirs = (typeof raw === "string" ? [raw] : Array.isArray(raw) ? raw : []).map((dir) => join(path, dir));
  const lists = await Promise.all(
    dirs.map(async (dir) => {
      const single = await readSkill(dir, "plugin", prefix);
      return single ? [single] : scanSkillDir(dir, "plugin", prefix);
    }),
  );
  return lists.flat();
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
            // 하위 폴더에 둔 스킬은 plugin.json에 경로가 적혀 있음 (예: skills/engineering/tdd)
            scanManifestSkills(path, prefix),
            scanCommandDir(join(path, "commands"), "plugin", prefix),
          ]
        : [];
    }),
  );
  // 기본 폴더와 plugin.json이 같은 스킬을 가리킬 수 있음
  return [...new Map(lists.flat().map((entry) => [entry.name, entry])).values()];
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
