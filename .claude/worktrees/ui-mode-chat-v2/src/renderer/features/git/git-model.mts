import type { ProjectPath } from "#shared/domain/brand.mts";
import { relativeTimeText } from "#shared/domain/time-text.mts";
import type { GitBranch, GitChange, GitFileStatus } from "#shared/domain/git.mts";
import { type GitBadge, gitBadgeOf } from "../explorer/tree-model.mts";
import { type PathTreeNode, buildPathTree, leavesOf } from "../../lib/path-tree.mts";

export type GitFileRow = {
  readonly path: ProjectPath;
  readonly origPath?: ProjectPath;
  readonly name: string;
  readonly dir: string;
  readonly badge: GitBadge;
};

// 변경 종류 → 배지 (DS 3.6)
const CHANGE_BADGE: Partial<Readonly<Record<GitChange, GitBadge>>> = {
  modified: "M",
  added: "A",
  untracked: "U",
  deleted: "D",
  renamed: "R",
  copied: "A",
};

const rowOf = (file: GitFileStatus, badge: GitBadge): GitFileRow => {
  const slash = file.path.lastIndexOf("/");
  return {
    path: file.path,
    ...(file.origPath ? { origPath: file.origPath } : {}),
    name: file.path.slice(slash + 1),
    dir: slash > 0 ? file.path.slice(0, slash) : "",
    badge,
  };
};

/**
 * git.status 파일 → Merge Changes·Staged·Changes 목록 (GT-02): 인덱스·작업 트리 둘 다 바뀐 파일은 양쪽에 표시
 * 충돌 파일은 해결(stage) 전까지 Merge Changes에만
 */
export const splitGitFiles = (files: readonly GitFileStatus[]) => ({
  conflicts: files.filter((file) => file.conflict).map((file) => rowOf(file, "!")),
  staged: files.flatMap((file) => {
    const badge = !file.conflict ? CHANGE_BADGE[file.index] : undefined;
    return badge ? [rowOf(file, badge)] : [];
  }),
  changes: files.flatMap((file) => {
    const badge = !file.conflict ? CHANGE_BADGE[file.worktree] : undefined;
    return badge ? [rowOf(file, badge)] : [];
  }),
});

// 트리 보기 행 (백로그 1): 폴더는 접기·일괄 동작, 파일은 목록 행과 같음
export type GitTreeRow =
  | {
      readonly kind: "dir";
      readonly key: string;
      readonly name: string;
      readonly depth: number;
      readonly expanded: boolean;
      // 폴더 아래 파일 경로 (폴더 단위 stage·unstage·되돌리기)
      readonly paths: readonly ProjectPath[];
    }
  | { readonly kind: "file"; readonly key: string; readonly depth: number; readonly row: GitFileRow };

const flattenGitTree = (
  nodes: readonly PathTreeNode<GitFileRow>[],
  collapsed: ReadonlySet<string>,
  section: string,
  depth: number,
): readonly GitTreeRow[] =>
  nodes.flatMap((node): readonly GitTreeRow[] => {
    const key = `${section}:${node.path}`;
    const expanded = !collapsed.has(key);
    return node.kind === "leaf"
      ? [{ kind: "file", key, depth, row: node.value }]
      : [
          { kind: "dir", key, name: node.name, depth, expanded, paths: leavesOf(node).map((row) => row.path) },
          ...(expanded ? flattenGitTree(node.children, collapsed, section, depth + 1) : []),
        ];
  });

/**
 * 섹션 목록 → 트리 행 (접힌 폴더의 자식은 뺌)
 * @param section - 접힘 key 접두 (같은 폴더라도 섹션마다 따로 접음)
 */
export const gitTreeRows = (
  rows: readonly GitFileRow[],
  collapsed: ReadonlySet<string>,
  section: string,
): readonly GitTreeRow[] =>
  flattenGitTree(
    buildPathTree(rows, (row) => row.path),
    collapsed,
    section,
    0,
  );

// 변경이 있는 파일 수 (staged·unstaged 중복 없이, 무시 파일 제외)
export const changedFileCount = (files: readonly GitFileStatus[]): number =>
  files.filter((file) => gitBadgeOf(file) !== null).length;

// 커밋 제목 권장 길이 (DS 11.13)
export const SUBJECT_LIMIT = 72;

