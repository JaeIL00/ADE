import { describe, expect, it } from "vitest";
import type { RateLimitInfo } from "#shared/domain/agent.mts";
import { INITIAL_SEEN, usageNotices } from "./use-usage-alerts.mts";

const NOW = new Date(2026, 2, 17, 22, 0).getTime();
const RESET = Math.floor(new Date(2026, 2, 18, 2, 46).getTime() / 1000);
const info = (utilization: number, status: RateLimitInfo["status"] = "allowed"): RateLimitInfo =>
  ({
    status,
    limitType: "five_hour",
    fiveHour: { utilization, resetsAt: RESET },
    sevenDay: { utilization: 0.1, resetsAt: null },
  }) as unknown as RateLimitInfo;

describe("usageNotices", () => {
  it("기준을 새로 넘으면 기준 알림 한 번", () => {
    const first = usageNotices(INITIAL_SEEN, info(0.5), NOW, [80, 95]);
    expect(first.notices).toEqual([]);
    const crossed = usageNotices(first.seen, info(0.82), NOW, [80, 95]);
    expect(crossed.notices).toEqual([{ kind: "threshold", message: expect.stringContaining("5시간 한도의 80%") }]);
    expect(usageNotices(crossed.seen, info(0.83), NOW, [80, 95]).notices).toEqual([]);
  });

  it("한도에 닿은 갱신은 기준 알림 없이 재개 시각을 담은 한도 알림 하나, 다시 알리지 않음", () => {
    const seen = usageNotices(INITIAL_SEEN, info(0.5), NOW, [80, 95]).seen;
    const limited = usageNotices(seen, info(1, "rejected"), NOW, [80, 95]);
    expect(limited.notices).toEqual([
      { kind: "limit", message: expect.stringMatching(/^사용 한도에 도달했습니다\. .*02:46에 다시 쓸 수 있습니다\.$/) },
    ]);
    expect(usageNotices(limited.seen, info(1, "rejected"), NOW, [80, 95]).notices).toEqual([]);
  });
});
