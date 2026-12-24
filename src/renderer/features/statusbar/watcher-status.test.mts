import { describe, expect, it } from "vitest";
import { watcherStatusView } from "./watcher-status.mts";

describe("watcherStatusView (상태 바 파일 감시 항목)", () => {
  it("네이티브(정상)이거나 아직 모르면 표시하지 않음", () => {
    expect(watcherStatusView({ mode: "native" })).toBeNull();
    expect(watcherStatusView(undefined)).toBeNull();
  });

  it("폴링이면 경고와 함께 무엇을 놓치는지·원인을 설명", () => {
    expect(watcherStatusView({ mode: "polling", reason: "EMFILE: too many open files" })).toEqual({
      text: "파일 감시 제한됨",
      title:
        "네이티브 파일 감시를 쓰지 못해 폴링 중입니다. 펼친 폴더와 열린 파일의 변경만 감지하므로 다른 파일 변경은 Git 변경사항·탐색기에 늦게 보이거나 보이지 않을 수 있습니다. 원인: EMFILE: too many open files",
    });
  });

  it("원인이 없으면 원인 문장 생략", () => {
    expect(watcherStatusView({ mode: "polling" })?.title).not.toContain("원인");
  });
});
