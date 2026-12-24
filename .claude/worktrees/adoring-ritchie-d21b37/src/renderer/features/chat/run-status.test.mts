import { describe, expect, it } from "vitest";
import { runStateOf } from "./RunStatus.tsx";

describe("runStateOf", () => {
  it("사용자 답 대기 > API 재시도 대기 > 작업 중", () => {
    expect([runStateOf(true, true), runStateOf(false, true), runStateOf(false, false)]).toEqual([
      "waiting",
      "retrying",
      "working",
    ]);
  });
});
