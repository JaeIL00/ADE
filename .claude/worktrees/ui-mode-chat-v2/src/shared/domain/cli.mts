import { z } from "zod";

// 앱이 지원하는 claude CLI 최소 버전 (목업 12-02)
export const MIN_CLI_VERSION = "2.1.200";

export const CliInfoSchema = z.object({
  // 탐지된 실행 파일 (없으면 null)
  path: z.string().nullable(),
  version: z.string().nullable(),
  compatible: z.boolean(),
  // auto: 로그인 셸 PATH·알려진 위치, manual: 설정에서 지정
  source: z.enum(["auto", "manual"]),
  // claude auth status --json (한도 소모 없음, M0-S13). 확인 못 하면 null
  loggedIn: z.boolean().nullable(),
  subscriptionType: z.string().nullable(),
  // 자동 탐지가 찾지 못했을 때 확인한 곳 (목업 12-03: 어디를 봤는지 숨기지 않음). "$PATH" = 로그인 셸 PATH
  searched: z.array(z.string()).optional(),
});

// `claude auth status --json` 출력 → 로그인 여부·구독 (이메일은 쓰지 않음)
export const parseAuthStatus = (
  stdout: string,
): { readonly loggedIn: boolean | null; readonly subscriptionType: string | null } => {
  const parsed = ((): unknown => {
    try {
      return JSON.parse(stdout);
    } catch {
      return null;
    }
  })();
  const status = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  return {
    loggedIn: typeof status["loggedIn"] === "boolean" ? status["loggedIn"] : null,
    subscriptionType: typeof status["subscriptionType"] === "string" ? status["subscriptionType"] : null,
  };
};
export type CliInfo = z.infer<typeof CliInfoSchema>;

// "2.1.278 (Claude Code)" → "2.1.278"
export const parseCliVersion = (stdout: string): string | null => /(\d+\.\d+\.\d+)/.exec(stdout)?.[1] ?? null;

// 점 구분 버전 비교 (a가 b 이상인지)
export const versionAtLeast = (a: string, b: string): boolean => {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  const diff = [0, 1, 2].map((index) => (left[index] ?? 0) - (right[index] ?? 0)).find((value) => value !== 0);
  return (diff ?? 0) >= 0;
};

// `claude update` 결과 (설정 창 업데이트 버튼)
export const CliUpdateSchema = z.object({
  status: z.enum(["updated", "upToDate"]),
  before: z.string().nullable(),
  info: CliInfoSchema,
});
export type CliUpdate = z.infer<typeof CliUpdateSchema>;

type UpdateRun = {
  readonly before: string | null;
  readonly after: string | null;
  // 종료 코드 0
  readonly ok: boolean;
  // stdout + stderr
  readonly output: string;
};

export type UpdateOutcome =
  { readonly status: "updated" | "upToDate" } | { readonly status: "failed"; readonly message: string };

// 패키지 관리자로 설치한 claude는 그 도구로 업데이트해야 함
const managerHint = (output: string): string | null =>
  /\bbrew\b|homebrew/i.test(output)
    ? "Homebrew로 설치한 claude입니다. 터미널에서 brew로 업데이트하세요."
    : /\bnpm\b/i.test(output)
      ? "npm으로 설치한 claude입니다. 터미널에서 npm으로 업데이트하세요."
      : null;

/**
 * `claude update` 실행 결과 판정: 성공 여부는 종료 코드와 전후 버전으로 (출력 문구는 CLI 버전마다 다름)
 * @returns updated·upToDate, 실패면 원인 + 다음 행동 문구
 */
export const classifyCliUpdate = ({ before, after, ok, output }: UpdateRun): UpdateOutcome => {
  const lastLine =
    output
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .at(-1) ?? "";
  const failed = !ok || after === null;
  return failed
    ? {
        status: "failed",
        message:
          managerHint(output) ??
          `업데이트하지 못했습니다${lastLine ? `: ${lastLine}` : ""}. 터미널에서 claude update를 실행해 보세요.`,
      }
    : { status: before !== null && versionAtLeast(before, after) ? "upToDate" : "updated" };
};

// 요금 방식: 구독 로그인(토큰 단위 청구 없음) · API 키(비용이 실제 청구) · 모름
export type BillingMode = "subscription" | "api" | "unknown";

/**
 * 로그인 정보 → 요금 방식 (비용 숫자를 어디에 얼마나 드러낼지 정함)
 * 로그인했는데 구독 종류가 없으면 API 키(콘솔 키·환경 변수)로 봄
 */
export const billingModeOf = (info: Pick<CliInfo, "loggedIn" | "subscriptionType"> | null): BillingMode =>
  info?.loggedIn !== true ? "unknown" : info.subscriptionType ? "subscription" : "api";

// 확인한 곳 표시: "$PATH"는 말로 (경로는 화면에서 홈 폴더를 ~로 줄임)
export const searchedLabel = (place: string): string => (place === "$PATH" ? "로그인 셸 PATH" : place);
