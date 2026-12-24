import { describe, expect, it } from "vitest";
import { destructiveParts } from "./destructive.mts";

// 범위가 가리키는 원문
const marked = (command: string): readonly string[] =>
  destructiveParts(command).ranges.map((range) => command.slice(range.start, range.end));

describe("destructiveParts (목업 06-03)", () => {
  it("체인 안의 파괴 조각만 원문 위치로, 결과 문구는 조각 순서대로", () => {
    const command = "npm run build && rm -rf dist && git push --force";
    expect(marked(command)).toEqual(["rm -rf dist", "git push --force"]);
    expect(destructiveParts(command).consequences).toEqual([
      "휴지통을 거치지 않고 영구 삭제합니다: dist",
      "원격 브랜치 기록을 덮어씁니다. 원격의 다른 커밋이 사라질 수 있습니다",
    ]);
  });

  it("괄호·sudo·같은 결과는 한 번만, 안전한 명령은 없음", () => {
    expect(marked("(cd sub && sudo rm -r out)")).toEqual(["sudo rm -r out"]);
    expect(destructiveParts("sudo rm -r out a.log").consequences).toEqual([
      "휴지통을 거치지 않고 영구 삭제합니다: out, a.log",
    ]);
    expect(destructiveParts("git reset --hard; git checkout -- .").consequences).toEqual([
      "커밋하지 않은 변경을 모두 버립니다",
    ]);
    expect(destructiveParts("npm test | tee log")).toEqual({ ranges: [], consequences: [] });
  });

  it("같은 글자가 앞에 있어도 실제 조각 위치를 가리킴", () => {
    const command = "echo rm -rf x; rm -rf x";
    expect(destructiveParts(command).ranges).toEqual([{ start: 15, end: 23 }]);
  });
});
