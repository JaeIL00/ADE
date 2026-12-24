import { type ChildProcess, type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { isAbsolute, join, relative } from "node:path";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { DiagnosticsBatch, TsServerInfo } from "#shared/domain/diagnostics.mts";
import { type Result, err, ok } from "#shared/result.mts";
import { parseFrames } from "./lsp-framing.mts";
import type { DiagError, DiagnosticsProvider } from "./provider.mts";
import type { ServerCommand } from "./select.mts";
import { type TsserverDiagnostic, fromTsserverDiagnostics, wholeTextRange } from "./tsserver-convert.mts";

type TsserverMessage = {
  readonly type: "response" | "event";
  readonly command?: string;
  readonly request_seq?: number;
  readonly success?: boolean;
  readonly message?: string;
  readonly event?: string;
  readonly body?: { readonly file?: string; readonly diagnostics?: readonly TsserverDiagnostic[] };
};

type Session = {
  readonly child: ChildProcessWithoutNullStreams;
  readonly pending: Map<number, (message: TsserverMessage | null) => void>;
  readonly io: { buffer: Buffer; seq: number; stopping: boolean };
};

type TsserverProviderOptions = {
  readonly root: string;
  // 서버 프로세스를 띄운 직후 (Host가 PID를 Main에 보고해 고아를 막음)
  readonly onSpawn?: (child: ChildProcess) => void;
  readonly version: string;
  readonly server: ServerCommand;
  readonly geterrDelayMs?: number;
};

const REQUEST_TIMEOUT_MS = 30_000;

/**
 * TS 6 이하 tsserver 진단 제공자 (로그인 환경 node로 tsserver.js 실행, ARCH 12.3)
 * 입력은 줄 단위 JSON, 출력은 Content-Length 프레임. geterr → syntaxDiag·semanticDiag 이벤트
 */
export const createTsserverProvider = ({
  root,
  onSpawn,
  version,
  server,
  geterrDelayMs = 150,
}: TsserverProviderOptions): DiagnosticsProvider => {
  const files = new Map<ProjectPath, { text: string }>();
  // 파일별 마지막 구문 진단 (의미 진단이 오면 합쳐서 배치로)
  const syntax = new Map<ProjectPath, readonly TsserverDiagnostic[]>();
  const listeners = new Set<(batch: DiagnosticsBatch) => void>();
  const exitListeners = new Set<(info: { readonly code: number | null }) => void>();
  const current: { session: Session | null; timer: NodeJS.Timeout | undefined } = { session: null, timer: undefined };

  const absOf = (path: ProjectPath): string => join(root, path);
  const pathOf = (file: string): ProjectPath =>
    ([...files.keys()].find((path) => absOf(path) === file) ??
      (isAbsolute(file) ? relative(root, file) : file)) as ProjectPath;
  const emit = (batch: DiagnosticsBatch): void => listeners.forEach((listener) => listener(batch));

  const send = (session: Session, command: string, args: unknown): number => {
    const seq = session.io.seq++;
    session.child.stdin.writable &&
      session.child.stdin.write(`${JSON.stringify({ seq, type: "request", command, arguments: args })}\n`);
    return seq;
  };

  const request = (session: Session, command: string, args: unknown, timeoutMs = REQUEST_TIMEOUT_MS) =>
    new Promise<TsserverMessage | null>((resolve) => {
      const seq = send(session, command, args);
      const timer = setTimeout(() => {
        session.pending.delete(seq);
        resolve(null);
      }, timeoutMs);
      session.pending.set(seq, (message) => {
        clearTimeout(timer);
        resolve(message);
      });
    });

  const onEvent = (message: TsserverMessage): void => {
    const file = message.body?.file;
    const path = file ? pathOf(file) : null;
    const diagnostics = message.body?.diagnostics ?? [];
    message.event === "syntaxDiag" && path && syntax.set(path, diagnostics);
    message.event === "semanticDiag" &&
      path &&
      files.has(path) &&
      emit({ path, diagnostics: fromTsserverDiagnostics([...(syntax.get(path) ?? []), ...diagnostics]) });
  };

  const handle = (session: Session, message: TsserverMessage): void => {
    const waiter =
      message.type === "response" && message.request_seq !== undefined
        ? session.pending.get(message.request_seq)
        : undefined;
    waiter && message.request_seq !== undefined && session.pending.delete(message.request_seq);
    waiter?.(message);
    message.type === "event" && onEvent(message);
  };

  const spawnSession = (): Session => {
    const child = spawn(server.command, [...server.args], { cwd: root, stdio: "pipe", env: process.env });
    onSpawn?.(child);
    const session: Session = { child, pending: new Map(), io: { buffer: Buffer.alloc(0), seq: 1, stopping: false } };
    child.stdout.on("data", (chunk: Buffer) => {
      const { messages, rest } = parseFrames(Buffer.concat([session.io.buffer, chunk]));
      session.io.buffer = rest;
      messages.forEach((message) => handle(session, message as TsserverMessage));
    });
    child.stderr.on("data", () => undefined);
    child.stdin.on("error", () => undefined);
    child.on("exit", (code) => {
      session.pending.forEach((waiter) => waiter(null));
      session.pending.clear();
      current.session === session && (current.session = null);
      !session.io.stopping && exitListeners.forEach((listener) => listener({ code }));
    });
    return session;
  };

  // 열린 파일 전체 geterr (연속 편집은 묶음)
  const scheduleGeterr = (): void => {
    clearTimeout(current.timer);
    current.timer = setTimeout(() => {
      const session = current.session;
      session && files.size > 0 && send(session, "geterr", { files: [...files.keys()].map(absOf), delay: 0 });
    }, geterrDelayMs);
  };

  const openOn = (session: Session, path: ProjectPath, text: string): void => {
    send(session, "open", { file: absOf(path), fileContent: text, projectRootPath: root });
  };

  const start = async (): Promise<Result<TsServerInfo, DiagError>> => {
    const session = spawnSession();
    const spawnError = new Promise<Error>((resolve) => session.child.once("error", resolve));
    // 첫 응답으로 기동 확인 (configure는 부작용 없음)
    const ready = await Promise.race([spawnError, request(session, "configure", { preferences: {} })]);
    const failed = ready instanceof Error || !ready || ready.success === false;
    session.io.stopping = failed;
    failed && session.child.kill();
    current.session = failed ? null : session;
    !failed && files.forEach((file, path) => openOn(session, path, file.text));
    !failed && scheduleGeterr();
    return ready instanceof Error
      ? err({ code: "SPAWN_FAILED", message: `TS 서버를 실행하지 못했습니다. ${ready.message}` })
      : failed
        ? err({ code: "INIT_FAILED", message: `TS 서버가 응답하지 않습니다. ${ready?.message ?? ""}`.trim() })
        : ok({ kind: "tsserver", version, pid: session.child.pid ?? -1 });
  };

  const stop = async (): Promise<void> => {
    const session = current.session;
    current.session = null;
    clearTimeout(current.timer);
    session && (session.io.stopping = true);
    session && send(session, "exit", {});
    session && setTimeout(() => session.child.exitCode === null && session.child.kill(), 1_000);
    await Promise.resolve();
  };

  return {
    start,
    openFile: (path, text) => {
      files.set(path, { text });
      current.session && openOn(current.session, path, text);
      scheduleGeterr();
    },
    changeFile: (path, text) => {
      const previous = files.get(path)?.text ?? "";
      files.set(path, { text });
      current.session &&
        send(current.session, "change", { file: absOf(path), ...wholeTextRange(previous), insertString: text });
      scheduleGeterr();
    },
    closeFile: (path) => {
      files.delete(path);
      syntax.delete(path);
      current.session && send(current.session, "close", { file: absOf(path) });
      emit({ path, diagnostics: [] });
    },
    // tsserver는 디스크를 직접 감시하므로 진단만 다시 요청
    filesChanged: (changes) => {
      changes.length > 0 && scheduleGeterr();
    },
    restart: async () => {
      await stop();
      return start();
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
