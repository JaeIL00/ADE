import { describe, expect, it } from "vitest";
import { thinkingLabel } from "./thinking-label.mts";

describe("thinkingLabel (목업 05-05)", () => {
  it("생각 중이면 경과, 시각이 아직 없으면 경과 없이", () => {
    expect(thinkingLabel({ streaming: true, startedAt: 1_000, now: 4_200 })).toBe("생각 중… 3초");
    expect(thinkingLabel({ streaming: true, now: 4_200 })).toBe("생각 중…");
  });

  it("끝나면 걸린 시간, 1분 넘으면 분·초, 1초 안이면 잠깐, 불러온 기록은 생각", () => {
    expect(thinkingLabel({ streaming: false, startedAt: 0, updatedAt: 6_400, now: 99 })).toBe("6초 동안 생각함");
    expect(thinkingLabel({ streaming: false, startedAt: 0, updatedAt: 72_000, now: 99 })).toBe("1분 12초 동안 생각함");
    expect(thinkingLabel({ streaming: false, startedAt: 0, updatedAt: 400, now: 99 })).toBe("잠깐 생각함");
    expect(thinkingLabel({ streaming: false, now: 99 })).toBe("생각");
  });
});
