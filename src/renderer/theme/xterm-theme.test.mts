import { describe, expect, it } from "vitest";
import { buildXtermTheme } from "./xterm-theme.mts";

describe("buildXtermTheme", () => {
  it("커서는 액센트, ANSI 16색이 모두 채워진다", () => {
    const theme = buildXtermTheme({
      background: "#fff",
      foreground: "#111",
      accent: "#c96",
      selection: "#eee",
      selectionInactive: "#ddd",
      muted: "#777",
      red: "#r",
      green: "#g",
      yellow: "#y",
      blue: "#b",
      magenta: "#m",
      cyan: "#c",
      scrollThumb: "#s",
      scrollThumbHover: "#sh",
    });
    expect(theme["cursor"]).toBe("#c96");
    // 포커스가 없으면 선택도 비활성 색 (목업 09-10)
    expect([theme["selectionBackground"], theme["selectionInactiveBackground"]]).toEqual(["#eee", "#ddd"]);
    expect([theme["scrollbarSliderBackground"], theme["scrollbarSliderHoverBackground"]]).toEqual(["#s", "#sh"]);
    const ansi = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"];
    const all = [...ansi, ...ansi.map((name) => `bright${name[0]?.toUpperCase()}${name.slice(1)}`)];
    expect(all.filter((name) => !theme[name])).toEqual([]);
  });
});