// Claude와 함께 쓴 커밋 표시 (CM-07, 목업 08-06): GitHub이 공동 작성자로 보이는 트레일러
export const CO_AUTHOR_TRAILER = "Co-Authored-By: Claude <noreply@anthropic.com>";

/**
 * 커밋 직전 메시지 끝에 Co-Authored-By 줄 (이미 있으면 그대로 — 두 번 붙지 않게)
 * @param on - 커밋 방식 메뉴의 "Co-Authored-By 줄 추가"
 */
export const withCoAuthor = (message: string, on: boolean): string =>
  !on || message.includes(CO_AUTHOR_TRAILER) ? message : `${message.trimEnd()}\n\n${CO_AUTHOR_TRAILER}`;

// 첫 줄이 권장 길이를 넘는 위치 (넘지 않으면 null)
export const firstLineOverflow = (message: string): number | null => {
  const firstLine = message.split("\n")[0] ?? "";
  return firstLine.length > SUBJECT_LIMIT ? SUBJECT_LIMIT : null;
};

// 원격과 맞추는 다음 동작 하나 (없으면 null)
export type SyncAction =
  | { readonly kind: "pull"; readonly count: number }
  | { readonly kind: "push"; readonly count: number }
  | { readonly kind: "publish" };

/**
 * 동기화 버튼이 보여 줄 동작: 받을 커밋이 있으면 풀 먼저 (푸시는 거부되므로), upstream이 없으면 게시
 * @returns detached이거나 맞춰져 있으면 null
 */
export const syncActionOf = (branch: GitBranch | undefined, noRemote = false): SyncAction | null =>
  !branch || branch.detached
    ? null
    : !branch.upstream
      ? // 원격이 없으면 게시할 곳이 없음 (누르면 반드시 실패하는 버튼을 보이지 않음)
        noRemote
        ? null
        : { kind: "publish" }
      : branch.behind > 0
        ? { kind: "pull", count: branch.behind }
        : branch.ahead > 0
          ? { kind: "push", count: branch.ahead }
          : null;

/**
 * 커밋 시각 (목업 08): 앱 공통 상대 시각 (DS 13.3)
 * @param seconds - 커밋 시각 (초)
 */
export const commitTimeLabel = (seconds: number, now: Date): string => relativeTimeText(seconds * 1000, now.getTime());

// 브랜치 게시 확인 시트 (목업 08-10): 대상 원격·브랜치와 그대로 실행할 명령
export type PublishPlan = { readonly description: string; readonly command: string };

/**
 * @param target - Host가 고른 게시 대상 (원격 이름이 origin이 아닐 수 있음)
 */
export const publishPlanOf = (target: { readonly remote: string; readonly branch: string }): PublishPlan => ({
  description: `${target.branch} 브랜치가 아직 원격에 없습니다. ${target.remote}/${target.branch}에 upstream을 설정하고 푸시합니다.`,
  command: `git push --set-upstream ${target.remote} ${target.branch}`,
});

// .gitignore가 없을 때 만들 기본값 (목업 08-13): 의존성·빌드 결과·로그·환경 파일 — 프로젝트 종류와 상관없이 흔한 것만
export const GITIGNORE_DEFAULT = [
  "node_modules/",
  "dist/",
  "build/",
  "out/",
  "coverage/",
  ".DS_Store",
  "*.log",
  ".env",
  ".env.local",
  "",
].join("\n");

/**
 * .gitignore를 만들자고 할지: 추적하지 않는 파일이 있는데 루트에 .gitignore가 없을 때 (있는지 모르면 묻지 않음)
 * node_modules가 통째로 Changes에 올라와 실수로 커밋되던 것을 막음
 */
export const suggestsGitignore = (files: readonly GitFileStatus[], hasGitignore: boolean | null): boolean =>
  hasGitignore === false && files.some((file) => file.worktree === "untracked");

// 섹션 하나에 처음 그리는 행 수 (큰 변경에서 DOM이 수만 개로 불지 않게, 나머지는 "더 보기")
export const SECTION_ROW_LIMIT = 500;

/**
 * 앞에서부터 limit개만 그림
 * @returns 그릴 항목과 남은 수
 */
export const limitRows = <T,>(
  items: readonly T[],
  limit: number,
): { readonly shown: readonly T[]; readonly hidden: number } => ({
  shown: items.slice(0, limit),
  hidden: Math.max(items.length - limit, 0),
});
