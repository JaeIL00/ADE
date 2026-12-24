import { describe, expect, it } from "vitest";
import { addPorts, devtoolsPortsIn, electronHintIn, portsIn, sharedPorts } from "./dev-ports.mts";

describe("dev 서버 포트", () => {
  it("localhost·127.0.0.1 주소의 포트 (색 코드 무시)", () => {
    expect(portsIn("  ➜  Local:   \x1b[36mhttp://localhost:\x1b[1m5173\x1b[22m/\x1b[39m")).toEqual([5173]);
    expect(portsIn("listening on http://127.0.0.1:3000 and 0.0.0.0:3000")).toEqual([3000]);
    expect(portsIn("no ports here: 12:30")).toEqual([]);
  });

  it("목록에 더하고 겹침 찾기", () => {
    expect(addPorts([5173], [3000, 5173])).toEqual([3000, 5173]);
    expect(sharedPorts([5173, 3000], [[5173], [8080]])).toEqual([5173]);
  });

  it("DevTools 줄은 디버깅 포트로만", () => {
    const line = "DevTools listening on ws://0.0.0.0:9222/devtools/browser/abc\n  ➜  Local:   http://localhost:5173/";
    expect(devtoolsPortsIn(line)).toEqual([9222]);
    expect(portsIn(line)).toEqual([5173]);
  });

  it("127.0.0.1·localhost·[::1]도 (색 코드 무시)", () => {
    expect(devtoolsPortsIn("DevTools listening on ws://[::1]:9339/devtools/browser/x")).toEqual([9339]);
    expect(devtoolsPortsIn("\x1b[2mDevTools listening on ws://127.0.0.1:9339/devtools/browser/x\x1b[22m")).toEqual([
      9339,
    ]);
    expect(devtoolsPortsIn("DevTools listening on ws://localhost:9340/devtools/browser/y")).toEqual([9340]);
    expect(devtoolsPortsIn("listening on http://localhost:5173/")).toEqual([]);
  });

  it("electron-vite 흔적", () => {
    expect(electronHintIn("dev server running for the electron renderer process at:")).toBe(true);
    expect(electronHintIn("Electron-Vite v3 ready")).toBe(true);
    expect(electronHintIn("VITE v6 ready")).toBe(false);
  });
});
