// 스킬·커스텀 명령 출처 (SK-01). app: 앱이 직접 처리하는 명령 (Claude에게 보내지 않음)
export type SkillSource = "user" | "project" | "plugin" | "builtin" | "app";

export type SkillEntry = {
  readonly name: string;
  readonly description: string;
  readonly argumentHint: string;
  readonly source: SkillSource;
};

// SDK SlashCommand 중 쓰는 부분 (세션 시작 후 supportedCommands)
export type SdkSlashCommand = {
  readonly name: string;
  readonly description: string;
  readonly argumentHint: string;
  readonly builtin?: boolean | undefined;
};

// 터미널 전용 내장 명령: 앱에서 실행하면 동작하지 않거나 화면을 깨뜨림 (SK-04)
export const TERMINAL_ONLY: ReadonlySet<string> = new Set([
  "login",
  "logout",
  "exit",
  "quit",
  "vim",
  "terminal-setup",
  "ide",
  "config",
  "doctor",
  "permissions",
  "hooks",
  "status",
  "statusline",
  "theme",
  "resume",
  "clear",
  "keybindings",
  "install-github-app",
  "upgrade",
  "bug",
  "feedback",
  "release-notes",
  "mcp",
  "agents",
  "plugin",
  "login-method",
  "privacy-settings",
]);

const SOURCE_ORDER: Readonly<Record<SkillSource, number>> = { project: 0, user: 1, plugin: 2, builtin: 3, app: 4 };

// 앱 명령 (목업 14-12 "/permissions"): CLI에서 익숙한 명령을 앱 화면으로 — 터미널 전용 안내 대신 바로 실행
export const APP_COMMANDS = ["permissions", "clear", "resume"] as const;
export type AppCommand = (typeof APP_COMMANDS)[number];

const APP_COMMAND_ENTRIES: readonly SkillEntry[] = [
  { name: "permissions", description: "권한 규칙 보기·해제 (앱 시트)", argumentHint: "", source: "app" },
  { name: "clear", description: "새 대화 시작 — 지금 대화는 목록에 남음", argumentHint: "", source: "app" },
  { name: "resume", description: "지난 대화 목록 열기", argumentHint: "", source: "app" },
];

const isAppCommand = (name: string): name is AppCommand => (APP_COMMANDS as readonly string[]).includes(name);

// 명령 목록 끝에 앱 명령 (같은 이름이 오면 앱 명령이 이김)
export const withAppCommands = (entries: readonly SkillEntry[]): readonly SkillEntry[] => [
  ...entries.filter((entry) => !isAppCommand(entry.name)),
  ...APP_COMMAND_ENTRIES,
];

// 입력창 글이 앱 명령 하나뿐이면 그 명령 ("/permissions" → permissions)
export const appCommandOf = (text: string): AppCommand | null => {
  const name = /^\/([^\s]+)$/.exec(text.trim())?.[1] ?? "";
  return isAppCommand(name) ? name : null;
};

/**
 * 폴더 스캔 결과 + 세션 명령 병합 (SK-03): 이름 중복 제거, 스캔한 출처 유지, 설명은 비어 있지 않은 쪽
 * 터미널 전용 명령은 뺌 (SK-04)
 */
export const mergeSkills = (
  scanned: readonly SkillEntry[],
  session: readonly SdkSlashCommand[],
): readonly SkillEntry[] => {
  const fromSession = session.map((command): SkillEntry => ({
    name: command.name.replace(/^\//, ""),
    description: command.description,
    argumentHint: command.argumentHint,
    source: command.builtin ? "builtin" : "user",
  }));
  const merged = [...scanned, ...fromSession].reduce<ReadonlyMap<string, SkillEntry>>((acc, entry) => {
    const existing = acc.get(entry.name);
    const next: SkillEntry = existing
      ? {
          ...existing,
          description: existing.description || entry.description,
          argumentHint: existing.argumentHint || entry.argumentHint,
        }
      : entry;
    return new Map([...acc, [entry.name, next]]);
  }, new Map());
  return [...merged.values()]
    .filter((entry) => !TERMINAL_ONLY.has(entry.name))
    .sort((a, b) => SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source] || a.name.localeCompare(b.name));
};

// 이름 일치 순위: 전체 이름 앞부분(0) → 네임스페이스 뺀 이름 앞부분(1) → 이름 포함(2), 불일치는 null
const matchRankOf = (name: string, needle: string): number | null => {
  const lower = name.toLowerCase();
  return lower.startsWith(needle)
    ? 0
    : splitSkillName(lower).base.startsWith(needle)
      ? 1
      : lower.includes(needle)
        ? 2
        : null;
};

/**
 * 입력 중인 명령어로 거르기: 이름만 검색 (설명은 검색하지 않음), 순위가 같으면 원래 순서 유지
 * @param query - "/" 뒤의 글자
 */
