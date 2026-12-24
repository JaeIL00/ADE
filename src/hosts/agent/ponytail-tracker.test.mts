import { describe, expect, it } from "vitest";
import type { AgentEvent } from "#shared/domain/agent.mts";
import { createPonytailTracker } from "./ponytail-tracker.mts";

// 가짜 저장소: 정의 색인 · 이름별 git grep -nw 결과
const setup = (
  grepNames: Record<string, string> = {},
  index: string | null = "src/date.mts:3:export const formatDate = (d) => d\n",
) => {
  const events: AgentEvent[] = [];
  const tracker = createPonytailTracker("/repo", {
    git: async (args) => (args[2] === "-nE" ? index : (grepNames[args.at(-1) ?? ""] ?? "")),
    read: async (path) =>
      path.endsWith("old.mts") ? "export const legacy = () => 1\n" : Promise.reject(new Error("없음")),
    emit: (event) => void events.push(event),
  });
  const last = () => events.filter((event) => event.type === "ponytail.metrics").at(-1);
  return { tracker, last };
};

describe("ponytail 추적기 (PT-17·18)", () => {
  it("편집이 기존 정의를 부르면 재사용, 새 정의는 새로, 비슷한 이름은 중복 의심", async () => {
    const { tracker, last } = setup();
    tracker.toolStart("e1", {
      kind: "edit",
      path: "/repo/src/view.mts",
      oldString: "",
      newString: "export const fmtDate = (d) => d\nexport const show = (d) => formatDate(d)\n",
      replaceAll: false,
    });
    await tracker.toolResult("e1", false);
    expect(last()).toEqual({
      type: "ponytail.metrics",
      reused: 1,
      created: 2,
      dupes: [],
      openCallers: [],
    });
    tracker.toolStart("w1", {
      kind: "write",
      path: "/repo/src/new.mts",
      content: "export const format_date = () => 0\n",
    });
    await tracker.toolResult("w1", false);
    expect(last()).toMatchObject({ created: 3, dupes: [{ name: "format_date", like: "formatDate (src/date.mts:3)" }] });
  });

  it("실패한 편집은 무시, 지운 정의의 호출이 남으면 턴 끝에 열린 호출자", async () => {
    const { tracker, last } = setup({ legacy: "src/a.mts:7:  return legacy()\n" });
    tracker.toolStart("w0", { kind: "write", path: "/repo/src/x.mts", content: "export const y = 1\n" });
    await tracker.toolResult("w0", true);
    expect(last()).toBeUndefined();
    tracker.toolStart("w1", { kind: "write", path: "/repo/src/old.mts", content: "export const modern = () => 1\n" });
    await tracker.toolResult("w1", false);
    await tracker.turnEnd();
    expect(last()).toMatchObject({ openCallers: ["src/a.mts:7"] });
  });

  it("Git 저장소가 아니면(색인 실패) 세지 않음", async () => {
    const { tracker, last } = setup({}, null);
    tracker.toolStart("e1", {
      kind: "edit",
      path: "/repo/a.mts",
      oldString: "",
      newString: "export const a = 1",
      replaceAll: false,
    });
    await tracker.toolResult("e1", false);
    await tracker.turnEnd();
    expect(last()).toBeUndefined();
  });
});
