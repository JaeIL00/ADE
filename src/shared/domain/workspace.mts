import { z } from "zod";
import { type Migration, migrateVersioned } from "./migrate.mts";
import { DEFAULT_REVIEW_SKILLS } from "./review-request.mts";
import { nameFromBranch } from "./workspace-slug.mts";

// 작업 공간 (설계 PARALLEL-WORKTREE-UX v0.4): 폴더 1개 + 브랜치 1개 + 그 폴더의 대화들
// 저장소 폴더도 워크트리 폴더도 화면에서는 똑같이 "브랜치" 하나 (v0.4: 메인 체크아웃 개념 없음)

// 저장소 폴더 작업 공간 (창이 처음 연 폴더, 내부 구현용 — 화면에서는 다른 작업 공간과 같은 "브랜치")
// git이 본 폴더의 worktree는 지울 수 없어 보관·삭제만 막음. 값은 기존 workspaces.json 호환으로 "main"
export const PRIMARY_WORKSPACE_ID = "main";

// 정체성 색 개수 (--ws-1 … --ws-6, 저장소 폴더 작업 공간도 같은 색 중 하나)
export const WORKSPACE_COLORS = 6;

// 레일에 ⌃1~9로 바로 갈 수 있는 수
export const MAX_NUMBERED_WORKSPACES = 9;

// 작업 공간 메모 최대 길이 (보류 사유 등)
export const MAX_WORKSPACE_NOTE = 1000;
export const MAX_ARCHIVE_SUMMARY = 300;

const AbsolutePath = z.string().refine((path) => path.startsWith("/"), "절대 경로여야 합니다.");

// 워크트리 작업 공간 하나 (workspaces.json에 저장, 저장소 폴더 작업 공간은 primary에 색·순서만)
export const WorkspaceRecordSchema = z.object({
  id: z.string().min(1).max(64),
  // 화면 이름 (slug, 예: token-refresh)
  name: z.string().min(1).max(80),
  path: AbsolutePath,
  branch: z.string().min(1).max(200),
  // 만들 때 브랜치 (작업 공간 안에서 브랜치를 바꾸면 branch만 따라감, 예전 기록은 null = branch와 같음)
  originBranch: z.string().max(200).nullable().default(null),
  // 기준 브랜치 (비교·병합 대상, 모르면 null)
  base: z.string().max(200).nullable(),
  color: z.number().int().min(1).max(WORKSPACE_COLORS),
  createdAt: z.number(),
  // 보관: 폴더는 지웠고 브랜치·대화 기록은 남음
  archived: z.boolean().default(false),
  archivedAt: z.number().nullable().default(null),
  // 삭제함: 폴더·브랜치는 지웠고 대화 기록만 보관됨 목록에 (다시 열 수 없음)
  deleted: z.boolean().default(false),
  // 앱 밖에서 만든 worktree (E4)
  external: z.boolean().default(false),
  // 레일 순서 (작을수록 위)
  order: z.number(),
  lastEnteredAt: z.number().nullable().default(null),
  // 만들 때 맡긴 일 (레일 hover 카드·개요 카드)
  firstPrompt: z.string().max(2000).nullable().default(null),
  // 사용자 메모 (보류 사유 등, 레일에 표시·hover로 내용)
  note: z.string().max(MAX_WORKSPACE_NOTE).nullable().default(null),
  // 보관할 때 남긴 한 줄 (병합된 PR 제목): 보관됨 목록에서 무슨 작업이었는지
  summary: z.string().max(MAX_ARCHIVE_SUMMARY).nullable().default(null),
});
export type WorkspaceRecord = z.infer<typeof WorkspaceRecordSchema>;

// 커밋 버튼 기본 동작 (목업 08-06: 메뉴에서 고른 방식을 기억 — ⌘⏎는 늘 커밋만)
export const COMMIT_ACTIONS = ["commit", "commitPush"] as const;

// 저장소 설정 커밋 묶음 (목업 12-15)
export const RepoCommitSettingsSchema = z.object({
  rules: z.string().default("[타입] 한국어 제목"),
  // 커밋 끝에 Claude Co-Authored-By 줄 (CM-07, 커밋 방식 메뉴에서 토글)
  coAuthor: z.boolean().default(false),
  defaultAction: z.enum(COMMIT_ACTIONS).default("commit"),
});

