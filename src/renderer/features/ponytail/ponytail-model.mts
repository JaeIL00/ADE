import type { PonytailLevel } from "#shared/domain/ponytail.mts";
import { type Snapshot, percent, stamp, taskKey, testsLabel } from "#shared/vendor/ponytail/metrics.mts";
import type { PonytailBand } from "../../stores/ponytail-band.mts";

/**
 * 캡슐에 보일 레벨 (PT-02·09): 세션 중이면 훅이 확정한 값, 세션 전이면 이 탭에서 고른 값, 없으면 기본 레벨
 * shortcut: off는 SessionStart 훅이 아무것도 쓰지 않아 고른 값·기본값으로 보임 — 훅 출력이 생기면 그쪽을 따름
 */
export const shownLevel = (input: {
  readonly confirmed: PonytailLevel | null;
  readonly planned: PonytailLevel | null;
  readonly defaultLevel: PonytailLevel;
}): PonytailLevel => input.confirmed ?? input.planned ?? input.defaultLevel;

// 원장의 작업 이름 (기획 7.2): 대화 제목, 없으면 `/`로 시작하지 않는 첫 프롬프트 첫 줄 60자
export const taskNameOf = (title: string | null, prompts: readonly (string | null)[]): string =>
  title?.trim() ||
  (prompts.find((text) => text !== null && text.trim() !== "" && !text.trim().startsWith("/")) ?? "")
    .trim()
    .split("\n")[0]
    ?.slice(0, 60) ||
  "";

/**
 * 띠 누적값 → 원장 한 행 (ponytail snapshot과 같은 값, project는 main이 채움)
 */
export const snapshotOf = (
  band: PonytailBand,
  meta: {
    readonly session: string;
    readonly startedAt: number;
    readonly name: string;
    readonly model: string;
    readonly level: PonytailLevel;
  },
): Omit<Snapshot, "project"> => ({
  key: taskKey(meta.session, meta.startedAt),
  started: stamp(meta.startedAt),
  name: meta.name,
  session: meta.session,
  level: meta.level,
  model: meta.model,
  cost: +band.spent.toFixed(4),
  lastTurn: band.turnCosts.at(-1) ?? null,
  turns: band.turns,
  agentMs: band.busyMs,
  tokens: band.tokens,
  reuse: percent(band.reused, band.created) ?? null,
  reused: band.reused,
  created: band.created,
  callersOpen: band.openCallers.length,
  tests: testsLabel(band.tests),
});
