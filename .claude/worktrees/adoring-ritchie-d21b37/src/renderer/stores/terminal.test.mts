import { beforeEach, describe, expect, it } from "vitest";
import { LOST_EXIT_CODE, runLabelOf, runningProcessOf, useTerminalStore } from "./terminal.mts";

describe("useTerminalStore", () => {
  beforeEach(() => useTerminalStore.getState().reset());

  it("추가한 탭이 활성, 닫으면 이웃 탭이 활성 (TM-03)", () => {
    const store = useTerminalStore.getState();
    store.add({ terminalId: "a", shell: "zsh" });
    store.add({ terminalId: "b", shell: "zsh" });
    store.add({ terminalId: "c", shell: "zsh" });
    useTerminalStore.getState().activate("b");
    useTerminalStore.getState().remove("b");
    expect(useTerminalStore.getState()).toMatchObject({
      active: "c",
      tabs: [{ terminalId: "a" }, { terminalId: "c" }],
    });
  });

  it("로그인 폴백을 그 탭에만 기록한다 (목업 09-09 ②)", () => {
    const store = useTerminalStore.getState();
    store.add({ terminalId: "a", shell: "zsh" });
    store.add({ terminalId: "b", shell: "zsh" });
    const fallback = { reason: "exit", code: 1, path: "/usr/bin:/bin", timeoutMs: 5_000 } as const;
    useTerminalStore.getState().fellBack("a", fallback);
    // 없는 탭은 무시
    useTerminalStore.getState().fellBack("없음", fallback);
    expect(useTerminalStore.getState().tabs.map((tab) => tab.loginFallback)).toEqual([fallback, undefined]);
  });

  it("종료 코드를 기록한다", () => {
    useTerminalStore.getState().add({ terminalId: "a", shell: "zsh" });
    useTerminalStore.getState().exited("a", 130);
    expect(useTerminalStore.getState().tabs[0]?.exitCode).toBe(130);
  });
  it("터미널 프로세스가 죽으면 돌던 탭만 끝남(lost)으로, 이미 끝난 탭의 코드는 그대로 (MQ)", () => {
    const store = useTerminalStore.getState();
    store.add({ terminalId: "a", shell: "zsh" });
    store.add({ terminalId: "b", shell: "zsh" });
    useTerminalStore.getState().exited("b", 0);
    useTerminalStore.getState().hostLost();
    const [a, b] = useTerminalStore.getState().tabs;
    expect(a).toMatchObject({ exitCode: LOST_EXIT_CODE, lost: true });
    expect(b?.exitCode).toBe(0);
    expect(b?.lost).toBeUndefined();
    expect(a && runningProcessOf({ ...a, process: "node" })).toBeNull();
  });
  it("입력해 둘 명령은 한 번만 꺼내짐 (활성 터미널에 쓰고 비움)", () => {
    useTerminalStore.getState().queueInput("claude");
    expect(useTerminalStore.getState().takeInput()).toBe("claude");
    expect(useTerminalStore.getState().takeInput()).toBeNull();
  });
  it("다시 실행할 명령도 한 번만 꺼내짐 (TM-05)", () => {
    useTerminalStore.getState().requestRun({ label: "claude: ls", command: "ls" });
    expect(useTerminalStore.getState().takeRun()).toEqual({ label: "claude: ls", command: "ls" });
    expect(useTerminalStore.getState().takeRun()).toBeNull();
  });
  it("탭 이름은 claude: 첫 줄, 24자를 넘으면 말줄임", () => {
    expect(runLabelOf("npm test")).toBe("claude: npm test");
    expect(runLabelOf("npm run build -- --filter web-app\necho done")).toBe("claude: npm run build -- --filt…");
  });
  it("셸이 아닌 전경 프로세스만 실행 중 (로그인 셸 -zsh·종료된 탭은 아님, 목업 09-03)", () => {
    useTerminalStore.getState().add({ terminalId: "a", shell: "zsh" });
    const tab = () => useTerminalStore.getState().tabs[0] ?? { terminalId: "", shell: "", exitCode: null };
    expect(runningProcessOf(tab())).toBeNull();
    useTerminalStore.getState().foreground("a", "-zsh");
    expect(runningProcessOf(tab())).toBeNull();
    useTerminalStore.getState().foreground("a", "node");
    expect(runningProcessOf(tab())).toBe("node");
    useTerminalStore.getState().exited("a", 0);
    expect(runningProcessOf(tab())).toBeNull();
  });
  it("이름 바꾸기: 앞뒤 공백은 빼고, 비우면 자동 이름으로 (목업 09-03)", () => {
    useTerminalStore.getState().add({ terminalId: "a", shell: "zsh" });
    useTerminalStore.getState().rename("a", "  dev 서버 ");
    expect(useTerminalStore.getState().tabs[0]?.customName).toBe("dev 서버");
    useTerminalStore.getState().rename("a", " ");
    expect(useTerminalStore.getState().tabs[0]?.customName).toBeNull();
  });
  it("출력 지우기 요청은 터미널별 번호를 올림", () => {
    useTerminalStore.getState().requestClear("a");
    useTerminalStore.getState().requestClear("a");
    expect(useTerminalStore.getState().clearTokens).toEqual({ a: 2 });
  });
});
