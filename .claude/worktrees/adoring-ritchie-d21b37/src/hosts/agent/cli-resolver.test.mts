import { describe, expect, it, vi } from "vitest";
import { createCliResolver } from "./cli-resolver.mts";

describe("createCliResolver", () => {
  it("찾은 경로는 다시 탐지하지 않고 재사용", async () => {
    const detect = vi.fn(async () => "/usr/local/bin/claude");
    const resolver = createCliResolver(detect);
    expect(await resolver.path()).toBe("/usr/local/bin/claude");
    expect(await resolver.path()).toBe("/usr/local/bin/claude");
    expect(detect).toHaveBeenCalledTimes(1);
    expect(detect).toHaveBeenCalledWith(null);
  });

  it("못 찾으면 다음 요청 때 다시 탐지", async () => {
    const detect = vi.fn(async (): Promise<string | null> => null);
    const resolver = createCliResolver(detect);
    await resolver.path();
    await resolver.path();
    expect(detect).toHaveBeenCalledTimes(2);
  });

  it("설정의 수동 경로를 받으면 캐시를 비우고 그 경로로 탐지", async () => {
    const detect = vi.fn(async (manual: string | null) => manual ?? "/auto/claude");
    const resolver = createCliResolver(detect);
    expect(await resolver.path()).toBe("/auto/claude");
    resolver.configure("/manual/claude");
    expect(await resolver.path()).toBe("/manual/claude");
    expect(detect).toHaveBeenLastCalledWith("/manual/claude");
  });

  it("같은 경로로 다시 설정해도 캐시를 비움 (업데이트 후 재확인)", async () => {
    const detect = vi.fn(async () => "/auto/claude");
    const resolver = createCliResolver(detect);
    await resolver.path();
    resolver.configure(null);
    await resolver.path();
    expect(detect).toHaveBeenCalledTimes(2);
  });

  it("탐지하지 않는 모드(가짜 Agent Host)는 항상 null", async () => {
    const detect = vi.fn(async () => "/auto/claude");
    const resolver = createCliResolver(detect, { disabled: true });
    expect(await resolver.path()).toBeNull();
    expect(detect).not.toHaveBeenCalled();
  });
});
