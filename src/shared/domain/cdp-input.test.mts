import { describe, expect, it } from "vitest";
import { CdpInputSchema } from "./cdp-input.mts";

const MOUSE = {
  kind: "mouse",
  type: "mouseMoved",
  x: 10,
  y: 20,
  button: "none",
  buttons: 0,
  clickCount: 0,
  modifiers: 0,
};
const KEY = {
  kind: "key",
  type: "keyDown",
  key: "a",
  code: "KeyA",
  keyCode: 65,
  text: "a",
  modifiers: 0,
  commands: [],
};
const ok = (value: unknown) => CdpInputSchema.safeParse(value).success;

describe("CDP 입력 스키마", () => {
  it("정상 입력 통과", () => {
    expect(ok(MOUSE)).toBe(true);
    expect(ok({ kind: "wheel", x: 0, y: 0, deltaX: -120, deltaY: 120, modifiers: 8 })).toBe(true);
    expect(ok(KEY)).toBe(true);
    expect(ok({ kind: "text", text: "한글" })).toBe(true);
    expect(ok({ kind: "ime", text: "하", selectionStart: 1, selectionEnd: 1 })).toBe(true);
  });

  it("좌표 범위·숫자 제한", () => {
    expect(ok({ ...MOUSE, x: -1 })).toBe(false);
    expect(ok({ ...MOUSE, y: 100_001 })).toBe(false);
    expect(ok({ ...MOUSE, x: Number.NaN })).toBe(false);
    expect(ok({ ...MOUSE, button: "back" })).toBe(false);
    expect(ok({ ...MOUSE, type: "mouseWheel" })).toBe(false);
  });

  it("키 문자열 길이 제한", () => {
    expect(ok({ ...KEY, key: "k".repeat(32) })).toBe(true);
    expect(ok({ ...KEY, key: "k".repeat(33) })).toBe(false);
    expect(ok({ ...KEY, code: "c".repeat(33) })).toBe(false);
    expect(ok({ ...KEY, text: "t".repeat(9) })).toBe(false);
    expect(ok({ ...KEY, commands: ["a", "b", "c", "d", "e"] })).toBe(false);
    expect(ok({ ...KEY, commands: ["x".repeat(33)] })).toBe(false);
  });

  it("글자 길이 제한", () => {
    expect(ok({ kind: "text", text: "가".repeat(2000) })).toBe(true);
    expect(ok({ kind: "text", text: "가".repeat(2001) })).toBe(false);
    expect(ok({ kind: "ime", text: "가".repeat(201), selectionStart: 0, selectionEnd: 0 })).toBe(false);
  });

  it("모르는 종류는 거부", () => expect(ok({ kind: "eval", expression: "1" })).toBe(false));
});
