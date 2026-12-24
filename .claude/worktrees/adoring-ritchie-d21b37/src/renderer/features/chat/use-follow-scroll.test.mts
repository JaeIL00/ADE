import { describe, expect, it } from "vitest";
import { BOTTOM_EPSILON, nextFollow } from "./use-follow-scroll.mts";

describe("nextFollow", () => {
  it("사용자가 위로 올리면 바닥 근처여도 멈춤", () => {
    expect(nextFollow(true, { type: "userUp", room: 600 })).toBe(false);
  });

  it("프로그램 스크롤(측정 보정)은 바닥이 아니어도 따라가기를 유지", () => {
    expect(nextFollow(true, { type: "scroll", distance: 300, byUser: false })).toBe(true);
  });

  it("스크롤바·터치로 바닥을 벗어나면 멈춤", () => {
    expect(nextFollow(true, { type: "scroll", distance: 40, byUser: true })).toBe(false);
  });

  it("멈춘 상태에서 바닥에 닿으면 재개", () => {
    expect(nextFollow(false, { type: "scroll", distance: BOTTOM_EPSILON, byUser: true })).toBe(true);
    expect(nextFollow(false, { type: "scroll", distance: 0, byUser: false })).toBe(true);
  });

  it("멈춘 상태에서 바닥이 아니면 그대로", () => {
    expect(nextFollow(false, { type: "scroll", distance: 20, byUser: false })).toBe(false);
  });

  it("최신으로 버튼은 항상 재개", () => {
    expect(nextFollow(false, { type: "jump" })).toBe(true);
  });

  it("스크롤할 내용이 없으면 위로 올려도 따라가기 유지 (최신으로 오표시 방지)", () => {
    expect(nextFollow(true, { type: "userUp", room: 0 })).toBe(true);
    expect(nextFollow(true, { type: "userUp", room: BOTTOM_EPSILON })).toBe(true);
    expect(nextFollow(true, { type: "userUp", room: BOTTOM_EPSILON + 1 })).toBe(false);
  });
});
