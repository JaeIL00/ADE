import { shortenDir } from "#shared/domain/attachment.mts";
import type { TsStatus } from "#shared/domain/diagnostics.mts";
import { clockText } from "#shared/domain/time-text.mts";

// TS 서버에 알릴 파일 (TS·JS 계열)
const TS_LIKE = /\.(?:[cm]?tsx?|[cm]?jsx?)$/;
export const isTsLike = (path: string): boolean => TS_LIKE.test(path) && !path.endsWith(".d.ts");

type Counts = { readonly errors: number; readonly warnings: number };

export type TsStatusView = {
  readonly text: string;
  readonly tone: "normal" | "warning" | "danger";
  // 짧은 설명 (툴팁 대신 title)
  readonly title: string;
  readonly busy: boolean;
};

const UNAVAILABLE: Readonly<Record<Extract<TsStatus, { state: "unavailable" }>["reason"], string>> = {
  noTsconfig: "tsconfig.json이 없어 진단을 실행하지 않습니다.",
  nodeMissing: "TypeScript 6 이하 프로젝트는 node가 필요합니다. 로그인 셸 PATH에 node를 설치하세요.",
  binaryMissing: "프로젝트의 TypeScript에서 서버 실행 파일을 찾지 못했습니다. npm install을 다시 실행하세요.",
  untrusted: "신뢰하지 않은 프로젝트는 TS 서버를 실행하지 않습니다.",
  startFailed: "TS 서버를 시작하지 못했습니다. 상태 바의 TS를 눌러 다시 시작하세요.",
};

// 자동 재시작을 일으킨 설정 파일 이름 (모르면 감시하는 두 파일을 함께)
export const configFileName = (file: string | undefined): string => file?.split("/").at(-1) ?? "tsconfig·package.json";

/**
 * 상태 바 TS 항목 (TS-03): 버전 · 오류·경고 수 · 분석 중 · 멈춤
 * @returns 숨길 상태(off)는 null
 */
export const tsStatusView = (status: TsStatus, counts: Counts): TsStatusView | null => {
  // 0인 개수는 숨김 (DS 11.14 점진적 공개): 문제가 있을 때만 글자가 늘어남
  const summary = [counts.errors > 0 && `오류 ${counts.errors}`, counts.warnings > 0 && `경고 ${counts.warnings}`]
    .filter((part): part is string => typeof part === "string")
    .join(" · ");
  switch (status.state) {
    case "off":
      return null;
    case "starting":
      return { text: "TS 분석 중…", tone: "normal", title: "TS 서버를 시작하는 중입니다.", busy: true };
    case "restarting":
      return {
        text: "TS 재시작 중…",
        tone: "normal",
        // 저절로 다시 시작하면 이유를 밝힘 (사용자가 누르지 않았는데 진단이 흐려지면 이상해 보임)
        title:
          status.reason === "config"
            ? `${configFileName(status.file)}이 바뀌어 다시 시작하는 중입니다. 기존 진단은 흐리게 표시됩니다.`
            : "기존 진단은 흐리게 표시됩니다.",
        busy: true,
      };
    case "ready":
      return {
        text: summary === "" ? `TS ${status.server.version}` : `TS ${status.server.version} · ${summary}`,
        tone: counts.errors > 0 ? "danger" : counts.warnings > 0 ? "warning" : "normal",
        title: `${status.server.kind === "tsserver" ? "tsserver" : "LSP"} · PID ${status.server.pid}${summary === "" ? " · 오류·경고 없음" : ""}`,
        busy: false,
      };
    case "crashed":
      // 목업 15-09·15-11 "TS 서버 중지됨": 무엇이 멈췄는지 (항목 앞 octagon-alert)
      return { text: "TS 서버 중지됨", tone: "danger", title: `${status.message} 다시 시작하세요.`, busy: false };
    case "unavailable":
      return {
        text: status.reason === "noTsconfig" || status.reason === "untrusted" ? "TS 꺼짐" : "TS 사용 불가",
        tone: status.reason === "noTsconfig" || status.reason === "untrusted" ? "normal" : "warning",
        // 원문 오류는 다음 줄 (안내 문장 뒤에 이어 붙이면 원인과 다음 행동이 섞여 읽힘)
        title: status.message ? `${UNAVAILABLE[status.reason]}\n${status.message}` : UNAVAILABLE[status.reason],
        busy: false,
      };
    default:
      return null;
  }
};

// 상태 바에 보일지: tsconfig 없는 프로젝트(파이썬·문서 등)에 "TS 꺼짐"을 늘 띄우지 않음 (사유는 문제 패널에)
export const showsInStatusBar = (status: TsStatus): boolean =>
  !(status.state === "unavailable" && status.reason === "noTsconfig");

