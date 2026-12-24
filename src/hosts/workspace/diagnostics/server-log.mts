import type { ServerCommand } from "./select.mts";

// 진단 서버 로그 보관 줄 수 (목업 15-03 "TS 로그 보기")
export const SERVER_LOG_LIMIT = 2_000;

// 한 줄 최대 길이 (긴 JSON 한 줄이 버퍼를 차지하지 않게)
const LINE_MAX = 2_000;

export type ServerLogSnapshot = { readonly lines: readonly string[]; readonly dropped: number };

// 로컬 시각 "14:02:03.120"
export const stampOf = (date: Date): string =>
  [date.getHours(), date.getMinutes(), date.getSeconds()].map((part) => String(part).padStart(2, "0")).join(":") +
  `.${String(date.getMilliseconds()).padStart(3, "0")}`;

const clip = (line: string): string => (line.length > LINE_MAX ? `${line.slice(0, LINE_MAX)}…` : line);

/**
 * 링 버퍼에 줄 추가 (넘치면 오래된 줄부터 버림)
 * @returns 새 스냅샷 (버린 줄 수 누적)
 */
export const appendLines = (log: ServerLogSnapshot, lines: readonly string[], limit: number): ServerLogSnapshot => {
  const next = [...log.lines, ...lines];
  const over = Math.max(0, next.length - limit);
  return { lines: over > 0 ? next.slice(over) : next, dropped: log.dropped + over };
};

/**
 * stderr 조각 → 완성된 줄 + 남은 조각 (줄 중간에서 끊겨 오는 청크)
 * @returns 빈 줄은 뺌
 */
export const splitChunk = (partial: string, chunk: string): { readonly lines: string[]; readonly rest: string } => {
  const parts = `${partial}${chunk}`.split(/\r?\n/);
  const rest = parts.at(-1) ?? "";
  return { lines: parts.slice(0, -1).filter((line) => line.trim() !== ""), rest };
};

// 실행 줄: 어떤 실행 파일·인자로 띄웠는지 (프로젝트 TS인지 앱 내장인지 경로로 보임)
export const spawnLineOf = (server: ServerCommand, pid: number | undefined): string =>
  `실행 ${[server.command, ...server.args].join(" ")}${pid === undefined ? "" : ` (PID ${pid})`}`;

/**
 * 종료 줄
 * @param expected - 재시작·닫기로 Host가 끝낸 경우
 */
export const exitLineOf = (code: number | null, signal: NodeJS.Signals | null, expected: boolean): string =>
  `${expected ? "종료" : "예기치 않게 종료"}${code !== null ? ` (종료 코드 ${code})` : signal ? ` (신호 ${signal})` : ""}`;

export type ServerLog = ReturnType<typeof createServerLog>;

// 제공자가 쓰는 부분 (읽기·비우기는 서비스만)
export type ServerLogSink = Pick<ServerLog, "write" | "stderr" | "flush">;

/**
 * 진단 서버 로그 (stderr·LSP logMessage·Host 수명 기록): 재시작·멈춤 뒤에도 직전 로그가 남음
 * @param now - 시각 (테스트 주입)
 */
export const createServerLog = (limit = SERVER_LOG_LIMIT, now: () => Date = () => new Date()) => {
  const state: { log: ServerLogSnapshot; partial: string } = { log: { lines: [], dropped: 0 }, partial: "" };
  const push = (source: string, lines: readonly string[]): void => {
    const stamp = stampOf(now());
    state.log = appendLines(
      state.log,
      lines.map((line) => clip(`${stamp} [${source}] ${line}`)),
      limit,
    );
  };
  return {
    // 한 줄 이상 텍스트 (여러 줄이면 나눠서)
    write: (source: string, text: string): void =>
      push(
        source,
        text.split(/\r?\n/).filter((line) => line.trim() !== ""),
      ),
    // stderr 조각 (끝나지 않은 줄은 다음 조각과 합침)
    stderr: (chunk: string): void => {
      const { lines, rest } = splitChunk(state.partial, chunk);
      state.partial = rest;
      lines.length > 0 && push("stderr", lines);
    },
    // 프로세스가 끝나면 남은 조각까지 기록
    flush: (): void => {
      const rest = state.partial;
      state.partial = "";
      rest.trim() !== "" && push("stderr", [rest]);
    },
    snapshot: (): ServerLogSnapshot => state.log,
    clear: (): void => {
      state.log = { lines: [], dropped: 0 };
      state.partial = "";
    },
  };
};
