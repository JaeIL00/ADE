import { describe, expect, it } from "vitest";
import type { RsshGroup, RsshHost } from "#shared/domain/rssh.mts";
import {
  addGroup,
  deleteGroup,
  filterGroups,
  groupColors,
  groupNameError,
  isOnline,
  moveHost,
  renameGroup,
} from "./rssh-model.mts";

const host = (alias: string, port: number): RsshHost => ({
  alias,
  name: alias,
  memo: null,
  user: "pi",
  port,
  jump: "JumpServer",
});

const groups: readonly RsshGroup[] = [
  { name: null, hosts: [host("fesag", 57273)] },
  { name: "KT-evo", hosts: [host("KT-011-5181-som", 50849), host("KT-013-5188-som", 7325)] },
  { name: "LG-evo", hosts: [host("LG-evo-3015-som", 7693)] },
];

describe("isOnline", () => {
  // 포트가 열려 있을 때만 온라인, 닫힘·확인 전·중계 서버 실패는 모두 오프라인
  it.each([
    [{ kind: "ok" as const, ports: new Set([50849]) }, true],
    [{ kind: "ok" as const, ports: new Set([13965]) }, false],
    [{ kind: "pending" as const }, false],
    [{ kind: "error" as const, message: "timeout" }, false],
  ])("%#", (status, online) => expect(isOnline(host("a", 50849), status)).toBe(online));
});

describe("filterGroups", () => {
  it("이름·포트 부분 일치, 빈 그룹은 뺌", () =>
    expect(filterGroups(groups, "50").map((group) => group.hosts.map((item) => item.alias))).toEqual([
      ["KT-011-5181-som"],
    ]));
  it("대소문자 무시", () => expect(filterGroups(groups, "lg-")).toHaveLength(1));
  it("빈 검색어는 그대로", () => expect(filterGroups(groups, "  ")).toBe(groups));
});

describe("groupColors", () => {
  it("그룹 없음은 회색, 이름 있는 그룹은 순서대로", () =>
    expect([...groupColors(groups).values()]).toEqual(["var(--text-tertiary)", "var(--ws-1)", "var(--ws-2)"]));
});

// 그룹마다 [이름, 항목 이름들]
const shape = (result: readonly RsshGroup[]) =>
  result.map((group) => [group.name, group.hosts.map((item) => item.alias)]);

describe("그룹 관리", () => {
  it("이동: 대상 끝으로, 빈 그룹 없음은 뺌", () =>
    expect(shape(moveHost(groups, "fesag", "LG-evo"))).toEqual([
      ["KT-evo", ["KT-011-5181-som", "KT-013-5188-som"]],
      ["LG-evo", ["LG-evo-3015-som", "fesag"]],
    ]));
  it("이동: 그룹 없음이 없으면 맨 앞에 만듦", () =>
    expect(shape(moveHost(moveHost(groups, "fesag", "KT-evo"), "LG-evo-3015-som", null))[0]).toEqual([
      null,
      ["LG-evo-3015-som"],
    ]));
  it("없는 항목 이동은 그대로", () => expect(moveHost(groups, "nope", "KT-evo")).toBe(groups));
  it("삭제: 항목은 그룹 없음으로", () =>
    expect(shape(deleteGroup(groups, "KT-evo"))).toEqual([
      [null, ["fesag", "KT-011-5181-som", "KT-013-5188-som"]],
      ["LG-evo", ["LG-evo-3015-som"]],
    ]));
  it("추가·이름 바꾸기", () =>
    expect(shape(renameGroup(addGroup(groups, "새"), "KT-evo", "KT")).map(([name]) => name)).toEqual([
      null,
      "KT",
      "LG-evo",
      "새",
    ]));
  it.each([
    ["  ", undefined, "그룹 이름을 입력하세요."],
    ["KT-evo", undefined, "“KT-evo” 그룹이 이미 있습니다."],
    ["KT-evo", "KT-evo", null],
    ["New", undefined, null],
  ])("이름 검사 %s", (name, current, error) => expect(groupNameError(groups, name, current)).toBe(error));
});