/**
 * 저장소 설정 (목업 12-E): 그 저장소의 모든 작업 공간에 적용. 작업 공간 만들기 값은 시트 "고급"의 마지막 선택도 여기에
 */
export const RepoSettingsSchema = z.object({
  commit: RepoCommitSettingsSchema.prefault({}),
  // 보호 브랜치 (GT-14): main·master는 항상 포함
  protectedBranches: z.array(z.string()).readonly().default([]),
  // PR 코드 리뷰 (Git 패널 [코드 리뷰]·⌥⌘R): 새 대화에서 차례로 실행할 리뷰 스킬
  reviewSkills: z
    .array(z.string().min(1))
    .min(1)
    .readonly()
    .default([...DEFAULT_REVIEW_SKILLS]),
  // 저장소 폴더에서 새 작업 공간으로 복사할 파일 (glob, 예: .env*)
  copyFiles: z.array(z.string().min(1).max(200)).max(50).readonly().default([]),
  // 작업 공간 폴더에서 실행할 설정 스크립트 (없으면 null)
  setupScript: z.string().max(2000).nullable().default(null),
  branchPrefix: z.string().max(40).default("claude/"),
  // 원격에서 기준을 먼저 가져올지
  fetchBase: z.boolean().default(true),
  // 기준 반영 방식 (Q6: 대화 중 커밋 이력을 바꾸지 않는 merge가 기본)
  syncMode: z.enum(["merge", "rebase"]).default("merge"),
  // 기준 브랜치에 병합 방식 (Q7)
  mergeMode: z.enum(["no-ff", "squash"]).default("no-ff"),
  // 검사 명령: 계획의 검증 단계와 Git 패널 [로컬 검증]에서 ADE가 순서대로 실행
  checkCommands: z.array(z.string().min(1).max(500)).max(10).readonly().default([]),
});
export type RepoSettings = z.infer<typeof RepoSettingsSchema>;
// repoSettings.update 입력: 최상위 키 단위 교체
export type RepoSettingsPatch = Partial<z.input<typeof RepoSettingsSchema>>;

export const DEFAULT_REPO_SETTINGS: RepoSettings = RepoSettingsSchema.parse({});

// 예전 전역 설정에서 옮겨 올 값 (config v1 → v2, 열어 본 저장소에 한 번 복사)
export const RepoSettingsSeedSchema = z.object({
  // 기본값을 채우지 않음 (옛 파일에 있던 값만)
  commit: z
    .object({ rules: z.string(), coAuthor: z.boolean(), defaultAction: z.enum(COMMIT_ACTIONS) })
    .partial()
    .optional(),
  protectedBranches: z.array(z.string()).optional(),
  reviewSkills: z.array(z.string().min(1)).min(1).optional(),
});
export type RepoSettingsSeed = z.infer<typeof RepoSettingsSeedSchema>;

/**
 * 씨앗 값을 저장소 설정에 입힘 (빈 저장소 초기값)
 */
export const seededRepoSettings = (seed: RepoSettingsSeed): RepoSettings =>
  RepoSettingsSchema.parse({
    ...(seed.commit ? { commit: seed.commit } : {}),
    ...(seed.protectedBranches ? { protectedBranches: seed.protectedBranches } : {}),
    ...(seed.reviewSkills ? { reviewSkills: seed.reviewSkills } : {}),
  });

export const WORKSPACES_VERSION = 1;

export const PrimaryWorkspaceSchema = z.object({
  color: z.number().int().min(1).max(WORKSPACE_COLORS),
  order: z.number(),
});
export type PrimaryWorkspace = z.infer<typeof PrimaryWorkspaceSchema>;

