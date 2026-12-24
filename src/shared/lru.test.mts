import { describe, expect, it } from "vitest";
import { createLru } from "./lru.mts";

describe("createLru", () => {
  it("상한을 넘으면 가장 오래 안 쓴 것부터 버림 (읽기도 최근 사용)", () => {
    const lru = createLru<string, number>(2);
    lru.set("a", 1);
    lru.set("b", 2);
    expect(lru.get("a")).toBe(1);
    lru.set("c", 3);
    expect(lru.get("b")).toBeUndefined();
    expect(lru.get("a")).toBe(1);
    expect(lru.get("c")).toBe(3);
    expect(lru.size()).toBe(2);
  });

  it("같은 키를 다시 넣으면 값만 바꾸고 최근으로", () => {
    const lru = createLru<string, number>(2);
    lru.set("a", 1);
    lru.set("b", 2);
    lru.set("a", 10);
    lru.set("c", 3);
    expect(lru.get("a")).toBe(10);
    expect(lru.get("b")).toBeUndefined();
  });

  it("delete·clear", () => {
    const lru = createLru<string, number>(3);
    lru.set("a", 1);
    lru.set("b", 2);
    lru.delete("a");
    expect(lru.get("a")).toBeUndefined();
    lru.clear();
    expect(lru.size()).toBe(0);
  });
});
