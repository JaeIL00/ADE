import { SHORTCUTS, type ShortcutId } from "../shortcuts.mts";

// 통합 커맨드 팔레트 (UX 5B): 접두어로 범위를 좁힘
export type PaletteScope = "all" | "file" | "command" | "conversation";

const PREFIX_SCOPE: Readonly<Record<string, PaletteScope>> = { "@": "file", ">": "command", "#": "conversation" };

// 입력 → 범위·검색어 ("> 커밋" → command · "커밋")
export const paletteScopeOf = (input: string): { readonly scope: PaletteScope; readonly query: string } => {
  const scope = PREFIX_SCOPE[input.charAt(0)];
  return scope ? { scope, query: input.slice(1).trim() } : { scope: "all", query: input.trim() };
};

// 팔레트에서 실행할 수 있는 명령: 메뉴에 있는 전역 명령 (팔레트 자신은 제외)
const EXCLUDED: ReadonlySet<ShortcutId> = new Set(["palette.open", "file.quickOpen"]);

// 편집기 명령 (메뉴에는 없지만 팔레트로 찾을 수 있게 — 단축키를 몰라도): 텍스트 편집기가 열려 있을 때만 보임
export const EDITOR_PALETTE_COMMANDS: readonly ShortcutId[] = [
  "editor.gotoLine",
  "editor.nextProblem",
  "editor.toggleTabFocus",
];

// 메뉴에 있는 전역 명령 + 팔레트 전용 명령(TS 서버 재시작·권한 규칙 관리 등 — 예전엔 팔레트 전용으로 등록하고도 목록에서 빠졌음)
export const PALETTE_COMMANDS: readonly ShortcutId[] = [
  ...(Object.keys(SHORTCUTS) as ShortcutId[]).filter(
    (id) =>
      ((SHORTCUTS[id].menu && SHORTCUTS[id].scope === "global") || SHORTCUTS[id].scope === "palette") &&
      !EXCLUDED.has(id),
  ),
  ...EDITOR_PALETTE_COMMANDS,
];

// 라벨 포함 검색 (대소문자 무시), 앞부분 일치 먼저
export const filterByLabel = <T,>(items: readonly T[], labelOf: (item: T) => string, query: string): readonly T[] => {
  const needle = query.toLowerCase();
  const scored = items.flatMap((item) => {
    const index = labelOf(item).toLowerCase().indexOf(needle);
    return index < 0 ? [] : [{ item, index }];
  });
  return scored.toSorted((a, b) => Number(a.index > 0) - Number(b.index > 0)).map((entry) => entry.item);
};

// 범위별 섹션 최대 개수: 전체 범위는 섹션마다 조금씩, 좁힌 범위는 많이
export const sectionLimit = (scope: PaletteScope, section: Exclude<PaletteScope, "all">): number =>
  scope === "all" ? 5 : scope === section ? 50 : 0;

// 최근 명령 최대 개수 (전체 범위 명령 섹션 개수와 같게)
export const MAX_RECENT_COMMANDS = 5;

// 최근 명령 기록: 맨 앞으로, 중복 없이, 최대 개수까지
export const touchRecentCommand = (recent: readonly string[], id: ShortcutId): readonly string[] =>
  [id, ...recent.filter((entry) => entry !== id)].slice(0, MAX_RECENT_COMMANDS);

// 빈 검색의 명령 순서: 최근 실행한 명령(최근 순) 먼저, 나머지는 원래 순서. 없어진 명령 id는 버림
export const recentFirst = (
  commands: readonly ShortcutId[],
  recent: readonly string[],
): { readonly recent: readonly ShortcutId[]; readonly rest: readonly ShortcutId[] } => {
  const known = recent.filter((id): id is ShortcutId => commands.includes(id as ShortcutId));
  return { recent: known, rest: commands.filter((id) => !known.includes(id)) };
};

/**
 * ⌘P 최근 연 파일 섹션 (목업 03-05): 빈 검색이면 최근 파일 전부, 검색어가 있으면 맞는 것 최대 3개를 결과 앞에
 * @param recent - 최근 연 파일 (최신 먼저)
 * @param current - 지금 보고 있는 파일 (다시 여는 의미가 없어 뺌)
 * @returns 보일 최근 파일
 */
export const recentFilesFor = (
  recent: readonly string[],
  current: string | null,
  query: string,
  limit: number,
): readonly string[] => {
  const others = recent.filter((path) => path !== current);
  return query === "" ? others.slice(0, limit) : filterByLabel(others, (path) => path, query).slice(0, 3);
};

/**
 * ⌘P "Claude가 수정한 파일" 섹션 (목업 03-05b): 이 대화의 턴들이 바꾼 파일, 최근 턴 먼저 · 중복 없이
 * @param turns - 턴마다 바꾼 파일 (오래된 턴 먼저)
 * @param exclude - 이미 보이는 파일 (지금 파일·최근 연 파일)
 */
export const touchedFilesFor = (
  turns: readonly (readonly string[])[],
  exclude: readonly string[],
  limit: number,
): readonly string[] =>
  [...new Set(turns.toReversed().flat())].filter((path) => !exclude.includes(path)).slice(0, limit);

/**
 * ⌘P ":12" 줄 이동 (목업 03-05): "greet:12" → 파일 검색 "greet" + 12행, ":12" → 지금 파일 12행
 * @returns query - 줄 번호를 뺀 파일 검색어, line - 1부터 (없으면 null)
 */
export const lineTargetOf = (query: string): { readonly query: string; readonly line: number | null } => {
  const match = /^(.*):(\d+)$/.exec(query);
  const line = match ? Number(match[2]) : 0;
  return match && line > 0 ? { query: (match[1] ?? "").trim(), line } : { query, line: null };
};
