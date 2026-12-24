import type { ChildProcess } from "node:child_process";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { Definition, DiagnosticsBatch, TsStatus } from "#shared/domain/diagnostics.mts";
import type { FsChange } from "#shared/domain/fs-events.mts";
import { createLspProvider } from "./lsp-provider.mts";
import type { DiagnosticsProvider } from "./provider.mts";
import { type ProviderPlan, planProvider } from "./select.mts";
import { type ServerLogSink, type ServerLogSnapshot, createServerLog } from "./server-log.mts";
import { createTsserverProvider } from "./tsserver-provider.mts";

type RunnablePlan = Exclude<ProviderPlan, { kind: "unavailable" }>;

export type DiagnosticsServiceDeps = {
  readonly onStatus: (status: TsStatus) => void;
  readonly onDiagnostics: (batch: DiagnosticsBatch) => void;
  readonly plan?: (root: string) => Promise<ProviderPlan>;
  readonly createProvider?: (root: string, plan: RunnablePlan, log: ServerLogSink) => DiagnosticsProvider;
  // TS 서버 프로세스를 띄운 직후 (PID 보고)
  readonly onSpawn?: (child: ChildProcess) => void;
  // 설정 파일 변경 뒤 다시 시작까지 기다리는 시간 (npm install 중 연이은 변경을 한 번으로)
  readonly configDebounceMs?: number;
};

// TS 설정이 바뀌는 파일 (TS-05): tsconfig는 어느 폴더든, package.json은 루트만
export const isTsConfigChange = (change: FsChange): boolean =>
  change.path === "package.json" || change.path === "tsconfig.json" || change.path.endsWith("/tsconfig.json");

// 실행 계획 → 제공자
const defaultProvider =
  (onSpawn?: (child: ChildProcess) => void) =>
  (root: string, plan: RunnablePlan, log: ServerLogSink): DiagnosticsProvider =>
    plan.kind === "tsserver"
      ? createTsserverProvider({
          root,
          version: plan.version,
          server: plan.server,
          log,
          ...(onSpawn ? { onSpawn } : {}),
        })
      : createLspProvider({
          root,
          kind: plan.kind,
          version: plan.version,
          server: plan.server,
          log,
          ...(onSpawn ? { onSpawn } : {}),
        });

export type DiagnosticsService = ReturnType<typeof createDiagnosticsService>;

/**
 * 프로젝트 진단 서비스 (TS-01~04): 신뢰한 프로젝트에서만 TS 서버 실행 (프로젝트의 node_modules 코드를 실행하므로)
 * 열린 파일 본문을 보관해 서버가 늦게 뜨거나 재시작해도 다시 알림
 */
