import { describe, expect, it } from "vitest";
import { migrateVersioned } from "./migrate.mts";

// v1 → v2: theme 이름 변경, v2 → v3: 목록 기본값 추가
const MIGRATIONS = {
  1: (raw: Record<string, unknown>) => ({ ...raw, appearance: raw["theme"] }),
  2: (raw: Record<string, unknown>) => ({ ...raw, tags: [] }),
};

describe("migrateVersioned", () => {
  it("저장된 버전부터 현재 버전까지 차례로 적용하고 버전을 올림", () => {
    expect(migrateVersioned({ version: 1, theme: "dark" }, 3, MIGRATIONS)).toEqual({
      version: 3,
      theme: "dark",
      appearance: "dark",
      tags: [],
    });
  });

  it("이미 현재 버전이면 그대로", () => {
    const raw = { version: 3, a: 1 };
    expect(migrateVersioned(raw, 3, MIGRATIONS)).toBe(raw);
  });

  it("버전이 없으면 unversioned 값으로 봄", () => {
    expect(migrateVersioned({ theme: "light" }, 2, MIGRATIONS, 1)).toEqual({
      version: 2,
      theme: "light",
      appearance: "light",
    });
  });

  it("중간 단계가 없거나 더 새 버전이면 손대지 않음 (스키마 검증에서 걸러 백업)", () => {
    const newer = { version: 9 };
    expect(migrateVersioned(newer, 3, MIGRATIONS)).toBe(newer);
    const gap = { version: 0 };
    expect(migrateVersioned(gap, 3, MIGRATIONS)).toBe(gap);
  });

  it("객체가 아니면 그대로", () => {
    expect(migrateVersioned("x", 3, MIGRATIONS)).toBe("x");
  });
});
