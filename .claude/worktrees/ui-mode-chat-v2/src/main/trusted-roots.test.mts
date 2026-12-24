import { describe, expect, it } from "vitest";
import { AppConfigSchema } from "#shared/domain/config.mts";
import { computeTrustedRoots, inheritedTrust } from "./trusted-roots.mts";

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

describe("inheritedTrust", () => {
  const parent = {
    trusted: true,
    trustHash: "h",
    trustedAt: 1,
    trustKeys: ["hook:a"],
    layout: null,
    lastChat: null,
  };

  it("메인 체크아웃을 신뢰했고 해시가 같으면 상속", () => {
    expect(inheritedTrust(parent, "h", "h", 9)).toEqual({
      trusted: true,
      trustHash: "h",
      trustedAt: 9,
      trustKeys: ["hook:a"],
    });
  });

  it("해시가 다르거나(복사 안 한 settings.local.json) 신뢰 안 했으면 확인 시트로", () => {
    expect(inheritedTrust(parent, "h", "other", 9)).toBeNull();
    expect(inheritedTrust(parent, "changed", "changed", 9)).toBeNull();
    expect(inheritedTrust({ ...parent, trusted: false }, "h", "h", 9)).toBeNull();
    expect(inheritedTrust(undefined, "h", "h", 9)).toBeNull();
  });
});
