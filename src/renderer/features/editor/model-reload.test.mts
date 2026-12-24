import { describe, expect, it } from "vitest";
import type * as MonacoApi from "monaco-editor/editor/editor.api";
import { appliedReload, carryAppliedReload, reloadTextFor } from "./model-reload.mts";

describe("reloadTextFor (ED-03)", () => {
  it("뒤에 있는 동안 다시 불러오기가 지나간 모델은 디스크 내용으로", () => {
    expect(reloadTextFor("old", 0, { reloadToken: 1, savedText: "new" })).toBe("new");
  });

  it("앞에서 다시 불러오기를 받으면 디스크 내용으로", () => {
    expect(reloadTextFor("old", 2, { reloadToken: 3, savedText: "new" })).toBe("new");
  });

  it("닫았다 다시 연 탭(차례 0)에 남은 옛 모델도 디스크 내용으로", () => {
    expect(reloadTextFor("old", 3, { reloadToken: 0, savedText: "new" })).toBe("new");
  });

  it("차례가 같으면 본문이 달라도 그대로 (저장하는 동안 친 글)", () => {
    expect(reloadTextFor("saved + typed", 1, { reloadToken: 1, savedText: "saved" })).toBeNull();
  });

  it("이미 같은 본문이면 바꾸지 않음 (새로 만든 모델·실행 취소 기록 유지)", () => {
    expect(reloadTextFor("same", undefined, { reloadToken: 0, savedText: "same" })).toBeNull();
    expect(reloadTextFor("same", 0, { reloadToken: 2, savedText: "same" })).toBeNull();
  });
});

describe("carryAppliedReload", () => {
  // 시험용 모델 (WeakMap 키로만 씀)
  const fakeModel = (): MonacoApi.editor.ITextModel => ({}) as MonacoApi.editor.ITextModel;

  it("옮긴 경로의 새 모델이 옛 차례를 이어 받아 저장 안 한 변경을 덮지 않음", () => {
    const [from, to] = [fakeModel(), fakeModel()];
    appliedReload.set(from, 2);
    carryAppliedReload(from, to);
    expect(appliedReload.get(to)).toBe(2);
    expect(reloadTextFor("disk + typed", appliedReload.get(to), { reloadToken: 2, savedText: "disk" })).toBeNull();
  });

  it("옛 모델에 차례가 없으면 그대로 둠", () => {
    const [from, to] = [fakeModel(), fakeModel()];
    carryAppliedReload(from, to);
    expect(appliedReload.has(to)).toBe(false);
  });
});
