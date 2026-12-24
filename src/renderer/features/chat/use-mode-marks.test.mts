import { describe, expect, it } from "vitest";
import type { TurnId } from "#shared/domain/brand.mts";
import { applyChatAction, initialChat } from "../../stores/chat.mts";
import { modeMarkOf } from "./use-mode-marks.mts";

describe("전체 허용 모드 기록 (목업 06-10b)", () => {
  it("전체 허용으로 들어가면 켬, 나오면 끔, 그 밖의 전환·같은 모드는 없음", () => {
    expect(modeMarkOf("default", "bypassPermissions")).toBe(true);
    expect(modeMarkOf("bypassPermissions", "acceptEdits")).toBe(false);
    expect(modeMarkOf("default", "plan")).toBeNull();
    expect(modeMarkOf("bypassPermissions", "bypassPermissions")).toBeNull();
  });

  it("첫 턴 전에 켜면 첫 턴 앞에, 턴이 있으면 마지막 턴 뒤에. 빈 대화의 끔은 남기지 않음", () => {
    const empty = [
      { type: "local.modeMark", on: false, at: 1 },
      { type: "local.modeMark", on: true, at: 2 },
    ] as const;
    const pending = empty.reduce(applyChatAction, initialChat);
    expect(pending.pendingModeMarks).toEqual([{ on: true, at: 2 }]);
    const started = applyChatAction(pending, { type: "turn.start", turnId: "t1" as TurnId, origin: "user" });
    expect(started.turns[0]?.modeMarksBefore).toEqual([{ on: true, at: 2 }]);
    expect(started.pendingModeMarks).toEqual([]);
    const off = applyChatAction(started, { type: "local.modeMark", on: false, at: 3 });
    expect(off.turns[0]?.modeMarks).toEqual([{ on: false, at: 3 }]);
  });
});
