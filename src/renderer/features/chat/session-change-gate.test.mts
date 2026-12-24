import { describe, expect, it } from "vitest";
import { createSerialRunner, createSwitchGate, switchPromptOf } from "./session-change.mts";

describe("세션 전환 관문", () => {
  it("전환 중에 보내면 전환(이전 세션 정리·상태 초기화)이 끝난 뒤에 보냄", async () => {
    const gate = createSwitchGate();
    const stop = Promise.withResolvers<undefined>();
    const log: string[] = [];
    const switching = gate.run(async () => {
      await stop.promise;
      log.push("reset");
    });
    const sending = gate.settled().then(() => log.push("send"));
    await Promise.resolve();
    expect(log).toEqual([]);
    stop.resolve(undefined);
    await Promise.all([switching, sending]);
    expect(log).toEqual(["reset", "send"]);
  });

  it("전환이 없으면 바로, 전환이 실패해도 보내기는 막히지 않음", async () => {
    const gate = createSwitchGate();
    await expect(gate.settled()).resolves.toBeUndefined();
    const failed = gate.run(() => Promise.reject(new Error("정리 실패")));
    await expect(failed).rejects.toThrow("정리 실패");
    await expect(gate.settled()).resolves.toBeUndefined();
  });
});

describe("보내기 직렬화", () => {
  it("앞 보내기(대화 시작)가 끝나기 전 보낸 메시지는 그 뒤에 보낸 순서대로 실행", async () => {
    const serial = createSerialRunner();
    const start = Promise.withResolvers<undefined>();
    const log: string[] = [];
    const first = serial(async () => {
      await start.promise;
      log.push("첫 메시지");
    });
    const second = serial(async () => {
      log.push("둘째 메시지");
    });
    await Promise.resolve();
    expect(log).toEqual([]);
    start.resolve(undefined);
    await Promise.all([first, second]);
    expect(log).toEqual(["첫 메시지", "둘째 메시지"]);
  });

  it("앞 보내기가 실패해도 다음 보내기는 막히지 않음", async () => {
    const serial = createSerialRunner();
    const failed = serial(() => Promise.reject(new Error("시작 실패")));
    await expect(failed).rejects.toThrow("시작 실패");
    await expect(serial(async () => "다음")).resolves.toBe("다음");
  });
});

describe("대화 전환 확인 문구", () => {
  it("멈출 것이 없으면 확인하지 않음", () => {
    expect(switchPromptOf({ running: false, pendingApprovals: 0, queued: 0 }, "new")).toBeNull();
  });

  it("잃는 것을 모두 밝히고, 지금 대화는 목록에서 이어갈 수 있다고 알림", () => {
    expect(switchPromptOf({ running: true, pendingApprovals: 1, queued: 2 }, "new")).toEqual({
      title: "지금 대화를 멈추고 새 대화를 시작할까요?",
      description:
        "진행 중인 응답이 중단되고, 승인을 기다리는 요청 1개가 취소되고, 보내기를 기다리는 메시지 2개가 사라집니다. 지금 대화는 대화 목록에서 이어갈 수 있습니다.",
      confirm: "멈추고 새 대화",
    });
    expect(switchPromptOf({ running: true, pendingApprovals: 0, queued: 0 }, "resume")?.description).toBe(
      "진행 중인 응답이 중단됩니다. 지금 대화는 대화 목록에서 이어갈 수 있습니다.",
    );
  });
});
