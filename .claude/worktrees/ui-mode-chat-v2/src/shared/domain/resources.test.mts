import { describe, expect, it } from "vitest";
import {
  type ResourceSnapshot,
  memoryText,
  parsePsRows,
  pressureOfFree,
  pressureOfLevel,
  resourceLevelOf,
  resourceStatusText,
  treeMemoryOf,
} from "./resources.mts";

const GB = 1024 ** 3;
const snapshot = (patch: Partial<ResourceSnapshot> = {}): ResourceSnapshot => ({
  chats: 3,
  running: 1,
  queued: 0,
  maxRunning: 4,
  appMemory: 2.1 * GB,
  totalMemory: 16 * GB,
  pressure: "normal",
  workspaces: [],
  ...patch,
});

describe("리소스 상태", () => {
  it("정상 · 한도가 차거나 메모리가 커지면 주의 · 8 GB·시스템 부족이면 위험", () => {
    expect(resourceLevelOf(snapshot())).toBe("normal");
    expect(resourceLevelOf(snapshot({ running: 4 }))).toBe("caution");
    expect(resourceLevelOf(snapshot({ appMemory: 6.2 * GB }))).toBe("caution");
    expect(resourceLevelOf(snapshot({ pressure: "warn" }))).toBe("caution");
    expect(resourceLevelOf(snapshot({ appMemory: 8.6 * GB }))).toBe("danger");
    expect(resourceLevelOf(snapshot({ pressure: "critical" }))).toBe("danger");
  });

  it("상태 바 글자", () => {
    expect(resourceStatusText(snapshot())).toBe("대화 1/4 · 메모리 2.1 GB");
    expect(resourceStatusText(snapshot({ running: 4, queued: 1 }))).toBe("대화 4/4 · 메모리 2.1 GB · 대기 1");
    expect(resourceStatusText(snapshot({ appMemory: 8.6 * GB }))).toBe("대화 1/4 · 메모리 8.6 GB · 여유 없음");
    expect(memoryText(300 * 1024 ** 2)).toBe("300 MB");
  });

  it("프로세스 트리 메모리: 앱 아래 자손만 (KB → 바이트)", () => {
    const rows = parsePsRows("  10   1  100\n  11  10  200\n  12  11  300\n  13   1  999\n bad line\n");
    expect(treeMemoryOf(rows, 10)).toBe(600 * 1024);
  });

  it("시스템 압력", () => {
    expect(pressureOfLevel(1)).toBe("normal");
    expect(pressureOfLevel(2)).toBe("warn");
    expect(pressureOfLevel(4)).toBe("critical");
    expect(pressureOfFree(1, 16)).toBe("critical");
    expect(pressureOfFree(3, 16)).toBe("warn");
    expect(pressureOfFree(8, 16)).toBe("normal");
  });
});
