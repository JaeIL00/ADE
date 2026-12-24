import type { ProjectPath } from "#shared/domain/brand.mts";
import type { TreeEntry } from "#shared/domain/fs.mts";
import type { GitFileStatus } from "#shared/domain/git.mts";
import type { IconConcept } from "../../theme/icons.tsx";

// DS 3.6 배지: 수정·추가·미추적·삭제·이름 변경·충돌
export type GitBadge = "M" | "A" | "U" | "D" | "R" | "!";

// 배지별 글자 색 (DS 3.6: 색과 문자를 항상 함께) — 탐색기·Git 패널·턴 변경 요약이 같은 값
export const GIT_BADGE_TEXT: Readonly<Record<GitBadge, string>> = {
  M: "text-git-modified",
  A: "text-git-added",
  U: "text-git-untracked",
  D: "text-git-deleted",
  R: "text-git-renamed",
  "!": "text-git-conflict",
};

// 배지 모양 (Git 패널·턴 요약): 한 글자는 작고 U·M이 헷갈려, 색약·흑백에서도 구별되는 사각 글리프로 (GitHub Desktop·Sourcetree)
// 미추적·추가는 같은 +: 어느 목록(Changes·Staged)에 있는지가 차이를 말함
export const GIT_BADGE_ICON: Readonly<Record<GitBadge, IconConcept>> = {
  M: "gitModified",
  A: "gitAdded",
  U: "gitAdded",
  D: "gitDeleted",
  R: "gitRenamed",
  "!": "gitConflict",
};

// 배지 뜻 (글자 하나로는 읽기 프로그램·처음 보는 사람이 알 수 없음 — 툴팁·이름)
export const GIT_BADGE_LABEL: Readonly<Record<GitBadge, string>> = {
  M: "수정됨",
  A: "추가됨",
  U: "새 파일",
  D: "삭제됨",
  R: "이름 바뀜",
  "!": "충돌",
};

// 폴더 표시에서 우선하는 순서 (앞일수록 강함)
const BADGE_PRIORITY: readonly GitBadge[] = ["!", "D", "R", "A", "U", "M"];

const stronger = (a: GitBadge | null, b: GitBadge | null): GitBadge | null =>
  a === null ? b : b === null ? a : BADGE_PRIORITY.indexOf(a) <= BADGE_PRIORITY.indexOf(b) ? a : b;

/**
 * 파일 하나의 Git 배지 (index·worktree 중 강한 쪽, 무시 파일은 null)
 */
export const gitBadgeOf = (status: GitFileStatus): GitBadge | null => {
  const changes = [status.index, status.worktree];
  return status.conflict
    ? "!"
    : changes.includes("deleted")
      ? "D"
      : changes.includes("renamed")
        ? "R"
        : changes.includes("added")
          ? "A"
          : changes.includes("untracked")
            ? "U"
            : changes.includes("modified") || changes.includes("copied")
              ? "M"
              : null;
};

export type GitIndex = {
  readonly badge: ReadonlyMap<ProjectPath, GitBadge>;
  // 폴더 → 자손 중 가장 강한 배지 (루트 "" 포함)
  readonly descendantBadge: ReadonlyMap<ProjectPath, GitBadge>;
};

// 경로를 담은 폴더 목록, 루트 제외 ("src/api/a.ts" → "src", "src/api")
export const parentDirsOf = (path: ProjectPath): readonly ProjectPath[] => {
  const parts = path.split("/").slice(0, -1);
  return parts.map((_, index) => parts.slice(0, index + 1).join("/")) as ProjectPath[];
};

// 경로의 조상 폴더 목록, 루트 포함 ("src/api/a.ts" → "", "src", "src/api")
const ancestorsOf = (path: ProjectPath): readonly ProjectPath[] => ["" as ProjectPath, ...parentDirsOf(path)];

/**
 * git.status 결과 → 경로별 배지와 폴더별 자손 배지
 */
export const buildGitIndex = (files: readonly GitFileStatus[]): GitIndex => {
  const badged = files.flatMap((status) => {
    const badge = gitBadgeOf(status);
    return badge ? [[status.path, badge] as const] : [];
  });
  const descendantBadge = badged.reduce((acc, [path, badge]) => {
    ancestorsOf(path).forEach((ancestor) => acc.set(ancestor, stronger(acc.get(ancestor) ?? null, badge) ?? badge));
    return acc;
  }, new Map<ProjectPath, GitBadge>());
  return { badge: new Map(badged), descendantBadge };
};