// 재시작할 수 있는 상태 (서버가 있거나 시작에 실패한 경우)
/**
 * 문제 패널 머리 줄에 보일 것 (P5: 검사하지 않았으면 "오류 0"을 보이지 않음)
 * @returns counts 개수 표시, restart 재시작 버튼 (재시작으로 풀리지 않는 상태면 숨김)
 */
export const problemsHeaderOf = (status: TsStatus): { readonly counts: boolean; readonly restart: boolean } => ({
  counts:
    status.state === "starting" ||
    status.state === "ready" ||
    status.state === "restarting" ||
    status.state === "crashed",
  restart: !(status.state === "off" || (status.state === "unavailable" && status.reason !== "startFailed")),
});

export const canRestart = (status: TsStatus): boolean =>
  status.state === "ready" ||
  status.state === "crashed" ||
  (status.state === "unavailable" && status.reason === "startFailed");

// 재시작 결과 알림 (목업 15-05·06): 전후 오류 수로 효과를 정직하게, 남았으면 [오류 보기]
export type RestartNotice = { readonly title: string; readonly remaining: boolean };

/**
 * @param before - 재시작 전 오류 수
 * @param after - 새 진단이 모두 온 뒤 오류 수 (제때 다 오지 않으면 null — 수를 지어내지 않음)
 */
export const restartNotice = (before: number, after: number | null): RestartNotice =>
  after === null || (before === 0 && after === 0)
    ? { title: "TS 서버를 다시 시작했습니다", remaining: false }
    : after === 0
      ? { title: `TS 서버를 다시 시작했습니다 · 오류 ${before} → 0`, remaining: false }
      : { title: `다시 시작했지만 오류 ${after}개가 남아 있습니다 · ${before} → ${after}`, remaining: true };

/**
 * TS 서버가 멈췄을 때 안내 (목업 15-11): 원인 + 결과(갱신 안 됨) — 에디터 위 문장, 문제 패널은 진단 기준 시각까지
 * @param clock - 마지막으로 진단을 받은 시각 "14:02" (받은 적 없으면 null)
 */
export const crashedNoteOf = (message: string, variant: "editor" | "problems", clock: string | null): string =>
  variant === "editor"
    ? `${message} 오류·경고 표시가 갱신되지 않습니다.`
    : clock === null
      ? `${message} 다시 시작하면 열린 파일을 다시 검사합니다.`
      : // 비우면 "문제 없음"으로 오해하므로 지난 진단을 흐리게 두고 언제 것인지 밝힘
        `${message} 아래 진단은 ${clock} 기준이며 갱신되지 않습니다.`;

// 마지막 진단 배치 시각 (없으면 null)
export const lastDiagnosedAt = (updatedAt: Readonly<Record<string, number>>): number | null => {
  const times = Object.values(updatedAt);
  return times.length > 0 ? Math.max(...times) : null;
};

// 진단 기준 시각 "14:02" (앱 공용 시각 표기, DS 13.3)
export { clockText };

// 문제 패널 빈 상태 (목업 15-05): 검사했으면 "문제 없음" + 근거, 아직 검사한 파일이 없으면 그렇다고 (P5)
export type ProblemsEmpty = { readonly checked: boolean; readonly title: string; readonly detail: string };

/**
 * @param checked - 진단을 받은 파일 수
 * @param at - 마지막 진단 시각 (받은 적 없으면 null)
 */
export const problemsEmptyOf = (version: string, checked: number, at: number | null): ProblemsEmpty =>
  checked === 0 || at === null
    ? { checked: false, title: "검사한 파일 없음", detail: "TS·JS 파일을 열면 오류·경고를 여기에 보여 줍니다." }
    : // 근거(버전·파일 수·시각)가 있어야 "문제 없음"을 믿음 — 낡은 진단을 의심하던 시나리오 D의 끝
      { checked: true, title: "문제 없음", detail: `TS ${version} · 파일 ${checked}개 · ${clockText(at)} 검사` };

/**
 * 문제 패널 파일 묶음 머리 (목업 15-10): 이름이 먼저, 폴더는 뒤에 흐리게 (긴 앞쪽은 줄임)
 * 전체 경로가 머리면 좁은 패널에서 파일 이름이 잘려 어느 파일인지 몰랐음
 */
export const problemGroupLabel = (path: string): { readonly name: string; readonly dir: string } => {
  const slash = path.lastIndexOf("/");
  return { name: path.slice(slash + 1), dir: slash > 0 ? shortenDir(path.slice(0, slash)) : "" };
};