export const WorkspacesFileSchema = z.object({
  version: z.literal(WORKSPACES_VERSION),
  // 저장소(저장소 폴더 루트)별 워크트리 작업 공간
  repos: z.record(z.string(), z.array(WorkspaceRecordSchema).readonly()).default({}),
  // 저장소 폴더 작업 공간의 정체성 색·레일 순서 (v0.4: 다른 작업 공간과 같게)
  primary: z.record(z.string(), PrimaryWorkspaceSchema).default({}),
  // 저장소 폴더 작업 공간의 브랜치별 첫 요청 (브랜치를 바꾸면 그 브랜치의 것)
  branchPrompts: z.record(z.string(), z.record(z.string(), z.string().max(2000))).default({}),
  // 저장소 폴더 작업 공간의 브랜치별 메모
  branchNotes: z.record(z.string(), z.record(z.string(), z.string().max(MAX_WORKSPACE_NOTE))).default({}),
  // 저장소별 마지막으로 들어가 있던 작업 공간 (다시 열 때 복원)
  lastActive: z.record(z.string(), z.string()).default({}),
  settings: z.record(z.string(), RepoSettingsSchema).default({}),
});
export type WorkspacesFile = z.infer<typeof WorkspacesFileSchema>;

export const defaultWorkspacesFile = (): WorkspacesFile => ({
  version: WORKSPACES_VERSION,
  repos: {},
  primary: {},
  branchPrompts: {},
  branchNotes: {},
  lastActive: {},
  settings: {},
});

const WORKSPACES_MIGRATIONS: Readonly<Record<number, Migration>> = {};

// 이전 형식을 현재 형식으로 (스키마 검증 전 단계)
export const migrateWorkspacesFile = (raw: unknown): unknown =>
  migrateVersioned(raw, WORKSPACES_VERSION, WORKSPACES_MIGRATIONS, WORKSPACES_VERSION);

/**
 * 새 작업 공간 정체성 색: 살아 있는 작업 공간이 쓰지 않는 색 중 첫 번째, 다 쓰면 생성 순서로 돌려 씀
 */
export const nextColorOf = (records: readonly Pick<WorkspaceRecord, "color" | "archived">[]): number => {
  const used = new Set(records.filter((record) => !record.archived).map((record) => record.color));
  const free = Array.from({ length: WORKSPACE_COLORS }, (_, index) => index + 1).find((color) => !used.has(color));
  return free ?? (records.length % WORKSPACE_COLORS) + 1;
};

/**
 * 레일 아이콘 글자: 앞 두 단어의 첫 글자 (token-refresh → TR), 한 단어면 앞 두 글자
 */
export const initialsOf = (name: string): string => {
  const words = name
    .split(/[-_/\s.]+/)
    .map((word) => word.trim())
    .filter(Boolean);
  const [first = "", second] = words;
  return (second ? `${first.slice(0, 1)}${second.slice(0, 1)}` : first.slice(0, 2)).toUpperCase() || "?";
};

// 레일 순서 (보관된 것 제외)
export const railOrderOf = (records: readonly WorkspaceRecord[]): readonly WorkspaceRecord[] =>
  records.filter((record) => !record.archived).toSorted((a, b) => a.order - b.order || a.createdAt - b.createdAt);

// 다음 순서 값 (맨 아래)
export const nextOrderOf = (records: readonly WorkspaceRecord[]): number =>
  records.reduce((max, record) => Math.max(max, record.order), 0) + 1;

/**
 * 끌어 놓아 순서 바꾸기
 * @param ids - 새 순서의 작업 공간 id (저장소 폴더 작업 공간 포함 가능 — 그 순서는 primary에)
 */
export const reorderRecords = (
  records: readonly WorkspaceRecord[],
  ids: readonly string[],
): readonly WorkspaceRecord[] =>
  records.map((record) => {
    const index = ids.indexOf(record.id);
    return index < 0 ? record : { ...record, order: index + 1 };
  });

/**
 * 작업 공간 폴더 위치: ~/.claude-ade/worktrees/<저장소명>-<해시6>/<slug> (저장소 밖, 설계 Q2)
 * @param home - 사용자 홈
 * @param repoHash - 저장소 루트 해시 앞 6자
 */
export const workspaceDirOf = (home: string, repoRoot: string, repoHash: string, slug: string): string =>
  `${home}/.claude-ade/worktrees/${repoRoot.split("/").filter(Boolean).at(-1) ?? "repo"}-${repoHash.slice(0, 6)}/${slug}`;

/**
 * 파일 이름 glob 일치 (* · ? 만, 경로 구분자 없음 — 복사할 파일 ".env*")
 */
