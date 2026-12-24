import { describe, expect, it, vi } from "vitest";
import { badgeText, createNotifier, notifySourceKey, parseNotifySource } from "./notify.mts";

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

// 알림 출처: 창 + 작업 공간
const MAIN_1 = notifySourceKey(1, "main");
const W1_1 = notifySourceKey(1, "w1");
const MAIN_2 = notifySourceKey(2, "main");

describe("createNotifier", () => {
  it("창이 비활성일 때만 알림, 클릭하면 종류·출처 전달", () => {
    const inactive = setup(false);
    expect(inactive.notifier.notify("approval", "승인 필요", "Edit", notifySourceKey(7, "w1"))).toBe(true);
    expect(inactive.deps.show).toHaveBeenCalledWith("승인 필요", "Edit", expect.any(Function));
    expect(inactive.deps.onClick).toHaveBeenCalledWith("approval", "7:w1");
    const active = setup(true);
    expect(active.notifier.notify("usage", "사용량", "80%", notifySourceKey(7, "main"))).toBe(false);
    expect(active.deps.show).not.toHaveBeenCalled();
  });

  it("배지: 대기 수, 0이면 지움, 99 상한", () => {
    const { deps, notifier } = setup(true);
    notifier.setPending(2, MAIN_1);
    notifier.setPending(0, MAIN_1);
    expect(deps.setBadge.mock.calls).toEqual([["2"], [""]]);
    expect(badgeText(150)).toBe("99");
  });

  it("배지: 여러 창·작업 공간의 대기 수 합산, 닫힌 작업 공간은 제외", () => {
    const { deps, notifier } = setup(true);
    notifier.setPending(2, MAIN_1);
    notifier.setPending(3, MAIN_2);
    notifier.setPending(4, W1_1);
    notifier.forget(MAIN_1);
    expect(deps.setBadge.mock.calls).toEqual([["2"], ["5"], ["9"], ["7"]]);
  });

  it("배지: 창이 닫히면 그 창의 모든 작업 공간 대기 수 제외 (다른 창은 그대로)", () => {
    const { deps, notifier } = setup(true);
    notifier.setPending(2, MAIN_1);
    notifier.setPending(4, W1_1);
    notifier.setPending(3, MAIN_2);
    notifier.forgetWindow(1);
    expect(deps.setBadge.mock.calls.at(-1)).toEqual(["3"]);
  });

  it("승인 알림은 같은 작업 공간의 이전 것을 닫고 새로, 대기가 없어지거나 닫히면 닫음 (목업 06-07)", () => {
    const { deps, notifier } = setup(false);
    notifier.notify("approval", "승인 필요", "Write", MAIN_1);
    notifier.notify("approval", "승인 필요", "Edit", MAIN_2);
    notifier.notify("approval", "승인 대기 2건", "Bash", MAIN_1);
    expect(deps.closed).toEqual(["승인 필요"]);
    // 다른 종류는 승인 알림을 닫지 않음
    notifier.notify("done", "완료", "끝", MAIN_1);
    expect(deps.closed).toEqual(["승인 필요"]);
    notifier.setPending(0, MAIN_1);
    expect(deps.closed).toEqual(["승인 필요", "승인 대기 2건"]);
    notifier.forget(MAIN_2);
    expect(deps.closed).toEqual(["승인 필요", "승인 대기 2건", "승인 필요"]);
  });

  it("창이 닫히면 그 창 작업 공간들의 승인 알림을 닫음", () => {
    const { deps, notifier } = setup(false);
    notifier.notify("approval", "main 승인", "Edit", MAIN_1);
    notifier.notify("approval", "w1 승인", "Bash", W1_1);
    notifier.notify("approval", "다른 창 승인", "Write", MAIN_2);
    notifier.forgetWindow(1);
    expect([...deps.closed].sort()).toEqual(["main 승인", "w1 승인"]);
  });
});

describe("notifySourceKey", () => {
  it("창 id와 작업 공간 id를 왕복 (작업 공간 id에 ':'가 있어도)", () => {
    expect(parseNotifySource(notifySourceKey(3, "w1"))).toEqual({ windowId: 3, workspaceId: "w1" });
    expect(parseNotifySource(notifySourceKey(12, "a:b"))).toEqual({ windowId: 12, workspaceId: "a:b" });
  });
});
