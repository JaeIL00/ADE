import { describe, expect, it } from "vitest";
import { terminalTabCommandOf, terminalTabMenuItems } from "./tab-menu.mts";

describe("terminalTabMenuItems (목업 09-03)", () => {
  it("이름·복제 / 지우기 / 프로세스 종료·터미널 종료, 프로세스 종료는 실행 중일 때만", () => {
    const labels = terminalTabMenuItems(false).map((item) => (item.type === "item" ? item.label : "-"));
    expect(labels).toEqual(["이름 변경…", "탭 복제", "-", "출력 지우기", "-", "프로세스 종료", "터미널 종료"]);
    const interrupt = (running: boolean) =>
      terminalTabMenuItems(running).find((item) => item.type === "item" && item.id === "interrupt");
    expect(interrupt(false)).toMatchObject({ enabled: false, accelerator: "Ctrl+C" });
    expect(interrupt(true)).toMatchObject({ enabled: true });
  });

  it("고른 id만 동작으로, 취소·모르는 id는 null", () => {
    expect(terminalTabCommandOf("clear")).toBe("clear");
    expect(terminalTabCommandOf(null)).toBeNull();
    expect(terminalTabCommandOf("newFile")).toBeNull();
  });
});