export const matchesGlob = (pattern: string, name: string): boolean =>
  new RegExp(
    `^${pattern
      .split("")
      .map((char) => (char === "*" ? "[^/]*" : char === "?" ? "[^/]" : char.replace(/[.+^${}()|[\]\\]/g, "\\$&")))
      .join("")}$`,
  ).test(name);

/**
 * 메모 정리: 앞뒤 공백을 지우고 비었으면 null (지우기)
 */
export const normalizeNote = (text: string): string | null => text.trim().slice(0, MAX_WORKSPACE_NOTE) || null;

// 만든 뒤 브랜치를 바꿈 (삭제할 때 브랜치를 지우지 않음)
export const branchSwitchedOf = (record: Pick<WorkspaceRecord, "branch" | "originBranch">): boolean =>
  record.branch !== (record.originBranch ?? record.branch);

/**
 * 지금 브랜치에 맞춤: 이름은 브랜치 끝 부분, detached면 그대로
 * @returns 바뀐 게 없으면 같은 기록
 */
export const syncBranch = (record: WorkspaceRecord, branch: string | null): WorkspaceRecord =>
  branch && branch !== record.branch
    ? { ...record, branch, name: nameFromBranch(branch), originBranch: record.originBranch ?? record.branch }
    : record;

// 화면에 보내는 작업 공간 (저장소 폴더 작업 공간 포함)
export const WorkspaceInfoSchema = z.object({
  id: z.string(),
  name: z.string(),
  path: z.string(),
  branch: z.string().nullable(),
  base: z.string().nullable(),
  color: z.number().int().min(1).max(WORKSPACE_COLORS),
  // 저장소 폴더 작업 공간 (내부용: git이 본 폴더의 worktree는 지울 수 없어 보관·삭제·떼어내기·이름 바꾸기만 막음)
  isPrimary: z.boolean(),
  archived: z.boolean(),
  archivedAt: z.number().nullable(),
  deleted: z.boolean(),
  external: z.boolean(),
  // 폴더가 밖에서 지워짐 (6.7)
  missing: z.boolean(),
  // 만든 뒤 브랜치를 바꿈 (삭제해도 브랜치는 남음)
  branchSwitched: z.boolean(),
  createdAt: z.number(),
  lastEnteredAt: z.number().nullable(),
  firstPrompt: z.string().nullable(),
  note: z.string().nullable(),
  summary: z.string().nullable(),
});
export type WorkspaceInfo = z.infer<typeof WorkspaceInfoSchema>;

// 기록 → 화면 정보
export const infoOfRecord = (record: WorkspaceRecord, missing: boolean): WorkspaceInfo => ({
  id: record.id,
  name: record.name,
  path: record.path,
  branch: record.branch,
  base: record.base,
  color: record.color,
  isPrimary: false,
  archived: record.archived,
  archivedAt: record.archivedAt,
  deleted: record.deleted,
  external: record.external,
  missing,
  branchSwitched: branchSwitchedOf(record),
  createdAt: record.createdAt,
  lastEnteredAt: record.lastEnteredAt,
  firstPrompt: record.firstPrompt,
  note: record.note,
  summary: record.summary,
});

// detached HEAD일 때 이름
export const DETACHED_NAME = "(detached)";

/**
 * 저장소 폴더 작업 공간 정보: 이름은 지금 브랜치 (화면에서는 다른 작업 공간과 같은 "브랜치")
 * @param firstPrompt - 이 브랜치의 첫 요청
 * @param note - 이 브랜치의 메모
 */
export const primaryInfoOf = (
  repo: string,
  branch: string | null,
  primary: PrimaryWorkspace,
  firstPrompt: string | null,
  note: string | null = null,
): WorkspaceInfo => ({
  id: PRIMARY_WORKSPACE_ID,
  name: branch ?? DETACHED_NAME,
  path: repo,
  branch,
  base: null,
  color: primary.color,
  isPrimary: true,
  archived: false,
  archivedAt: null,
  deleted: false,
  external: false,
  missing: false,
  branchSwitched: false,
  createdAt: 0,
  lastEnteredAt: null,
  firstPrompt,
  note,
  summary: null,
});
