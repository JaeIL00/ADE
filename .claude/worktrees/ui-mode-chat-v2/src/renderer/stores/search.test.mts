import { beforeEach, describe, expect, it } from "vitest";
import { useSearchStore } from "./search.mts";

const state = () => useSearchStore.getState();

describe("useSearchStore", () => {
  beforeEach(() => state().reset());

  it("접기 토글, 새 검색어면 접기 초기화", () => {
    state().toggle("d:src");
    expect(state().collapsed.has("d:src")).toBe(true);
    state().setQuery("tif");
    expect(state().collapsed.size).toBe(0);
  });
});
