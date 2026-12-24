import { describe, expect, it, vi } from "vitest";
import { SHIKI_LANGUAGES, languageOf } from "../../theme/shiki-theme.mts";
import {
  LANGUAGE_LOADERS,
  belongsToWorkspace,
  diffModelPathOf,
  installEditorTheme,
  modelPathOf,
} from "./monaco-loader.mts";

describe("monaco-loader", () => {
  it("판별하는 모든 언어에 불러오기 함수가 있다", () => {
    expect(SHIKI_LANGUAGES.filter((id) => !(id in LANGUAGE_LOADERS))).toEqual([]);
    const paths = ["A.java", "a.kt", "a.swift", "a.c", "a.cpp", "a.cs", "a.php", "a.rb", "a.scss", "a.vue", "a.svelte"];
    const more = ["a.xml", "a.gql", "a.dart", "a.lua", "a.ini", ".env", "Makefile", "a.prisma", "a.scala", "a.less"];
    expect([...paths, ...more].map(languageOf).filter((id) => !(id in LANGUAGE_LOADERS))).toEqual([]);
  });

  it("모델 경로는 파일 URI", () => {
    expect(modelPathOf("src/a.ts")).toBe("file:///src/a.ts");
  });

  it("diff 모델 경로도 작업 공간마다 따로 (두 워크트리의 같은 파일 diff가 모델을 공유하지 않게)", () => {
    expect(diffModelPathOf("original", "unstaged", "src/a.ts")).toBe("diff-original:///unstaged/src/a.ts");
    expect(diffModelPathOf("modified", "staged", "src/a.ts", "w1")).toBe("diff-modified:///@ws/w1/staged/src/a.ts");
    expect(diffModelPathOf("original", "staged", "src/a.ts", "w1")).not.toBe(
      diffModelPathOf("original", "staged", "src/a.ts", "w2"),
    );
  });

  it("작업 공간의 모델 (보관·삭제 때 해제할 것): 파일·diff 모델, 다른 작업 공간·접두사가 겹치는 id는 제외", () => {
    const uris = [
      modelPathOf("a.ts", "w1"),
      diffModelPathOf("original", "staged", "a.ts", "w1"),
      diffModelPathOf("modified", "staged", "a.ts", "w1"),
      modelPathOf("a.ts", "w10"),
      modelPathOf("a.ts"),
    ];
    expect(uris.filter((uri) => belongsToWorkspace(uri, "w1"))).toEqual(uris.slice(0, 3));
  });
});

describe("installEditorTheme", () => {
  // 가짜 Shiki·브리지: 불러온 테마와 적용 호출을 기록
  const fakes = () => {
    const themes: string[] = [];
    const highlighter = {
      getLoadedThemes: () => themes,
      loadTheme: vi.fn(async (theme: { name: string }) => void themes.push(theme.name)),
      getTheme: (name: string) => ({ name, colors: {}, tokenColors: [] }),
    };
    const bridge = { setTheme: vi.fn(), registerLanguages: vi.fn() };
    const toMonacoTheme = vi.fn(() => ({ base: "vs", inherit: true, rules: [], colors: {} }));
    return { loaded: { highlighter, bridge, toMonacoTheme } as never, highlighter, bridge };
  };

  it("새 테마만 불러오고, 바꿀 때마다 브리지로 적용 (두 번째 테마부터 색이 빠지던 문제)", async () => {
    const { loaded, bridge, highlighter } = fakes();
    await installEditorTheme(loaded, { name: "light-a" });
    await installEditorTheme(loaded, { name: "dark-b" });
    await installEditorTheme(loaded, { name: "light-a" });
    expect(highlighter.loadTheme).toHaveBeenCalledTimes(2);
    expect(bridge.setTheme).toHaveBeenCalledTimes(3);
    expect(bridge.setTheme).toHaveBeenLastCalledWith("light-a", expect.anything());
  });
});