/**
 * "Claude에게 고치게 하기" 기본 요청 (목업 15-07): 입력창이 비어 있을 때만 채움, 보내지는 않음(고쳐 쓰고 ⏎)
 * 고친 뒤 타입 검사로 확인까지 — 고쳤다는 말만 믿지 않게
 * @param severity - 진단 종류 (오류·경고)
 */
export const fixPromptOf = (severity: "error" | "warning"): string =>
  `이 TypeScript ${severity === "error" ? "오류" : "경고"}를 고쳐줘. 고친 뒤 tsc --noEmit으로 확인해줘.`;

// TS 메뉴 머리 (목업 15-03): 어느 TypeScript가 검사하는지 · 오류·경고 수 (메뉴에선 0도 — 요약이므로)
export type TsMenuSummary = { readonly title: string; readonly detail: string };

// 검사 서버 출처 (select.mts: 프로젝트 TS 7 이상은 언어 서버, 미만은 tsserver, 프로젝트에 없으면 앱 내장)
const SOURCE_LABEL: Readonly<Record<"lsp" | "tsserver" | "bundled", string>> = {
  lsp: "프로젝트",
  tsserver: "프로젝트",
  bundled: "앱 내장 (프로젝트에 typescript 없음)",
};

/**
 * TS 상태 메뉴 머리 (목업 15-03 "버전 · 오류 · 경고 수 요약, 클릭 불가")
 * @returns 꺼져 있으면 null
 */
export const tsMenuSummaryOf = (status: TsStatus, counts: Counts): TsMenuSummary | null => {
  const tally = `오류 ${counts.errors} · 경고 ${counts.warnings}`;
  switch (status.state) {
    case "off":
      return null;
    case "starting":
      return { title: "TypeScript 시작 중", detail: "프로젝트를 읽는 중입니다." };
    case "restarting":
      return {
        title: status.server ? `TypeScript ${status.server.version} · 재시작 중` : "TypeScript 재시작 중",
        detail: `${tally} (재시작 전 기준)`,
      };
    case "ready":
      return { title: `TypeScript ${status.server.version} · ${SOURCE_LABEL[status.server.kind]}`, detail: tally };
    case "crashed":
      return { title: "TypeScript 서버 멈춤", detail: "다시 시작하면 진단이 돌아옵니다." };
    case "unavailable":
      return { title: "TypeScript 검사 안 함", detail: tsStatusView(status, counts)?.title ?? "" };
  }
};

// 재시작이 이보다 길면 무엇을 하는지 덧붙임 (목업 15-04 "3초가 넘으면")
const RESTART_DETAIL_AFTER_MS = 3000;

/**
 * 재시작 진행 글 (목업 15-04): "재시작 중… 2.1초"(0.1초 단위), 3초가 넘으면 "프로젝트 파일 다시 읽는 중"
 * @param ms - 재시작을 시작한 뒤 지난 시간
 */
export const restartProgressOf = (ms: number): { readonly text: string; readonly detail: string | null } => ({
  text: `재시작 중… ${(Math.max(0, ms) / 1000).toFixed(1)}초`,
  detail: ms >= RESTART_DETAIL_AFTER_MS ? "프로젝트 파일 다시 읽는 중" : null,
});

// TS 로그 시트 (목업 15-03 "TS 로그 보기"): 본문 · 잘린 줄 안내 · 비었을 때 이유
export type TsLogView = {
  readonly text: string;
  readonly note: string | null;
  readonly empty: { readonly title: string; readonly detail: string } | null;
};

// 로그가 비어 있는 이유 (서버를 띄운 적이 없으면 시작·종료 기록도 없음)
const emptyLogDetailOf = (status: TsStatus): string =>
  status.state === "unavailable"
    ? `${UNAVAILABLE[status.reason]} 서버를 실행하지 않아 기록이 없습니다.`
    : status.state === "off"
      ? "TS 서버가 아직 시작되지 않았습니다. TS·JS 파일이 있는 프로젝트를 열면 기록이 쌓입니다."
      : status.state === "starting"
        ? "TS 서버를 시작하는 중입니다. 잠시 뒤 새로 고치세요."
        : "TS 서버가 아직 아무것도 기록하지 않았습니다.";

/**
 * @param log - Host가 보관한 최근 줄 · 넘쳐서 버린 줄 수
 */
export const tsLogViewOf = (
  status: TsStatus,
  log: { readonly lines: readonly string[]; readonly dropped: number },
): TsLogView => ({
  text: log.lines.join("\n"),
  note:
    log.dropped > 0
      ? `최근 ${log.lines.length.toLocaleString("ko-KR")}줄만 보관합니다 · 앞의 ${log.dropped.toLocaleString("ko-KR")}줄 생략`
      : null,
  empty: log.lines.length === 0 ? { title: "로그 없음", detail: emptyLogDetailOf(status) } : null,
});
