import { describe, expect, it } from "vitest";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { TreeEntry } from "#shared/domain/fs.mts";
import { defaultSavePathOf, nextUntitledPath, saveDirOf } from "./untitled.mts";

const p = (path: string): ProjectPath => path as ProjectPath;
const entry = (path: string, type: TreeEntry["type"]): TreeEntry => ({
  name: path.split("/").at(-1) ?? path,
  path: p(path),
  type,
  ignored: false,
});

describe("nextUntitledPath", () => {
  it("열린 새 파일 탭이 쓰지 않는 가장 작은 번호", () => {
    expect(nextUntitledPath([])).toBe("제목 없음-1");
    expect(nextUntitledPath(["제목 없음-1", "제목 없음-2"])).toBe("제목 없음-3");
    expect(nextUntitledPath(["제목 없음-2"])).toBe("제목 없음-1");
  });
});

describe("saveDirOf", () => {
  it("고른 폴더는 그 폴더, 파일은 부모, 없으면 루트", () => {
    const siblings = [entry("src/api", "dir"), entry("src/a.ts", "file")];
    expect(saveDirOf(p("src/api"), siblings)).toBe("src/api");
    expect(saveDirOf(p("src/a.ts"), siblings)).toBe("src");
    expect(saveDirOf(p("README.md"), undefined)).toBe("");
    expect(saveDirOf(null, undefined)).toBe("");
  });
});

describe("defaultSavePathOf", () => {
  it("루트 + 폴더 + 이름 (루트면 폴더 생략)", () => {
    expect(defaultSavePathOf("/r/app", p("src/api"), "제목 없음-1")).toBe("/r/app/src/api/제목 없음-1");
    expect(defaultSavePathOf("/r/app/", p(""), "제목 없음-1")).toBe("/r/app/제목 없음-1");
  });
});
