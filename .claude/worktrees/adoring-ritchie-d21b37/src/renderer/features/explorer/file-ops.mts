import { SHORTCUTS, type ShortcutId } from "#shared/shortcuts.mts";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { ContextMenuItem } from "#shared/ipc/main.contract.mts";
import { parentDirOf } from "../../queries/workspace-events.mts";
import type { TreeRowModel } from "./tree-model.mts";

// 인라인 이름 입력 상태 (FM-06): 새 항목 또는 이름 변경
export type TreeEdit =
  | { readonly kind: "create"; readonly parent: ProjectPath; readonly type: "file" | "dir" }
  | { readonly kind: "rename"; readonly path: ProjectPath };

// 탐색기 파일 동작 (우클릭 메뉴 id와 단축키 공용)
export type FileCommand =
  | "newFile"
  | "newFolder"
  | "reveal"
  | "openInTerminal"
  | "copyPath"
  | "copyRelativePath"
  | "attach"
  | "collapseChildren"
  | "rename"
  | "trash";

// 경로의 마지막 이름
export const baseNameOf = (path: ProjectPath): string => path.slice(path.lastIndexOf("/") + 1);

// 폴더 + 이름 → 프로젝트 경로 (루트는 "")
export const joinPath = (dir: ProjectPath, name: string): ProjectPath => (dir ? `${dir}/${name}` : name) as ProjectPath;

// 프로젝트 경로 → 절대 경로 (경로 복사용)
export const absolutePathOf = (root: string, path: ProjectPath): string => (path ? `${root}/${path}` : root);

/**
 * 새 항목을 만들 폴더: 폴더는 자신, 파일은 부모, 선택 없으면 루트
 */
export const targetDirOf = (row: Pick<TreeRowModel, "path" | "type"> | null): ProjectPath =>
  row === null ? ("" as ProjectPath) : row.type === "dir" ? row.path : parentDirOf(row.path);

/**
 * 입력한 이름 검사 ("a/b.ts"처럼 하위 폴더 포함은 허용)
 * @returns 오류 문구, 문제없으면 null
 */
export const nameError = (name: string): string | null => {
  const parts = name.split("/");
  return name.trim() === ""
    ? "이름을 입력하세요."
    : name.startsWith("/") || name.endsWith("/")
      ? "이름은 /로 시작하거나 끝날 수 없습니다."
      : name.includes("\\")
        ? "이름에 \\를 쓸 수 없습니다."
        : parts.some((part) => part === "" || part === "." || part === "..")
          ? "빈 이름이나 ., ..는 쓸 수 없습니다."
          : null;
};

// 입력 중 안내 (목업 03-07 C): 확정을 막는 오류 · 알리기만 하는 정보
export type NameIssue = { readonly tone: "error" | "info"; readonly text: string };

/**
 * 입력 중 실시간 검사: 같은 폴더 이름 충돌 → 숨김 이름 안내 (형식 오류는 확정할 때 nameError)
 * macOS 기본 볼륨은 대소문자를 구분하지 않아 "button.tsx"도 "Button.tsx"와 충돌
 * @param siblings - 대상 폴더 항목 (아직 못 읽었으면 빈 목록)
 * @param target - 만들 항목 종류, 이름을 바꾸면 지금 이름 (자기 자신·대소문자만 바꾸기는 충돌 아님)
 */
export const nameIssue = (
  name: string,
  siblings: readonly { readonly name: string; readonly type: string }[],
  target: { readonly type: "file" | "dir"; readonly current: string | null },
): NameIssue | null => {
  const parts = name.trim().split("/");
  const first = (parts[0] ?? "").toLowerCase();
  const last = parts.at(-1) ?? "";
  const nested = parts.length > 1;
  // "forms/Field.tsx"는 있는 폴더 안에 만드는 것이라 폴더와는 충돌 아님
  const clash = siblings.find(
    (entry) =>
      entry.name.toLowerCase() === first &&
      entry.name.toLowerCase() !== target.current?.toLowerCase() &&
      !(nested && entry.type === "dir"),
  );
  const noun = nested || target.type === "file" ? "파일" : "폴더";
  return first === ""
    ? null
    : clash
      ? {
          tone: "error",
          text: `‘${clash.name}’ ${clash.type === "dir" ? "폴더가" : "파일이"} 이 폴더에 이미 있습니다. 다른 이름을 입력하세요.`,
        }
      : last.length > 1 && last.startsWith(".") && last !== target.current
        ? {
            tone: "info",
            text: `숨김 ${noun}로 ${target.current === null ? "만들어집니다" : "바뀝니다"}.`,
          }
        : null;
};

/**
 * 끌어 놓기 가능 여부: 같은 폴더로, 자기 자신이나 하위 폴더로는 못 옮김
 */
