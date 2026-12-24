// 사용량 대시보드 (US-05, 목업 11-08): 로컬 JSONL의 응답별 토큰을 날짜·모델·프로젝트로 집계

// 모델 계열 (막대 색: Opus accent · Sonnet info · Haiku tertiary)
export type ModelFamily = "Opus" | "Sonnet" | "Haiku" | "기타";
export const MODEL_FAMILIES: readonly ModelFamily[] = ["Opus", "Sonnet", "Haiku", "기타"];

// JSONL의 응답 한 건 (같은 응답이 내용 블록마다 여러 줄로 기록되므로 messageId로 하나만 셈)
export type UsageEntry = {
  readonly messageId: string;
  readonly sessionId: string;
  readonly cwd: string;
  readonly model: string;
  // 응답 시각 (ms)
  readonly at: number;
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
};

export type UsageDay = {
  // 로컬 날짜 "YYYY-MM-DD"
  readonly date: string;
  readonly byModel: Readonly<Record<ModelFamily, number>>;
  readonly total: number;
};

export type UsageReport = {
  readonly days: readonly UsageDay[];
  readonly totals: {
    // 입력 + 출력 (캐시 제외 — 캐시 읽기는 10배 이상 커서 추세를 가림)
    readonly tokens: number;
    readonly input: number;
    readonly output: number;
    readonly cacheRead: number;
    readonly cacheWrite: number;
    readonly sessions: number;
    readonly responses: number;
  };
  // 같은 길이의 직전 기간 토큰 (증감, 색은 쓰지 않음)
  readonly previousTokens: number;
  readonly models: readonly { readonly family: ModelFamily; readonly tokens: number }[];
  readonly projects: readonly {
    readonly cwd: string;
    readonly name: string;
    readonly sessions: number;
    readonly tokens: number;
    readonly lastUsed: number;
  }[];
  readonly generatedAt: number;
};

export const familyOf = (model: string): ModelFamily =>
  /opus/i.test(model) ? "Opus" : /sonnet/i.test(model) ? "Sonnet" : /haiku/i.test(model) ? "Haiku" : "기타";

const pad = (value: number): string => String(value).padStart(2, "0");

// 로컬 날짜 키
export const dayKeyOf = (ms: number): string => {
  const date = new Date(ms);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

// 오늘 0시(로컬)에서 n일 전 0시
const startOfDay = (now: number, daysBack: number): number => {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysBack).getTime();
};

// 기간 시작 (오늘 포함 days일)
export const periodStart = (now: number, days: number): number => startOfDay(now, days - 1);

const emptyByModel = (): Record<ModelFamily, number> => ({ Opus: 0, Sonnet: 0, Haiku: 0, 기타: 0 });
const tokensOf = (entry: UsageEntry): number => entry.input + entry.output;
const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
const nameOf = (cwd: string): string => cwd.split("/").filter(Boolean).at(-1) ?? cwd;

// 같은 응답(messageId)은 한 번만: 마지막 줄의 사용량이 최종값
export const dedupeEntries = (entries: readonly UsageEntry[]): readonly UsageEntry[] => [
  ...new Map(entries.map((entry) => [entry.messageId, entry])).values(),
];

/**
 * 응답 목록 → 대시보드 집계
 * @param options.days - 기간 (오늘 포함), now - 기준 시각, cwd - 프로젝트 필터 (목업 11-08 행 클릭)
 */
