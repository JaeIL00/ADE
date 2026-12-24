import { describe, expect, it, vi } from "vitest";
import { ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";
import { reopenWorkspace, reopenNeeded } from "./workspace-resync.mts";

describe("reopenWorkspace (Workspace Host 재연결 후)", () => {
  it("새 Host에 프로젝트를 다시 엶", async () => {
    const request = vi.fn(async () => ok({ root: "/p", trust: {} }));
    expect(await reopenWorkspace({ request } as never, "/p")).toBe(true);
    expect(request).toHaveBeenCalledWith("workspace.open", { root: "/p" });
  });

  it("다시 열지 못하면 false", async () => {
    const request = vi.fn(async () => err(ipcError("FILE_NOT_FOUND", "없음")));
    expect(await reopenWorkspace({ request } as never, "/gone")).toBe(false);
  });
});

describe("reopenNeeded", () => {
  const a = { id: "a" };
  const b = { id: "b" };
  it("열린 프로젝트가 있고 이전 클라이언트와 다른 새 클라이언트면 다시 열어야 함", () => {
    expect(reopenNeeded(a, b, "/p")).toBe(true);
  });
  it("처음 연결·같은 클라이언트·연결 중(null)·프로젝트 없음은 아님", () => {
    expect(reopenNeeded(null, a, "/p")).toBe(false);
    expect(reopenNeeded(a, a, "/p")).toBe(false);
    expect(reopenNeeded(a, null, "/p")).toBe(false);
    expect(reopenNeeded(a, b, null)).toBe(false);
  });
});
