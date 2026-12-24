import { describe, expect, it } from "vitest";
import type { ToolUseId, TurnId } from "#shared/domain/brand.mts";
import type { ChatTurn } from "../../stores/chat.mts";
import { CAUSE_WINDOW_MS, type TsAutoRestart, autoRestartCauseOf, autoRestartText } from "./ts-auto-restart.mts";

type ToolSpec = { readonly id: string; readonly done: boolean; readonly parent?: string };

const turn = (tools: readonly ToolSpec[], ended = false): ChatTurn =>
  ({
    id: "t" as TurnId,
    items: tools.map((tool) => ({ kind: "tool", id: tool.id as ToolUseId })),
    tools: Object.fromEntries(
      tools.map((tool) => [
        tool.id,
        {
          toolUseId: tool.id as ToolUseId,
          tool: { kind: "bash", command: "npm install zod", description: null, background: false },
          parentToolUseId: tool.parent ?? null,
          risk: "R2",
          result: tool.done ? { isError: false, text: "" } : null,
        },
      ]),
    ),
    end: ended ? { ending: "success" } : null,
  }) as unknown as ChatTurn;

describe("autoRestartCauseOf (목업 15-08)", () => {
  it("마지막 턴의 가장 최근 최상위 도구가 실행 중이면 그 도구", () => {
    expect(
      autoRestartCauseOf(
        [
          turn([
            { id: "a", done: true },
            { id: "b", done: false },
          ]),
        ],
        {},
        10_000,
      ),
    ).toBe("b");
    // 서브에이전트 안의 도구는 건너뜀 (카드가 최상위에 없음)
    expect(
      autoRestartCauseOf(
        [
          turn([
            { id: "a", done: false },
            { id: "sub", done: false, parent: "a" },
          ]),
        ],
        {},
        10_000,
      ),
    ).toBe("a");
  });

  it("끝난 도구는 결과가 방금 왔을 때만, 끝난 턴의 결과 없는 도구(거부·중단)는 아님", () => {
    const turns = [turn([{ id: "a", done: true }], true)];
    expect(autoRestartCauseOf(turns, { a: 10_000 }, 10_000 + CAUSE_WINDOW_MS)).toBe("a");
    expect(autoRestartCauseOf(turns, { a: 10_000 }, 10_001 + CAUSE_WINDOW_MS)).toBeNull();
    expect(autoRestartCauseOf(turns, {}, 10_000)).toBeNull();
    expect(autoRestartCauseOf([turn([{ id: "a", done: false }], true)], {}, 10_000)).toBeNull();
    // 대화가 없으면 (사용자가 직접 package.json을 고침) 대화에 남기지 않음
    expect(autoRestartCauseOf([], {}, 10_000)).toBeNull();
  });
});

describe("autoRestartText (목업 15-08)", () => {
  const base: TsAutoRestart = { file: "package.json", before: 2, startedAt: 0, done: null };

  it("진행 중엔 바뀐 파일, 끝나면 걸린 시간과 전후 오류 수", () => {
    expect(autoRestartText(base)).toBe("TS 서버 자동 재시작 · package.json 변경");
    expect(autoRestartText({ ...base, file: undefined })).toBe("TS 서버 자동 재시작 · tsconfig·package.json 변경");
    expect(autoRestartText({ ...base, done: { ms: 1_400, after: 0 } })).toBe(
      "TS 서버 자동 재시작 · 1.4초 · 오류 2 → 0",
    );
  });

  it("오류가 없던 채로 끝나면 시간만, 새 진단이 제때 오지 않으면 수를 지어내지 않음", () => {
    expect(autoRestartText({ ...base, before: 0, done: { ms: 900, after: 0 } })).toBe("TS 서버 자동 재시작 · 0.9초");
    expect(autoRestartText({ ...base, done: { ms: null, after: null } })).toBe(
      "TS 서버 자동 재시작 · package.json 변경",
    );
  });
});
