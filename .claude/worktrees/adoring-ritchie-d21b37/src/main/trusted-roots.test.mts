import { describe, expect, it } from "vitest";
import { AppConfigSchema } from "#shared/domain/config.mts";
import { computeTrustedRoots } from "./trusted-roots.mts";

const config = AppConfigSchema.parse({
  projects: {
    "/a": { trusted: true, trustHash: "h-a" },
    "/b": { trusted: true, trustHash: "old" },
    "/c": { trusted: false, trustHash: "h-c" },
    "/d": { trusted: true, trustHash: null },
  },
});

// 현재 해시를 돌려주는 가짜 검사기
const currentHash = async (root: string): Promise<string> =>
  ({ "/a": "h-a", "/b": "h-b", "/c": "h-c", "/d": "h-d" })[root] ?? "";

describe("computeTrustedRoots", () => {
  it("신뢰했고 저장된 해시가 현재와 같은 루트만 (D8)", async () => {
    expect(await computeTrustedRoots(config, currentHash)).toEqual(["/a"]);
  });

  it("검사가 실패한 루트(폴더 삭제 등)는 제외", async () => {
    const failing = async (root: string): Promise<string> =>
      root === "/a" ? Promise.reject(new Error("ENOENT")) : "x";
    expect(await computeTrustedRoots(config, failing)).toEqual([]);
  });
});