export const createDiagnosticsService = ({
  onStatus,
  onDiagnostics,
  plan = (root) => planProvider(root, process.env["PATH"]),
  onSpawn,
  createProvider = defaultProvider(onSpawn),
  configDebounceMs = 1000,
}: DiagnosticsServiceDeps) => {
  const files = new Map<ProjectPath, string>();
  // 서버 로그 (목업 15-03): 제공자를 다시 만들거나 서버가 멈춰도 프로젝트가 바뀔 때까지 유지
  const serverLog = createServerLog();
  const state: {
    root: string | null;
    trusted: ReadonlySet<string>;
    provider: DiagnosticsProvider | null;
    status: TsStatus;
    // 프로젝트를 바꾸면 늦게 끝난 이전 시작을 버리기 위한 세대 번호
    generation: number;
  } = { root: null, trusted: new Set(), provider: null, status: { state: "off" }, generation: 0 };

  const setStatus = (status: TsStatus): void => {
    state.status = status;
    onStatus(status);
  };

  const serverOf = (status: TsStatus) => ("server" in status ? status.server : null);

  const ensureStarted = async (): Promise<void> => {
    const root = state.root;
    const generation = state.generation;
    const eligible = root !== null && state.provider === null && state.status.state === "off";
    const trusted = root !== null && state.trusted.has(root);
    eligible && !trusted && setStatus({ state: "unavailable", reason: "untrusted" });
    eligible && trusted && setStatus({ state: "starting" });
    // 계획 실패가 새면 상태가 starting에 멈춤 → 시작 실패로 바꿈
    const planned: ProviderPlan | null =
      eligible && trusted && root
        ? await plan(root).catch((error: unknown): ProviderPlan => ({
            kind: "unavailable",
            reason: "startFailed",
            message: error instanceof Error ? error.message : String(error),
          }))
        : null;
    const current = generation === state.generation;
    current &&
      planned?.kind === "unavailable" &&
      setStatus({
        state: "unavailable",
        reason: planned.reason,
        ...(planned.version ? { version: planned.version } : {}),
        ...(planned.message ? { message: planned.message } : {}),
      });
    current &&
      planned?.kind === "unavailable" &&
      serverLog.write("host", `시작하지 않음 (${planned.reason})${planned.message ? ` ${planned.message}` : ""}`);
    current &&
      planned &&
      planned.kind !== "unavailable" &&
      serverLog.write("host", `시작: ${planned.kind} · TypeScript ${planned.version}`);
    const provider =
      current && root && planned && planned.kind !== "unavailable" ? createProvider(root, planned, serverLog) : null;
    provider && (state.provider = provider);
    provider?.onDiagnostics(onDiagnostics);
    provider?.onExit(({ code }) =>
      setStatus({
        state: "crashed",
        server: serverOf(state.status),
        // 신호로 끝나면(강제 종료·메모리 부족) 코드가 없음 — "코드 없음" 대신 코드는 있을 때만
        message:
          code === null || code === undefined
            ? "TS 서버가 종료되었습니다."
            : `TS 서버가 종료되었습니다 (종료 코드 ${code}).`,
      }),
    );
    files.forEach((text, path) => provider?.openFile(path, text));
    const started = provider ? await provider.start() : null;
    started && !started.ok && serverLog.write("host", `시작 실패: ${started.error.message}`);
    started &&
      generation === state.generation &&
      setStatus(
        started.ok
          ? { state: "ready", server: started.value }
          : { state: "unavailable", reason: "startFailed", message: started.error.message },
      );
  };

  const reset = async (): Promise<void> => {
    const provider = state.provider;
    state.provider = null;
    state.generation += 1;
    files.clear();
    setStatus({ state: "off" });
    await provider?.dispose();
  };

  // TS-04: 재시작 중에는 이전 서버 정보 유지 (Renderer가 기존 진단을 흐림)
  const restartServer = async (config?: { readonly file: string | null }): Promise<TsStatus> => {
    const provider = state.provider;
    const generation = state.generation;
    provider &&
      setStatus({
        state: "restarting",
        server: serverOf(state.status),
        ...(config ? { reason: "config" as const } : {}),
        ...(config?.file ? { file: config.file } : {}),
      });
    provider &&
      serverLog.write("host", config ? `다시 시작 (설정 변경${config.file ? `: ${config.file}` : ""})` : "다시 시작");
    const result = provider ? await provider.restart() : null;
    result && !result.ok && serverLog.write("host", `다시 시작 실패: ${result.error.message}`);
    result &&
      generation === state.generation &&
      setStatus(
        result.ok
          ? { state: "ready", server: result.value }
          : { state: "crashed", server: null, message: result.error.message },
      );
    // 서버가 없던 상태(시작 실패 등)는 처음부터 다시 시도
    const retry = !provider && state.status.state !== "starting";
    retry && setStatus({ state: "off" });
    retry && (await ensureStarted());
    return state.status;
  };

  // 설정 변경 다시 시작 대기 타이머 · 마지막으로 바뀐 설정 파일 (재시작 이유로 알림)
  const config: { timer: ReturnType<typeof setTimeout> | null; auto: boolean; file: string | null } = {
    timer: null,
    auto: true,
    file: null,
  };
  const restartForConfig = async (): Promise<void> => {
    const off = state.status.state === "off" || state.status.state === "unavailable";
    const file = config.file;
    config.file = null;
    // 서버가 없으면(tsconfig 없음·시작 실패) 계획부터 다시, 있으면 서버만 다시 시작
    off && setStatus({ state: "off" });
    off ? await ensureStarted() : await restartServer({ file });
  };

  return {
    status: (): TsStatus => state.status,
    // 프로젝트 열기·바꾸기 (null이면 닫기)
    setRoot: async (root: string | null): Promise<void> => {
      // 다른 프로젝트면 이전 로그를 비움 (같은 프로젝트 다시 열기는 유지)
      root !== state.root && serverLog.clear();
      await reset();
      state.root = root;
      await ensureStarted();
    },
    // Main이 보낸 신뢰 루트 (신뢰가 생기면 시작, 사라지면 중지)
    setTrusted: async (roots: readonly string[]): Promise<void> => {
      state.trusted = new Set(roots);
      const root = state.root;
      const revoked = root !== null && !state.trusted.has(root) && state.provider !== null;
      revoked && (await reset());
      revoked && (state.root = root);
      state.status.state === "unavailable" && state.status.reason === "untrusted" && setStatus({ state: "off" });
      await ensureStarted();
    },
    openFile: (path: ProjectPath, text: string): void => {
      files.set(path, text);
      state.provider?.openFile(path, text);
    },
    changeFile: (path: ProjectPath, text: string): void => {
      files.has(path) && files.set(path, text);
      files.has(path) && state.provider?.changeFile(path, text);
    },
    closeFile: (path: ProjectPath): void => {
      files.delete(path);
      state.provider?.closeFile(path);
    },
    filesChanged: (changes: readonly FsChange[]): void => {
      state.provider?.filesChanged(changes);
      // TS-05: 설정이 바뀌면 다시 시작 — tsconfig가 없어 꺼져 있었으면 새로 찾아 시작 (Claude가 TS 프로젝트를 만든 경우)
      // 설정 › TypeScript에서 자동 재시작을 끄면 직접 재시작할 때까지 그대로
      const changed = changes.findLast(isTsConfigChange);
      const relevant = config.auto && state.root !== null && changed !== undefined;
      relevant && (config.file = changed.path);
      relevant && config.timer && clearTimeout(config.timer);
      relevant &&
        (config.timer = setTimeout(() => {
          config.timer = null;
          void restartForConfig();
        }, configDebounceMs));
    },
    restart: (): Promise<TsStatus> => restartServer(),
    // ⌘클릭 정의 위치 (서버가 없으면 빈 목록)
    definition: async (path: ProjectPath, line: number, column: number): Promise<readonly Definition[]> =>
      (await state.provider?.definition(path, line, column)) ?? [],
    // 서버 로그 최근 줄 (TS 로그 보기)
    log: (): ServerLogSnapshot => serverLog.snapshot(),
    // 설정 › TypeScript (TS-05): 설정 파일 변경 시 자동 재시작 여부
    setAutoRestart: (auto: boolean): void => {
      config.auto = auto;
      !auto && config.timer && clearTimeout(config.timer);
      !auto && (config.timer = null);
    },
    // 뒤에 있는 작업 공간 (설계 8.2): 서버만 끄고 프로젝트는 기억 → resume으로 다시 시작
    suspend: async (): Promise<void> => {
      const root = state.root;
      await reset();
      state.root = root;
    },
    resume: (): Promise<void> => ensureStarted(),
    dispose: async (): Promise<void> => {
      config.timer && clearTimeout(config.timer);
      await reset();
    },
  };
};
