import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
  type AppConfig,
  AppConfigSchema,
  type AppSettingsPatch,
  AppSettingsSchema,
  CONFIG_MIGRATIONS,
  CONFIG_VERSION,
  MAX_RECENT_PROJECTS,
  type ProjectConfig,
  type ProjectConfigPatch,
  ProjectConfigSchema,
  defaultConfig,
} from "#shared/domain/config.mts";
import { type GitMark, addGitMark } from "#shared/domain/git-marks.mts";
import {
  type WorkspacesFile,
  WorkspacesFileSchema,
  defaultWorkspacesFile,
  migrateWorkspacesFile,
} from "#shared/domain/workspace.mts";
import {
  type SessionMeta,
  type SessionMetaFile,
  SessionMetaFileSchema,
  type SessionMetaPatch,
  SessionMetaSchema,
  defaultSessionMetaFile,
  migrateSessionMetaFile,
} from "#shared/domain/session.mts";
import { type Migration, migrateVersioned } from "#shared/domain/migrate.mts";
import type { ModelOption } from "#shared/domain/models.mts";
import { type IpcResult, ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";

export type ConfigStore = {
  readonly get: () => AppConfig;
  // 앱 전역 설정: 최상위 키 교체
  readonly updateSettings: (patch: AppSettingsPatch) => Promise<IpcResult<AppConfig>>;
  // 프로젝트 하나만 병합
  readonly updateProject: (root: string, patch: ProjectConfigPatch) => Promise<IpcResult<ProjectConfig>>;
  readonly touchRecent: (root: string) => Promise<AppConfig>;
  readonly removeRecent: (root: string) => Promise<AppConfig>;
  // 목록에서 제거 되돌리기: 원래 시각 순서 자리로 (목업 01-02)
  readonly restoreRecent: (entry: { readonly root: string; readonly openedAt: number }) => Promise<AppConfig>;
  // 모델 목록 기록, 바뀌었으면 true
  readonly setKnownModels: (models: readonly ModelOption[]) => Promise<boolean>;
  // 출력 스타일 목록 기록, 바뀌었으면 true
  readonly setKnownOutputStyles: (styles: readonly string[]) => Promise<boolean>;
  // 저장소 설정 씨앗을 저장소에 옮긴 뒤 비움 (config v1 → v2)
  readonly clearLegacyRepoSeed: () => Promise<AppConfig>;
};

type StoreOptions = { readonly file: string; readonly now?: () => number };
type ConfigStoreOptions = StoreOptions & {
  // 테스트용 주입 (기본: CONFIG_MIGRATIONS)
  readonly migrations?: Readonly<Record<number, Migration>>;
};

// 패치 키 검사: .partial()은 빠진 키에 기본값을 채워 다른 값을 덮어쓰므로 쓰지 않음
const SETTINGS_KEYS: ReadonlySet<string> = new Set(Object.keys(AppSettingsSchema.shape));
const PROJECT_KEYS: ReadonlySet<string> = new Set(Object.keys(ProjectConfigSchema.shape));

// 허용하지 않은 키 목록
const unknownKeys = (patch: object, allowed: ReadonlySet<string>): readonly string[] =>
  Object.keys(patch).filter((key) => !allowed.has(key));

type Parse<T> = (value: unknown) => { success: true; data: T } | { success: false };

// 파일 읽기: 없으면 기본값, 손상·스키마 불일치면 백업 후 기본값
const loadJson = async <T,>(file: string, parse: Parse<T>, fallback: () => T, now: () => number): Promise<T> => {
  const raw = await readFile(file, "utf8").catch(() => null);
  const parsed = raw === null ? null : parse(safeJson(raw));
  return raw === null
    ? fallback()
    : parsed?.success
      ? parsed.data
      : rename(file, `${file}.bak-${now()}`).then(fallback, fallback);
};

// JSON 파싱 실패는 undefined (스키마 검증에서 걸러짐)
const safeJson = (raw: string): unknown => {
  const holder: { value?: unknown } = {};
  // JSON.parse는 예외로만 실패를 알리므로 값으로 바꿈
  try {
    holder.value = JSON.parse(raw);
  } catch {
    holder.value = undefined;
  }
  return holder.value;
};

// 임시 파일에 쓰고 교체 (쓰는 도중 종료돼도 기존 파일 유지)
const persist = async (file: string, value: unknown): Promise<void> => {
  await mkdir(dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await rename(temp, file);
};

/**
 * Main 설정 저장소: 모든 쓰기를 하나의 Promise 체인으로 직렬화 (M1-04)
 * @param options.file - config.json 경로
 * @returns 설정 읽기·쓰기 API
 */
export const createConfigStore = async ({
  file,
  now = Date.now,
  migrations = CONFIG_MIGRATIONS,
}: ConfigStoreOptions): Promise<ConfigStore> => {
  const state = {
    config: await loadJson(
      file,
      (value) => AppConfigSchema.safeParse(migrateVersioned(value, CONFIG_VERSION, migrations)),
      defaultConfig,
      now,
    ),
    queue: Promise.resolve() as Promise<unknown>,
  };

  // 현재 값에서 다음 값을 계산해 저장 (앞선 쓰기가 끝난 뒤 실행)
  const commit = <T,>(
    next: (config: AppConfig) => IpcResult<{ config: AppConfig; value: T }>,
  ): Promise<IpcResult<T>> => {
    const run = state.queue.then(async (): Promise<IpcResult<T>> => {
      const result = next(state.config);
      return result.ok
        ? persist(file, result.value.config).then(() => {
            state.config = result.value.config;
            return ok(result.value.value);
          })
        : result;
    });
    state.queue = run.catch(() => undefined);
    return run;
  };

  // 성공만 하는 갱신
  const commitConfig = (next: (config: AppConfig) => AppConfig): Promise<AppConfig> =>
    commit((config) => {
      const updated = next(config);
      return ok({ config: updated, value: updated });
    }).then((result) => (result.ok ? result.value : state.config));

  return {
    get: () => state.config,
    updateSettings: (patch) =>
      commit((config) => {
        const unknown = unknownKeys(patch, SETTINGS_KEYS);
        const updated = AppConfigSchema.safeParse({ ...config, ...patch });
        return unknown.length > 0
          ? err(ipcError("INVALID_INPUT", `바꿀 수 없는 설정 키: ${unknown.join(", ")}`))
          : !updated.success
            ? err(ipcError("INVALID_INPUT", updated.error.message))
            : ok({ config: updated.data, value: updated.data });
      }),
    updateProject: (root, patch) =>
      commit((config) => {
        const unknown = unknownKeys(patch, PROJECT_KEYS);
        const project = ProjectConfigSchema.safeParse({ ...(config.projects[root] ?? {}), ...patch });
        return unknown.length > 0
          ? err(ipcError("INVALID_INPUT", `알 수 없는 프로젝트 설정 키: ${unknown.join(", ")}`))
          : !project.success
            ? err(ipcError("INVALID_INPUT", project.error.message))
            : ok({
                config: { ...config, projects: { ...config.projects, [root]: project.data } },
                value: project.data,
              });
      }),
    touchRecent: (root) =>
      commitConfig((config) => ({
        ...config,
        recentProjects: [
          { root, openedAt: now() },
          ...config.recentProjects.filter((project) => project.root !== root),
        ].slice(0, MAX_RECENT_PROJECTS),
      })),
    setKnownModels: async (models) => {
      const changed = JSON.stringify(state.config.knownModels) !== JSON.stringify(models);
      changed && (await commitConfig((config) => ({ ...config, knownModels: [...models] })));
      return changed;
    },
    setKnownOutputStyles: async (styles) => {
      const changed = JSON.stringify(state.config.knownOutputStyles) !== JSON.stringify(styles);
      changed && (await commitConfig((config) => ({ ...config, knownOutputStyles: [...styles] })));
      return changed;
    },
    clearLegacyRepoSeed: () => commitConfig((config) => ({ ...config, legacyRepoSeed: null })),
    removeRecent: (root) =>
      commitConfig((config) => ({
        ...config,
        recentProjects: config.recentProjects.filter((project) => project.root !== root),
      })),
    restoreRecent: (entry) =>
      commitConfig((config) => ({
        ...config,
        recentProjects: [...config.recentProjects.filter((project) => project.root !== entry.root), { ...entry }]
          .toSorted((a, b) => b.openedAt - a.openedAt)
          .slice(0, MAX_RECENT_PROJECTS),
      })),
  };
};

export type SessionMetaStore = {
  readonly all: () => Readonly<Record<string, SessionMeta>>;
  readonly update: (sessionId: string, patch: SessionMetaPatch) => Promise<IpcResult<SessionMeta>>;
  // Git 표식 하나 추가 (저장 대기열 안에서 읽고 더해 연달아 와도 잃지 않음)
  readonly addGitMark: (sessionId: string, mark: GitMark) => Promise<IpcResult<SessionMeta>>;
};

const META_KEYS: ReadonlySet<string> = new Set(Object.keys(SessionMetaSchema.shape));

/**
 * 대화 부가 정보 저장소 (M3-02): sessions.json에 제목·보관·고정만 저장, 원본 JSONL은 건드리지 않음
 * @param options.file - sessions.json 경로
 */
export const createSessionMetaStore = async ({ file, now = Date.now }: StoreOptions): Promise<SessionMetaStore> => {
  const state = {
    data: await loadJson(
      file,
      (value) => SessionMetaFileSchema.safeParse(migrateSessionMetaFile(value)),
      defaultSessionMetaFile,
      now,
    ),
    queue: Promise.resolve() as Promise<unknown>,
  };

  // patchOf: 저장 직전의 현재 값으로 바꿀 내용을 계산 (대기열 순서대로)
  const modify = (
    sessionId: string,
    patchOf: (current: SessionMeta | undefined) => SessionMetaPatch,
  ): Promise<IpcResult<SessionMeta>> => {
    const run = state.queue.then(async (): Promise<IpcResult<SessionMeta>> => {
      const patch = patchOf(state.data.sessions[sessionId]);
      const unknown = unknownKeys(patch, META_KEYS);
      const meta = SessionMetaSchema.safeParse({ ...(state.data.sessions[sessionId] ?? {}), ...patch });
      const next: SessionMetaFile | null = meta.success
        ? { ...state.data, sessions: { ...state.data.sessions, [sessionId]: meta.data } }
        : null;
      return unknown.length > 0
        ? err(ipcError("INVALID_INPUT", `알 수 없는 대화 정보 키: ${unknown.join(", ")}`))
        : !meta.success || !next
          ? err(ipcError("INVALID_INPUT", meta.error?.message ?? "잘못된 대화 정보"))
          : persist(file, next).then(() => {
              state.data = next;
              return ok(meta.data);
            });
    });
    state.queue = run.catch(() => undefined);
    return run;
  };

  return {
    all: () => state.data.sessions,
    update: (sessionId, patch) => modify(sessionId, () => patch),
    addGitMark: (sessionId, mark) =>
      modify(sessionId, (current) => ({ gitMarks: addGitMark(current?.gitMarks ?? [], mark) })),
  };
};

export type WorkspaceStore = {
  readonly get: () => WorkspacesFile;
  // 현재 값으로 다음 값을 계산해 저장 (대기열 순서대로, 저장한 값을 돌려줌)
  readonly update: (next: (file: WorkspacesFile) => WorkspacesFile) => Promise<WorkspacesFile>;
};

/**
 * 작업 공간 저장소 (설계 13.2): workspaces.json에 저장소별 작업 공간·마지막 작업 공간
 * @param options.file - workspaces.json 경로
 */
export const createWorkspaceStore = async ({ file, now = Date.now }: StoreOptions): Promise<WorkspaceStore> => {
  const state = {
    data: await loadJson(
      file,
      (value) => WorkspacesFileSchema.safeParse(migrateWorkspacesFile(value)),
      defaultWorkspacesFile,
      now,
    ),
    queue: Promise.resolve() as Promise<unknown>,
  };
  return {
    get: () => state.data,
    update: (next) => {
      const run = state.queue.then(async () => {
        const value = next(state.data);
        await persist(file, value);
        state.data = value;
        return value;
      });
      state.queue = run.catch(() => undefined);
      return run;
    },
  };
};