export const aggregateUsage = (
  entries: readonly UsageEntry[],
  options: { readonly days: number; readonly now: number; readonly cwd?: string | null },
): UsageReport => {
  const unique = dedupeEntries(entries);
  const start = periodStart(options.now, options.days);
  const previousStart = periodStart(options.now, options.days * 2);
  const all = unique.filter((entry) => entry.at >= start && entry.at <= options.now);
  // 프로젝트 필터는 요약·막대·모델별에만 — 프로젝트별 표는 다른 프로젝트로 바로 옮겨 가도록 늘 전부
  const scoped = (list: readonly UsageEntry[]): readonly UsageEntry[] =>
    options.cwd ? list.filter((entry) => entry.cwd === options.cwd) : list;
  const inPeriod = scoped(all);
  const previous = scoped(unique.filter((entry) => entry.at >= previousStart && entry.at < start));
  const dayKeys = Array.from({ length: options.days }, (_, index) =>
    dayKeyOf(startOfDay(options.now, options.days - 1 - index)),
  );
  const days = dayKeys.map((date) => {
    const byModel = inPeriod
      .filter((entry) => dayKeyOf(entry.at) === date)
      .reduce<Record<ModelFamily, number>>((acc, entry) => {
        const family = familyOf(entry.model);
        return { ...acc, [family]: acc[family] + tokensOf(entry) };
      }, emptyByModel());
    return { date, byModel, total: sum(Object.values(byModel)) };
  });
  const cwds = [...new Set(all.map((entry) => entry.cwd))];
  return {
    days,
    totals: {
      tokens: sum(inPeriod.map(tokensOf)),
      input: sum(inPeriod.map((entry) => entry.input)),
      output: sum(inPeriod.map((entry) => entry.output)),
      cacheRead: sum(inPeriod.map((entry) => entry.cacheRead)),
      cacheWrite: sum(inPeriod.map((entry) => entry.cacheWrite)),
      sessions: new Set(inPeriod.map((entry) => entry.sessionId)).size,
      responses: inPeriod.length,
    },
    previousTokens: sum(previous.map(tokensOf)),
    models: MODEL_FAMILIES.map((family) => ({
      family,
      tokens: sum(inPeriod.filter((entry) => familyOf(entry.model) === family).map(tokensOf)),
    })).filter((item) => item.tokens > 0),
    projects: cwds
      .map((cwd) => {
        const own = all.filter((entry) => entry.cwd === cwd);
        return {
          cwd,
          name: nameOf(cwd),
          sessions: new Set(own.map((entry) => entry.sessionId)).size,
          tokens: sum(own.map(tokensOf)),
          lastUsed: Math.max(...own.map((entry) => entry.at)),
        };
      })
      .sort((a, b) => b.tokens - a.tokens),
    generatedAt: options.now,
  };
};

// 캐시 읽기 비율: 모델이 읽은 입력 중 캐시에서 온 몫 (입력 없으면 null)
export const cacheReadRatio = (totals: UsageReport["totals"]): number | null => {
  const read = totals.input + totals.cacheRead + totals.cacheWrite;
  return read > 0 ? totals.cacheRead / read : null;
};

// 토큰 표기는 앱 전체가 하나 (DS 13.3)
export { formatTokens } from "./usage.mts";

// y축 상한: 최대값의 1.1배를 눈금 단위로 올림 (데이터가 없으면 한 눈금)
export const axisMax = (max: number, step: number): number => Math.max(step, Math.ceil((max * 1.1) / step) * step);

/**
 * JSONL 한 줄 → 응답 (assistant 줄의 message.usage만, 합성 응답 제외 — 서브에이전트 응답도 실제 사용량이라 셈)
 * @returns 응답이 아니면 null
 */
export const usageEntryOf = (line: string): UsageEntry | null => {
  const parsed = ((): Record<string, unknown> | null => {
    try {
      const value: unknown = JSON.parse(line);
      return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  })();
  const message = parsed?.["message"] as Record<string, unknown> | undefined;
  const usage = message?.["usage"] as Record<string, unknown> | undefined;
  const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);
  const model = typeof message?.["model"] === "string" ? message["model"] : "";
  const at = typeof parsed?.["timestamp"] === "string" ? Date.parse(parsed["timestamp"]) : Number.NaN;
  const messageId = typeof message?.["id"] === "string" ? message["id"] : null;
  return parsed?.["type"] === "assistant" &&
    usage &&
    messageId &&
    model &&
    model !== "<synthetic>" &&
    Number.isFinite(at)
    ? {
        messageId,
        sessionId: typeof parsed["sessionId"] === "string" ? parsed["sessionId"] : "",
        cwd: typeof parsed["cwd"] === "string" ? parsed["cwd"] : "",
        model,
        at,
        input: num(usage["input_tokens"]),
        output: num(usage["output_tokens"]),
        cacheRead: num(usage["cache_read_input_tokens"]),
        cacheWrite: num(usage["cache_creation_input_tokens"]),
      }
    : null;
};
