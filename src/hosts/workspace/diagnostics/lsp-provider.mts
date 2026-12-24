import { type ChildProcess, type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { DiagnosticsBatch, TsServerInfo } from "#shared/domain/diagnostics.mts";
import type { FsChange } from "#shared/domain/fs-events.mts";
import { type Result, err, ok } from "#shared/result.mts";
import { type LspDiagnostic, fromLspDiagnostics, fromLspLocations } from "./lsp-convert.mts";
import { createFrameReader, encodeFrame } from "./lsp-framing.mts";
import type { DiagError, DiagnosticsProvider } from "./provider.mts";
import type { ServerCommand } from "./select.mts";
import { type ServerLogSink, exitLineOf, spawnLineOf } from "./server-log.mts";

type LspMessage = {
  readonly id?: number | string;
  readonly method?: string;
  readonly params?: unknown;
  readonly result?: unknown;
  readonly error?: { readonly message: string };
};

type Session = {
  readonly child: ChildProcessWithoutNullStreams;
  readonly pending: Map<number | string, (message: LspMessage | null) => void>;
  readonly io: { readonly reader: ReturnType<typeof createFrameReader>; nextId: number; stopping: boolean };
};

type LspProviderOptions = {
  readonly root: string;
  // 서버 프로세스를 띄운 직후 (Host가 PID를 Main에 보고해 고아를 막음)
  readonly onSpawn?: (child: ChildProcess) => void;
  readonly kind: "lsp" | "bundled";
  readonly version: string;
  readonly server: ServerCommand;
  // 편집 후 pull까지 대기 (연속 입력 묶기)
  readonly pullDelayMs?: number;
  // 편집이 멈춘 뒤 한 번 더 pull (부하가 크면 서버가 편집 전 상태로 답하는 경우가 있음)
  readonly settleDelayMs?: number;
  // 서버 로그 (stderr·window/logMessage·수명), 재시작해도 같은 버퍼
  readonly log?: ServerLogSink;
};

const REQUEST_TIMEOUT_MS = 30_000;

// LSP FileChangeType: 1 생성, 2 변경, 3 삭제
const CHANGE_TYPE: Readonly<Record<FsChange["type"], number>> = { create: 1, update: 2, delete: 3 };

// 서버 → 클라이언트 요청 응답 (응답하지 않으면 서버가 멈춤, S10 메모)
const replyTo = (message: LspMessage): unknown =>
  message.method === "workspace/configuration"
    ? ((message.params as { items?: readonly unknown[] } | undefined)?.items ?? []).map(() => null)
    : null;

// LSP MessageType: 1 오류, 2 경고, 3 정보, 4 로그
const LOG_LEVEL: Readonly<Record<number, string>> = { 1: "error", 2: "warn", 3: "info", 4: "log" };

// window/logMessage·showMessage → [수준, 문구] (그 밖은 null)
export const logMessageOf = (message: LspMessage): readonly [string, string] | null => {
  const params = message.params as { type?: number; message?: string } | undefined;
  return (message.method === "window/logMessage" || message.method === "window/showMessage") &&
    typeof params?.message === "string"
    ? [LOG_LEVEL[params.type ?? 4] ?? "log", params.message]
    : null;
};

/**
 * TS 7 LSP 진단 제공자 (`tsc --lsp --stdio`, M0-S10: pull 방식)
 * 열린 파일을 didOpen·didChange로 알리고 textDocument/diagnostic으로 가져옴 (push는 쓰지 않음)
 */
export const createLspProvider = ({
  root,
  onSpawn,
  kind,
  version,
  server,
  pullDelayMs = 150,
  settleDelayMs = 1_000,
  log,
}: LspProviderOptions): DiagnosticsProvider => {
  const files = new Map<ProjectPath, { text: string; version: number }>();
  const listeners = new Set<(batch: DiagnosticsBatch) => void>();
  const exitListeners = new Set<(info: { readonly code: number | null }) => void>();
  const timers = new Map<ProjectPath, NodeJS.Timeout>();
  const settle: { timer: NodeJS.Timeout | undefined } = { timer: undefined };
  const current: { session: Session | null } = { session: null };

  const uriOf = (path: ProjectPath): string => pathToFileURL(join(root, path)).href;
  const emit = (batch: DiagnosticsBatch): void => listeners.forEach((listener) => listener(batch));

  const send = (session: Session, message: object): void => {
    session.child.stdin.writable && session.child.stdin.write(encodeFrame({ jsonrpc: "2.0", ...message }));
  };

  const request = (session: Session, method: string, params: unknown, timeoutMs = REQUEST_TIMEOUT_MS) =>
    new Promise<LspMessage | null>((resolve) => {
      const id = session.io.nextId++;
      const timer = setTimeout(() => {
        session.pending.delete(id);
        resolve(null);
      }, timeoutMs);
      session.pending.set(id, (message) => {
        clearTimeout(timer);
        resolve(message);
      });
      send(session, { id, method, params });
    });

  const handle = (session: Session, message: LspMessage): void => {
    const waiter = message.id !== undefined && !message.method ? session.pending.get(message.id) : undefined;
    message.id !== undefined && message.method && send(session, { id: message.id, result: replyTo(message) });
    waiter && message.id !== undefined && session.pending.delete(message.id);
    waiter?.(message);
    const logged = logMessageOf(message);
    logged && log?.write(...logged);
  };

  const spawnSession = (): Session => {
    const child = spawn(server.command, [...server.args], { cwd: root, stdio: "pipe", env: process.env });
    onSpawn?.(child);
    log?.write("host", spawnLineOf(server, child.pid));
    const session: Session = {
      child,
      pending: new Map(),
      io: { reader: createFrameReader(), nextId: 1, stopping: false },
    };
    child.stdout.on("data", (chunk: Buffer) => {
      session.io.reader.push(chunk).forEach((message) => handle(session, message as LspMessage));
    });
    // stderr는 로그 버퍼로 (읽지 않으면 파이프가 차서 서버가 멈춤)
    child.stderr.on("data", (chunk: Buffer) => log?.stderr(chunk.toString("utf8")));
    child.stdin.on("error", () => undefined);
    child.on("exit", (code, signal) => {
      log?.flush();
      log?.write("host", exitLineOf(code, signal, session.io.stopping));
      session.pending.forEach((waiter) => waiter(null));
      session.pending.clear();
      current.session === session && (current.session = null);
      !session.io.stopping && exitListeners.forEach((listener) => listener({ code }));
    });
    return session;
  };

  // 열린 파일 하나 pull (응답이 늦게 와도 그 사이 닫혔으면 버림)
  const pull = async (path: ProjectPath): Promise<void> => {
    const session = current.session;
    const response = session
      ? await request(session, "textDocument/diagnostic", { textDocument: { uri: uriOf(path) } })
      : null;
    const report = response?.result as { kind?: string; items?: readonly LspDiagnostic[] } | undefined;
    report?.kind === "full" && files.has(path) && emit({ path, diagnostics: fromLspDiagnostics(report.items ?? []) });
  };

  const schedulePull = (path: ProjectPath): void => {
    clearTimeout(timers.get(path));
    timers.set(
      path,
      setTimeout(() => {
        timers.delete(path);
        void pull(path);
      }, pullDelayMs),
    );
  };

  // 한 파일 변경이 다른 파일 진단을 바꿀 수 있어 열린 파일 전체를 다시 가져옴
  const pullAll = (): void => [...files.keys()].forEach(schedulePull);

  const scheduleSettle = (): void => {
    clearTimeout(settle.timer);
    settle.timer = setTimeout(pullAll, settleDelayMs);
  };

  const didOpen = (session: Session, path: ProjectPath, text: string, docVersion: number): void =>
    send(session, {
      method: "textDocument/didOpen",
      params: { textDocument: { uri: uriOf(path), languageId: languageOf(path), version: docVersion, text } },
    });

  const start = async (): Promise<Result<TsServerInfo, DiagError>> => {
    const session = spawnSession();
    const spawnError = new Promise<LspMessage | null | Error>((resolve) => session.child.once("error", resolve));
    const init = await Promise.race([
      spawnError,
      request(session, "initialize", {
        processId: process.pid,
        rootUri: pathToFileURL(root).href,
        workspaceFolders: [{ uri: pathToFileURL(root).href, name: "project" }],
        capabilities: {
          textDocument: { publishDiagnostics: {}, diagnostic: { dynamicRegistration: false }, synchronization: {} },
          // 파일 감시는 클라이언트(Workspace 감시기)가 맡음: 서버 자체 감시가 늦게 온 디스크 이벤트로 열린 문서를 덮는 문제 방지
          workspace: { configuration: true, didChangeWatchedFiles: { dynamicRegistration: true } },
        },
      }),
    ]);
    const failed = init instanceof Error || !init || init.error !== undefined;
    session.io.stopping = failed;
    failed && session.child.kill();
    current.session = failed ? null : session;
    !failed && send(session, { method: "initialized", params: {} });
    // 재시작이면 열린 파일을 다시 알림
    !failed && files.forEach((file, path) => didOpen(session, path, file.text, file.version));
    !failed && pullAll();
    return init instanceof Error
      ? err({ code: "SPAWN_FAILED", message: `TS 서버를 실행하지 못했습니다. ${init.message}` })
      : failed
        ? err({ code: "INIT_FAILED", message: `TS 서버 초기화에 실패했습니다. ${init?.error?.message ?? "응답 없음"}` })
        : ok({ kind, version, pid: session.child.pid ?? -1 });
  };

  const stop = async (): Promise<void> => {
    const session = current.session;
    current.session = null;
    timers.forEach((timer) => clearTimeout(timer));
    timers.clear();
    clearTimeout(settle.timer);
    session && (session.io.stopping = true);
    const shutdown = session ? await request(session, "shutdown", null, 2_000) : null;
    session && shutdown && send(session, { method: "exit" });
    session && setTimeout(() => session.child.exitCode === null && session.child.kill(), shutdown ? 1_000 : 0);
  };

  return {
    start,
    openFile: (path, text) => {
      files.set(path, { text, version: 1 });
      current.session && didOpen(current.session, path, text, 1);
      schedulePull(path);
    },
    changeFile: (path, text) => {
      const next = (files.get(path)?.version ?? 0) + 1;
      files.set(path, { text, version: next });
      current.session &&
        send(current.session, {
          method: "textDocument/didChange",
          params: { textDocument: { uri: uriOf(path), version: next }, contentChanges: [{ text }] },
        });
      pullAll();
      scheduleSettle();
    },
    closeFile: (path) => {
      files.delete(path);
      clearTimeout(timers.get(path));
      current.session &&
        send(current.session, { method: "textDocument/didClose", params: { textDocument: { uri: uriOf(path) } } });
      emit({ path, diagnostics: [] });
    },
    filesChanged: (changes) => {
      current.session &&
        changes.length > 0 &&
        send(current.session, {
          method: "workspace/didChangeWatchedFiles",
          params: { changes: changes.map((change) => ({ uri: uriOf(change.path), type: CHANGE_TYPE[change.type] })) },
        });
      changes.length > 0 && pullAll();
      changes.length > 0 && scheduleSettle();
    },
    restart: async () => {
      await stop();
      return start();
    },
    definition: async (path, line, column) => {
      const session = current.session;
      const response = session
        ? await request(session, "textDocument/definition", {
            textDocument: { uri: uriOf(path) },
            position: { line: line - 1, character: column - 1 },
          })
        : null;
      return fromLspLocations(root, response?.result);
    },
    onDiagnostics: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    onExit: (listener) => {
      exitListeners.add(listener);
      return () => void exitListeners.delete(listener);
    },
    dispose: stop,
  };
};

// LSP languageId
const languageOf = (path: string): string =>
  /\.[cm]?tsx$/.test(path)
    ? "typescriptreact"
    : /\.[cm]?ts$/.test(path)
      ? "typescript"
      : /\.[cm]?jsx$/.test(path)
        ? "javascriptreact"
        : "javascript";
