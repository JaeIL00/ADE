import { describe, expect, it } from "vitest";
import { notePtyOutput, useDevPorts } from "./dev-ports.mts";
import { createScope } from "./scope.mts";

describe("notePtyOutput", () => {
  it("두 덩어리로 나뉜 DevTools 줄도 찾음", () => {
    const scope = createScope("dev-ports-split");
    notePtyOutput("DevTools listening on ws://127.0.0.1:92", scope);
    notePtyOutput("22/devtools/browser/abc\r\n", scope);
    expect(useDevPorts.of(scope).getState().debugPorts).toEqual([9222]);
  });
});