export const canMoveInto = (from: ProjectPath, dir: ProjectPath): boolean =>
  parentDirOf(from) !== dir && dir !== from && !dir.startsWith(`${from}/`);

/**
 * 여럿을 한 폴더로 옮길 때 실제로 옮길 것 (NB): 옮길 수 있는 것만, 함께 고른 폴더 안의 항목은 폴더와 함께 가므로 뺌
 */
export const movablePaths = (paths: readonly ProjectPath[], dir: ProjectPath): readonly ProjectPath[] =>
  paths.filter(
    (path) => canMoveInto(path, dir) && !paths.some((other) => other !== path && path.startsWith(`${other}/`)),
  );

/**
 * 이동·이름 변경 후 경로 다시 매기기 (펼친 폴더·선택 유지)
 * @returns 바뀐 경로, from 밖이면 그대로
 */
export const remapPath = (path: ProjectPath, from: ProjectPath, to: ProjectPath): ProjectPath =>
  path === from ? to : path.startsWith(`${from}/`) ? (`${to}${path.slice(from.length)}` as ProjectPath) : path;

// 이름 입력 행의 가짜 경로 (실제 경로와 겹치지 않는 키)
export const DRAFT_SUFFIX = "\u0000new";

/**
 * 새 항목 입력 행을 부모 폴더 바로 아래에 끼움 (VS Code 방식)
 * @returns 입력 행이 들어간 새 목록
 */
export const insertDraftRow = (rows: readonly TreeRowModel[], edit: TreeEdit | null): readonly TreeRowModel[] => {
  const parentIndex = edit?.kind === "create" && edit.parent ? rows.findIndex((row) => row.path === edit.parent) : -1;
  const depth = parentIndex >= 0 ? (rows[parentIndex]?.depth ?? 0) + 1 : 0;
  return edit?.kind !== "create" || (edit.parent !== "" && parentIndex < 0)
    ? rows
    : [
        ...rows.slice(0, parentIndex + 1),
        {
          path: `${edit.parent}${DRAFT_SUFFIX}` as ProjectPath,
          name: "",
          type: edit.type,
          depth,
          expanded: false,
          loading: false,
          ignored: false,
          badge: null,
          descendantBadge: null,
          draft: true,
        },
        ...rows.slice(parentIndex + 1),
      ];
};

// 메뉴에 표시할 키 (단축키 단일 원천, 설정 › 단축키 "탐색기"와 같은 값)
const keyOf = (id: ShortcutId): string | undefined => SHORTCUTS[id].keys[0]?.[0];

// 메뉴 항목 헬퍼
const item = (id: FileCommand, label: string, accelerator?: string, enabled = true): ContextMenuItem => ({
  type: "item",
  id,
  label,
  ...(accelerator ? { accelerator } : {}),
  ...(enabled ? {} : { enabled: false }),
});
const SEPARATOR: ContextMenuItem = { type: "separator" };

/**
 * 탐색기 우클릭 메뉴 (D3 네이티브): 행이 없으면 프로젝트 루트용
 */
/**
 * 탐색기 우클릭 메뉴 (목업 03-06·06b): 폴더에서만 "터미널에서 열기"·"하위 모두 접기"
 * @param row - 우클릭한 행 (빈 곳이면 null)
 * @param hasOpenChildren - 그 폴더 안에 펼친 하위 폴더가 있는지 (없으면 "하위 모두 접기" 비활성 — 숨기지 않아 메뉴 위치가 그대로)
 */
export const explorerMenuItems = (row: TreeRowModel | null, hasOpenChildren = false): readonly ContextMenuItem[] => [
  item("newFile", "새 파일…"),
  item("newFolder", "새 폴더…"),
  SEPARATOR,
  item("reveal", "Finder에서 보기"),
  // 폴더: 그 폴더에서 새 셸 (모노레포 하위 패키지에서 명령을 돌릴 때 cd 없이, VS Code "통합 터미널에서 열기")
  ...(row?.type === "dir" ? [item("openInTerminal", "터미널에서 열기")] : []),
  item("copyPath", "경로 복사", keyOf("explorer.copyPath")),
  ...(row ? [item("copyRelativePath", "상대 경로 복사", keyOf("explorer.copyRelativePath"))] : []),
  // 대화 입력창에 첨부 (FM-07, 끌어 놓기와 같은 결과) — 폴더도 @경로/ 참조로 (목업 03-09b)
  ...(row ? [SEPARATOR, item("attach", "채팅에 첨부", keyOf("explorer.attach"))] : []),
  ...(row?.type === "dir" ? [SEPARATOR, item("collapseChildren", "하위 모두 접기", undefined, hasOpenChildren)] : []),
  ...(row
    ? [
        SEPARATOR,
        item("rename", "이름 변경…", keyOf("explorer.rename")),
        item("trash", "휴지통으로 이동", keyOf("explorer.trash")),
      ]
    : []),
];

