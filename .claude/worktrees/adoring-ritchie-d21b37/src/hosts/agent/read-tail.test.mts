import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readTail } from "./read-tail.mts";

describe("readTail", () => {
  it("작으면 전체, 크면 끝부분 + 생략 표시", async () => {
    const path = join(await mkdtemp(join(tmpdir(), "ade-tail-")), "out.log");
    await writeFile(path, "0123456789");
    expect(await readTail(path, 100)).toBe("0123456789");
    expect(await readTail(path, 4)).toBe("… 앞부분 6바이트 생략\n6789");
  });
});