export type TreeRowModel = {
  readonly path: ProjectPath;
  readonly name: string;
  readonly type: TreeEntry["type"];
  readonly depth: number;
  readonly expanded: boolean;
  // 펼쳤지만 fs.list 결과가 아직 없음
  readonly loading: boolean;
  readonly ignored: boolean;
  readonly badge: GitBadge | null;
  // 폴더: 자손의 가장 강한 변경 (접힌 폴더에서도 변경을 알 수 있게)
  readonly descendantBadge: GitBadge | null;
  // 새 항목 이름 입력 행 (FM-06, 실제 파일 아님)
  readonly draft?: boolean;
  // 안내 행 (목업 03-10, 실제 파일 아님): 펼친 빈 폴더 "비어 있음" · 읽지 못한 폴더의 원인
  readonly note?: { readonly kind: "empty" } | { readonly kind: "error"; readonly message: string };
};

type FlattenInput = {
  readonly expanded: ReadonlySet<ProjectPath>;
  readonly entries: ReadonlyMap<ProjectPath, readonly TreeEntry[]>;
  readonly git: GitIndex;
  // 읽지 못한 폴더 → 원인
  readonly errors?: ReadonlyMap<ProjectPath, string>;
};

// 폴더 안 안내 행 (경로는 실제 파일과 겹치지 않게 NUL 붙임)
const noteRow = (dir: ProjectPath, depth: number, note: NonNullable<TreeRowModel["note"]>): TreeRowModel => ({
  path: `${dir}/\u0000${note.kind}` as ProjectPath,
  name: note.kind === "empty" ? "비어 있음" : note.message,
  type: "file",
  depth,
  expanded: false,
  loading: false,
  ignored: false,
  badge: null,
  descendantBadge: null,
  note,
});

/**
 * 펼친 폴더만 따라가며 트리를 가상 스크롤용 평면 목록으로 (순수 함수)
 * @returns 화면 순서의 행 목록
 */
export const flattenTree = ({ expanded, entries, git, errors }: FlattenInput): readonly TreeRowModel[] => {
  const walk = (dir: ProjectPath, depth: number): readonly TreeRowModel[] =>
    (entries.get(dir) ?? []).flatMap((entry) => {
      const isDir = entry.type === "dir";
      const open = isDir && expanded.has(entry.path);
      const failed = open ? errors?.get(entry.path) : undefined;
      const row: TreeRowModel = {
        path: entry.path,
        name: entry.name,
        type: entry.type,
        depth,
        expanded: open,
        loading: open && !entries.has(entry.path) && failed === undefined,
        ignored: entry.ignored,
        badge: isDir ? null : (git.badge.get(entry.path) ?? null),
        descendantBadge: isDir ? (git.descendantBadge.get(entry.path) ?? null) : null,
      };
      const note =
        failed !== undefined
          ? noteRow(entry.path, depth + 1, { kind: "error", message: failed })
          : open && entries.get(entry.path)?.length === 0
            ? noteRow(entry.path, depth + 1, { kind: "empty" })
            : null;
      return open ? [row, ...walk(entry.path, depth + 1), ...(note ? [note] : [])] : [row];
    });
  return walk("" as ProjectPath, 0);
};

/**
 * 전체 펼치기 다음 단계: 불러온 목록 중 아직 접힌 폴더 (무시 폴더는 제외, node_modules 등)
 * @returns 새로 펼칠 폴더 목록
 */
export const expandableDirs = (
  entries: ReadonlyMap<ProjectPath, readonly TreeEntry[]>,
  expanded: ReadonlySet<ProjectPath>,
): readonly ProjectPath[] =>
  [...entries.values()]
    .flat()
    .filter((entry) => entry.type === "dir" && !entry.ignored && !expanded.has(entry.path))
    .map((entry) => entry.path);

// 펼쳤지만 fs.list 결과를 기다리는 폴더가 있는지
export const hasPendingDirs = (
  entries: ReadonlyMap<ProjectPath, readonly TreeEntry[]>,
  expanded: ReadonlySet<ProjectPath>,
  // 읽지 못한 폴더는 기다리지 않음 (전체 펼치기가 끝나지 않던 문제)
  errors: ReadonlyMap<ProjectPath, string> = new Map(),
): boolean => [...expanded].some((dir) => !entries.has(dir) && !errors.has(dir));