/**
 * 여럿 고른 채 우클릭한 메뉴 (목업 03-06b 다중 선택): 개수를 라벨에, 하나에만 맞는 동작(새 항목·이름 변경)은 숨기지 않고 비활성
 * @param count - 고른 항목 수 (폴더도 @경로/로 첨부)
 */
export const explorerMultiMenuItems = (count: number): readonly ContextMenuItem[] => [
  item("newFile", "새 파일…", undefined, false),
  item("newFolder", "새 폴더…", undefined, false),
  SEPARATOR,
  item("reveal", "Finder에서 보기"),
  item("copyPath", `경로 ${count}개 복사`, keyOf("explorer.copyPath")),
  item("copyRelativePath", `상대 경로 ${count}개 복사`, keyOf("explorer.copyRelativePath")),
  SEPARATOR,
  item("attach", `채팅에 ${count}개 첨부`, keyOf("explorer.attach")),
  SEPARATOR,
  item("rename", "이름 변경…", keyOf("explorer.rename"), false),
  item("trash", `${count}개 항목을 휴지통으로 이동`, keyOf("explorer.trash")),
];

type KeyLike = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "code">;

/**
 * 트리 단축키 → 파일 동작 (메뉴 accelerator 표시와 같은 조합)
 */
export const fileCommandOfKey = (event: KeyLike): FileCommand | null => {
  const mod = event.metaKey || event.ctrlKey;
  // ⌥ 조합은 key가 특수 문자로 바뀌므로 물리 키(code)로 판정
  return event.key === "F2" && !mod
    ? "rename"
    : mod && !event.altKey && event.key === "Backspace"
      ? "trash"
      : mod && event.shiftKey && !event.altKey && event.code === "KeyL"
        ? "attach"
        : mod && event.altKey && event.code === "KeyC"
          ? event.shiftKey
            ? "copyRelativePath"
            : "copyPath"
          : null;
};

// 휴지통 확인에 쓰는 사실 (목업 03-08): 대상 안에 무엇이 있는지
export type TrashFacts = {
  readonly isDir: boolean;
  // 커밋하지 않은 변경이 있는 파일 수 (대상 자신 또는 안쪽)
  readonly changed: number;
  // 이번 대화에서 Claude가 고친 파일 수
  readonly touched: number;
  // 닫힐 탭 (저장한 탭) · 남을 탭 (저장하지 않은 탭은 '삭제됨'으로 남음)
  readonly openTabs: number;
  readonly dirtyTabs: number;
  // 옮길 항목 수 (다중 선택, 목업 03-06b) — 둘 이상이면 개수로 말함
  readonly count?: number;
};

// 경로가 대상 자신이거나 그 안인지
export const isWithin = (path: string, target: string): boolean => path === target || path.startsWith(`${target}/`);

/**
 * 휴지통 확인 설명 (목업 03-08): 되살리는 법 + 이 항목에만 해당하는 부수 효과 (조건부 경고)
 * 일반 문구("폴더라면 …")는 무엇이 사라지는지 말하지 않았음
 */
export const trashDescription = (facts: TrashFacts): string => {
  // 폴더이거나 여럿이면 "파일 N개", 파일 하나면 "이 파일"로
  const many = facts.isDir || (facts.count ?? 1) > 1;
  return [
    facts.isDir ? "폴더 안의 파일도 함께 옮겨집니다." : null,
    "Finder의 휴지통에서 되살릴 수 있습니다.",
    facts.changed > 0
      ? many
        ? `커밋하지 않은 변경이 있는 파일 ${facts.changed}개가 들어 있습니다.`
        : "커밋하지 않은 변경이 있습니다."
      : null,
    facts.touched > 0
      ? many
        ? `이번 대화에서 Claude가 고친 파일 ${facts.touched}개가 들어 있습니다.`
        : "이번 대화에서 Claude가 고친 파일입니다."
      : null,
    facts.openTabs > 0 ? `열린 탭 ${facts.openTabs}개는 닫힙니다.` : null,
    facts.dirtyTabs > 0 ? `저장하지 않은 탭 ${facts.dirtyTabs}개는 남아 '삭제됨'으로 표시됩니다.` : null,
  ]
    .filter((sentence): sentence is string => sentence !== null)
    .join(" ");
};

// 휴지통 확인 제목: 하나면 이름, 여럿이면 개수 (목업 03-06b "2개 항목을 휴지통으로 이동")
export const trashTitle = (paths: readonly string[]): string =>
  paths.length > 1
    ? `${paths.length}개 항목을 휴지통으로 옮길까요?`
    : `"${(paths[0] ?? "").split("/").at(-1) ?? ""}" 항목을 휴지통으로 옮길까요?`;
