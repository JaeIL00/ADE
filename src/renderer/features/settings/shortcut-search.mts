import { SCOPE_NOTE, SHORTCUTS, SHORTCUT_GROUPS, type ShortcutId, formatShortcut } from "#shared/shortcuts.mts";

export type ShortcutGroupView = { readonly label: string; readonly ids: readonly ShortcutId[] };

// 키 이름 → 기호 ("cmd+shift+n" → "⌘⇧n"): 기호를 타이핑하기 어려워 영어 이름으로도 찾게
const KEY_WORDS: readonly (readonly [RegExp, string])[] = [
  [/cmd|command/g, "⌘"],
  [/shift/g, "⇧"],
  [/opt(ion)?|alt/g, "⌥"],
  [/ctrl|control/g, "⌃"],
];

const normalize = (text: string): string =>
  KEY_WORDS.reduce((acc, [pattern, symbol]) => acc.replace(pattern, symbol), text.toLowerCase()).replace(/[\s+]/g, "");

// 키가 있는 항목만 (설정 단축키 목록과 같은 기준)
const withKeys = (ids: readonly ShortcutId[]): readonly ShortcutId[] =>
  ids.filter((id) => SHORTCUTS[id].keys.length > 0);

/**
 * 단축키 목록 검색: 이름·키 표기·쓰는 곳으로, 묶음 이름이 맞으면 묶음 전체
 * @param query - 검색어 (빈 문자열이면 전체)
 * @returns 맞는 항목이 있는 묶음만 (원래 순서)
 */
export const filterShortcutGroups = (query: string): readonly ShortcutGroupView[] => {
  const needle = normalize(query);
  const matches = (id: ShortcutId): boolean =>
    [SHORTCUTS[id].label, formatShortcut(id), SCOPE_NOTE[SHORTCUTS[id].scope] ?? ""].some((text) =>
      normalize(text).includes(needle),
    );
  return SHORTCUT_GROUPS.map((group) => ({
    label: group.label,
    ids: withKeys(group.ids).filter((id) => needle === "" || normalize(group.label).includes(needle) || matches(id)),
  })).filter((group) => group.ids.length > 0);
};
