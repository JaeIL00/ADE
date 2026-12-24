import { describe, expect, it } from "vitest";
import { iconManifest, resolveIconId } from "./file-icons.mts";

const file = (name: string, light = false): string =>
  resolveIconId(iconManifest, { name, isDir: false, expanded: false, light });
const dir = (name: string, expanded = false): string =>
  resolveIconId(iconManifest, { name, isDir: true, expanded, light: false });

describe("resolveIconId", () => {
  it("파일 이름 매핑이 확장자보다 우선", () => {
    expect(file("package.json")).toBe("nodejs");
    expect(file("tsconfig.json")).toBe("tsconfig");
    expect(file("README.md")).toBe("readme");
  });

  it("긴 확장자부터 맞춤", () => {
    expect(file("file-icons.test.mts")).toBe("test-ts");
    expect(file("env.d.mts")).toBe("typescript-def");
    expect(file("App.tsx")).toBe("react_ts");
    expect(file("index.mts")).toBe("typescript");
  });

  it("모르는 파일은 기본 아이콘", () => {
    expect(file("Makefile.unknownext")).toBe("file");
    expect(file("noext")).toBe("file");
  });

  it("밝은 테마 변형이 있으면 사용", () => {
    expect(file("Cargo.toml", true)).toBe("toml_light");
    expect(file("Cargo.toml")).toBe("toml");
    expect(file("index.mts", true)).toBe("typescript");
  });

  it("폴더는 이름과 펼침 상태로 결정", () => {
    expect(dir("src")).toBe("folder-src");
    expect(dir("SRC", true)).toBe("folder-src-open");
    expect(dir("zzz-unknown")).toBe("folder");
    expect(dir("zzz-unknown", true)).toBe("folder-open");
  });
});
