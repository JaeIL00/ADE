import { describe, expect, it } from "vitest";
import { exitCauseOf, joinWrapped } from "./exit-cause.mts";

describe("exitCauseOf (목업 09-08)", () => {
  it.each([
    ["Error: listen EADDRINUSE: address already in use :::3000", "이미 사용 중인 포트: 3000"],
    ["zsh: command not found: pnpmx", "명령을 찾지 못했습니다: pnpmx"],
    ["bash: pnpmx: command not found", "명령을 찾지 못했습니다: pnpmx"],
    ["Error: Cannot find module 'zod'", "모듈을 찾지 못했습니다: zod"],
    ["Error: ENOENT: no such file or directory, open 'config.json'", "파일·폴더를 찾지 못했습니다: config.json"],
    ["zsh: permission denied: ./run.sh", "권한이 없습니다: ./run.sh"],
  ])("%s → %s", (output, cause) => {
    expect(exitCauseOf(`> dev\n${output}\n`)).toBe(cause);
  });

  it("모르는 실패·빈 출력은 없음, 오래전 줄은 보지 않음", () => {
    expect(exitCauseOf("Segmentation fault")).toBeNull();
    expect(exitCauseOf(undefined)).toBeNull();
    const old = ["Error: Cannot find module 'old'", ...Array.from({ length: 50 }, (_, index) => `line ${index}`)].join(
      "\n",
    );
    expect(exitCauseOf(old)).toBeNull();
  });
});

describe("joinWrapped", () => {
  it("꺾인 화면 줄은 앞 줄에 이어 붙이고, 새 줄은 그대로", () => {
    expect(
      joinWrapped([
        { text: "Error: listen EADDRINUSE: address alre", wrapped: false },
        { text: "ady in use :::3000", wrapped: true },
        { text: "$ ", wrapped: false },
      ]),
    ).toBe("Error: listen EADDRINUSE: address already in use :::3000\n$ ");
    expect(joinWrapped([{ text: "a", wrapped: true }])).toBe("a");
  });
});
