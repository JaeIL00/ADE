import { describe, expect, it, vi } from "vitest";
import { badgeText, createNotifier } from "./notify.mts";

const setup = (focused: boolean) => {
  const deps = {
    isFocused: () => focused,
    closed: [] as string[],
    show: vi.fn((title: string, _body: string, onClick: () => void) => {
      onClick();
      return () => deps.closed.push(title);
    }),
    setBadge: vi.fn(),
    onClick: vi.fn(),
  };
  return { deps, notifier: createNotifier(deps) };
};

describe("createNotifier", () => {
  it("창이 비활성일 때만 알림, 클릭하면 종류 전달", () => {
    const inactive = setup(false);
    expect(inactive.notifier.notify("approval", "승인 필요", "Edit", 7)).toBe(true);
    expect(inactive.deps.show).toHaveBeenCalledWith("승인 필요", "Edit", expect.any(Function));
    expect(inactive.deps.onClick).toHaveBeenCalledWith("approval", 7);
    const active = setup(true);
    expect(active.notifier.notify("usage", "사용량", "80%", 7)).toBe(false);
    expect(active.deps.show).not.toHaveBeenCalled();
  });

  it("배지: 대기 수, 0이면 지움, 99 상한", () => {
    const { deps, notifier } = setup(true);
    notifier.setPending(2, 1);
    notifier.setPending(0, 1);
    expect(deps.setBadge.mock.calls).toEqual([["2"], [""]]);
    expect(badgeText(150)).toBe("99");
  });

  it("배지: 여러 창의 대기 수 합산, 닫힌 창은 제외", () => {
    const { deps, notifier } = setup(true);
    notifier.setPending(2, 1);
    notifier.setPending(3, 2);
    notifier.forget(1);
    expect(deps.setBadge.mock.calls).toEqual([["2"], ["5"], ["3"]]);
  });

  it("승인 알림은 같은 창의 이전 것을 닫고 새로, 대기가 없어지거나 창이 닫히면 닫음 (목업 06-07)", () => {
    const { deps, notifier } = setup(false);
    notifier.notify("approval", "승인 필요", "Write", 1);
    notifier.notify("approval", "승인 필요", "Edit", 2);
    notifier.notify("approval", "승인 대기 2건", "Bash", 1);
    expect(deps.closed).toEqual(["승인 필요"]);
    // 다른 종류는 승인 알림을 닫지 않음
    notifier.notify("done", "완료", "끝", 1);
    expect(deps.closed).toEqual(["승인 필요"]);
    notifier.setPending(0, 1);
    expect(deps.closed).toEqual(["승인 필요", "승인 대기 2건"]);
    notifier.forget(2);
    expect(deps.closed).toEqual(["승인 필요", "승인 대기 2건", "승인 필요"]);
  });
});
