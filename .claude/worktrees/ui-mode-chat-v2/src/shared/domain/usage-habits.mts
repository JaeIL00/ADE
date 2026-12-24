// 작업 습관 지표 (HB, 기획 skill-retention): 로컬 JSONL에서 Claude 편집 줄 · 변경 설명 요청을 셈
import { isExplainRequest } from "./skill-retention.mts";
import { periodStart } from "./usage-report.mts";

// 기록 한 건: Claude 편집 도구 한 번 또는 변경 설명 요청 한 번
export type HabitEvent = {
  readonly at: number;
  readonly cwd: string;
  readonly aiLines: number;
  readonly explains: number;
};

export type HabitCounts = { readonly aiLines: number; readonly explains: number };

// 주별 값 (월요일 0시 시작)
export type HabitWeek = HabitCounts & { readonly start: number };

export type HabitReport = HabitCounts & { readonly weeks: readonly HabitWeek[] };

// 추세에 보이는 주 수 (기간 선택과 무관)
export const HABIT_WEEKS = 8;

type Json = Record<string, unknown>;

const parse = (line: string): Json | null => {
  try {
    const value: unknown = JSON.parse(line);
    return typeof value === "object" && value !== null ? (value as Json) : null;
  } catch {
    return null;
  }
};

const str = (value: unknown): string => (typeof value === "string" ? value : "");
const lineCount = (text: string): number => (text === "" ? 0 : text.split("\n").length);
const contentOf = (record: Json): unknown => (record["message"] as Json | undefined)?.["content"];
const blocksOf = (record: Json): readonly Json[] => {
  const content = contentOf(record);
  return Array.isArray(content)
    ? content.filter((item): item is Json => typeof item === "object" && item !== null)
    : [];
};

// 편집 도구 입력 → 늘어난 줄 수 (Edit·MultiEdit는 new − old 줄, 0 미만은 0), 편집 도구가 아니면 null
const editLinesOf = (name: string, input: Json): number | null => {
  const pair = (edit: Json): number =>
    Math.max(0, lineCount(str(edit["new_string"])) - lineCount(str(edit["old_string"])));
  const edits = Array.isArray(input["edits"]) ? (input["edits"] as Json[]) : [];
  return name === "Write"
    ? lineCount(str(input["content"]))
    : name === "Edit"
      ? pair(input)
      : name === "MultiEdit"
        ? edits.reduce((total, edit) => total + pair(edit), 0)
        : null;
};

// 사용자 줄의 글 (문자열 또는 text 블록)
const userTextOf = (record: Json): string => {
  const content = contentOf(record);
  return typeof content === "string"
    ? content
    : blocksOf(record)
        .filter((block) => block["type"] === "text")
        .map((block) => str(block["text"]))
        .join("\n");
};

/**
 * JSONL 파일 한 개 → 습관 기록 (HB-02)
 * 실패한 도구(tool_result is_error)는 빼고, 같은 tool_use id는 한 번만. 서브에이전트(sidechain) 편집도 셈
 */
export const habitEventsOf = (text: string): readonly HabitEvent[] => {
  const records = text
    .split("\n")
    .map(parse)
    .filter((record): record is Json => record !== null);
  const metaOf = (record: Json): { readonly at: number; readonly cwd: string } => ({
    at: Date.parse(str(record["timestamp"])),
    cwd: str(record["cwd"]),
  });
  const failed = new Set(
    records
      .filter((record) => record["type"] === "user")
      .flatMap(blocksOf)
      .filter((block) => block["type"] === "tool_result" && block["is_error"] === true)
      .map((block) => str(block["tool_use_id"])),
  );
  const edits = new Map(
    records
      .filter((record) => record["type"] === "assistant")
      .flatMap((record) =>
        blocksOf(record)
          .filter((block) => block["type"] === "tool_use" && !failed.has(str(block["id"])))
          .flatMap((block) => {
            const lines = editLinesOf(str(block["name"]), (block["input"] as Json | undefined) ?? {});
            return lines === null
              ? []
              : [[str(block["id"]), { ...metaOf(record), aiLines: lines, explains: 0 }] as const];
          }),
      ),
  ).values();
  const explains = records
    .filter(
      (record) => record["type"] === "user" && record["isSidechain"] !== true && isExplainRequest(userTextOf(record)),
    )
    .map((record) => ({ ...metaOf(record), aiLines: 0, explains: 1 }));
  return [...edits, ...explains].filter((event) => Number.isFinite(event.at));
};

const sumOf = (events: readonly HabitCounts[]): HabitCounts => ({
  aiLines: events.reduce((total, event) => total + event.aiLines, 0),
  explains: events.reduce((total, event) => total + event.explains, 0),
});

// 그 날이 든 주의 월요일 0시 (로컬)
export const weekStartOf = (ms: number): number => {
  const date = new Date(ms);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7)).getTime();
};

// 이번 주를 끝으로 한 주 시작 시각들 (오래된 것부터)
export const weekStartsOf = (now: number, weeks = HABIT_WEEKS): readonly number[] => {
  const current = new Date(weekStartOf(now));
  return Array.from({ length: weeks }, (_, index) =>
    new Date(current.getFullYear(), current.getMonth(), current.getDate() - 7 * (weeks - 1 - index)).getTime(),
  );
};

/**
 * 습관 기록 → 기간 합계 + 주별 추세 (HB-01)
 * @param options.days - 기간 (오늘 포함), cwd - 프로젝트 필터 (없으면 전부)
 */
export const aggregateHabits = (
  events: readonly HabitEvent[],
  options: { readonly days: number; readonly now: number; readonly cwd?: string | null },
): HabitReport => {
  const scoped = events.filter((event) => !options.cwd || event.cwd === options.cwd);
  const start = periodStart(options.now, options.days);
  const inPeriod = scoped.filter((event) => event.at >= start && event.at <= options.now);
  const weeks = weekStartsOf(options.now).map((weekStart) => ({
    start: weekStart,
    ...sumOf(scoped.filter((event) => weekStartOf(event.at) === weekStart)),
  }));
  return { ...sumOf(inPeriod), weeks };
};

/**
 * AI 작성 비중 (추정): Claude 줄 ÷ 내 커밋 추가 줄, 0~1로 자름
 * @returns 분모가 0이면 null (0%로 보이지 않게)
 */
export const aiShareOf = (aiLines: number, committed: number): number | null =>
  committed > 0 ? Math.min(1, aiLines / committed) : null;

// 커밋 한 개의 시각과 추가 줄 (git.authoredLines)
export type CommitLines = { readonly at: number; readonly added: number };

// [start, end) 사이 커밋 추가 줄 합
export const committedIn = (commits: readonly CommitLines[], start: number, end = Number.POSITIVE_INFINITY): number =>
  commits.filter((commit) => commit.at >= start && commit.at < end).reduce((total, commit) => total + commit.added, 0);

// 주별 AI 작성 비중 (분모 0인 주는 null — 선을 끊음)
export const weeklySharesOf = (
  weeks: readonly HabitWeek[],
  commits: readonly CommitLines[],
): readonly (number | null)[] =>
  weeks.map((week, index) => aiShareOf(week.aiLines, committedIn(commits, week.start, weeks[index + 1]?.start)));
