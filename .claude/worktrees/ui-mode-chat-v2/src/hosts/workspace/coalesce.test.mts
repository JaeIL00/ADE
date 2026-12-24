import { describe, expect, it } from "vitest";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { FsChange, FsChangeType } from "#shared/domain/fs-events.mts";
import { coalesce } from "./coalesce.mts";

const ev = (type: FsChangeType, path: string): FsChange => ({ type, path: path as ProjectPath });

describe("coalesce", () => {
  it.each<[string, FsChange[], FsChange[]]>([
    ["create 후 update는 create", [ev("create", "a"), ev("update", "a"), ev("update", "a")], [ev("create", "a")]],
    ["create 후 delete는 제거", [ev("create", "a"), ev("delete", "a")], []],
    ["delete 후 create는 update", [ev("delete", "a"), ev("create", "a")], [ev("update", "a")]],
    ["다른 경로는 처음 나온 순서 유지", [ev("update", "a"), ev("update", "b")], [ev("update", "a"), ev("update", "b")]],
    ["update 후 delete는 delete", [ev("update", "a"), ev("delete", "a")], [ev("delete", "a")]],
    ["create·delete·create는 create", [ev("create", "a"), ev("delete", "a"), ev("create", "a")], [ev("create", "a")]],
  ])("%s", (_name, input, expected) => expect(coalesce(input)).toEqual(expected));
});