export const filterSkills = (entries: readonly SkillEntry[], query: string): readonly SkillEntry[] => {
  const needle = query.toLowerCase();
  return entries
    .map((entry) => [entry, matchRankOf(entry.name, needle)] as const)
    .filter((pair): pair is readonly [SkillEntry, number] => pair[1] !== null)
    .toSorted((a, b) => a[1] - b[1])
    .map(([entry]) => entry);
};

// 입력창 텍스트에서 팔레트 검색어: "/"로 시작하고 아직 공백이 없을 때만
export const skillQueryOf = (text: string): string | null => (/^\/[^\s]*$/.test(text) ? text.slice(1) : null);

// 글 중간의 "/검색어" (커서 앞, 공백 바로 뒤의 /): 맨 앞 / 는 skillQueryOf가 맡음
export type InlineSkillQuery = { readonly query: string; readonly start: number };

/**
 * 글 중간 스킬 검색어 (@ 멘션과 같은 규칙): "리뷰해줘 /co" → co
 * 경로처럼 / 가 다시 나오면 아님 ("a /tmp/x")
 * @param caret - 커서 위치
 * @returns 검색어와 / 의 위치, 아니면 null
 */
export const inlineSkillQueryOf = (text: string, caret: number): InlineSkillQuery | null => {
  const match = /\s\/([^\s/]*)$/.exec(text.slice(0, caret));
  return match ? { query: match[1] ?? "", start: caret - (match[1]?.length ?? 0) - 1 } : null;
};

/**
 * 글 중간 스킬 선택: "/검색어"를 "/이름 "으로 바꾼 글과 새 커서
 */
export const applyInlineSkill = (
  text: string,
  inline: InlineSkillQuery,
  caret: number,
  name: string,
): { readonly text: string; readonly caret: number } => {
  const inserted = `/${name} `;
  return {
    text: `${text.slice(0, inline.start)}${inserted}${text.slice(caret)}`,
    caret: inline.start + inserted.length,
  };
};

// 입력 중인 명령 이름 ("/name 인자" → name)
export const commandNameOf = (text: string): string | null => /^\/([^\s]+)\s/.exec(text)?.[1] ?? null;

// 플러그인 스킬 이름 분리 ("superpowers:brainstorming" → superpowers · brainstorming)
export const splitSkillName = (name: string): { readonly namespace: string | null; readonly base: string } => {
  const index = name.indexOf(":");
  return index > 0 ? { namespace: name.slice(0, index), base: name.slice(index + 1) } : { namespace: null, base: name };
};

const SOURCE_SECTION: Readonly<Record<SkillSource, string>> = {
  project: "프로젝트",
  user: "사용자",
  plugin: "플러그인",
  builtin: "내장",
  app: "앱",
};

// 팔레트 섹션 제목: 플러그인은 네임스페이스까지 ("플러그인 · superpowers")
export const skillSectionOf = (entry: SkillEntry): string => {
  const { namespace } = splitSkillName(entry.name);
  return entry.source === "plugin" && namespace
    ? `${SOURCE_SECTION.plugin} · ${namespace}`
    : SOURCE_SECTION[entry.source];
};

/**
 * 검색어 일치 구간 (대소문자 무시, 첫 일치)
 * @returns [시작, 끝) 또는 null
 */
export const matchRange = (text: string, needle: string): readonly [number, number] | null => {
  const start = needle ? text.toLowerCase().indexOf(needle.toLowerCase()) : -1;
  return start >= 0 ? [start, start + needle.length] : null;
};

/**
 * 맞는 명령이 없을 때 ⏎를 막을지 (목업 07-06b "실수 방지"): 오타 명령이 Claude에게 글로 가지 않게
 * 세션 전에는 기본 명령 목록을 몰라 막지 않음(터미널 전용과 맞을 때만), 경로처럼 보이면("/" "." 포함) 글로 봄
 * @param query - "/" 뒤 입력
 */
export const blocksUnknownCommand = (query: string, sessionStarted: boolean): boolean =>
  /^[^/.\s]+$/.test(query) && (sessionStarted || terminalOnlyMatches(query).length > 0);

/**
 * 입력과 맞는 터미널 전용 명령 (목업 07-05 "터미널에서만 사용 가능"): 팔레트에서 빼 두었지만
 * "/login"을 쳤을 때 "맞는 명령이 없습니다"만 보이면 없는 명령으로 오해함 — 어디서 쓰는지 알려 줄 때 씀
 * @param query - "/" 뒤 입력 (비어 있으면 없음)
 */
export const terminalOnlyMatches = (query: string): readonly string[] => {
  const needle = query.trim().toLowerCase();
  return needle === ""
    ? []
    : [...TERMINAL_ONLY].filter((name) => name.startsWith(needle) && !isAppCommand(name)).sort();
};
