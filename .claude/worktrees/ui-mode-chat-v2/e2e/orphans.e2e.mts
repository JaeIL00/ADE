import { execFileSync } from "node:child_process";
import { expect, openProject, test } from "./fixtures/app.mts";

// 프로세스의 모든 자손 PID (pgrep -P 재귀)
const descendants = (pid: number): readonly number[] => {
  const children = (() => {
    try {
      return execFileSync("pgrep", ["-P", String(pid)], { encoding: "utf8" })
        .split("\n")
        .filter(Boolean)
        .map(Number);
    } catch {
      return [];
    }
  })();
  return children.flatMap((child) => [child, ...descendants(child)]);
};

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

// 앱 종료 시 고아 프로세스 0개 (M5-07, NFR): Host 3개·터미널 셸·Agent 세션을 띄운 뒤 종료
test("앱을 끄면 Host·터미널 셸 등 자식 프로세스가 하나도 남지 않는다", async ({ app, window }) => {
  await openProject(window);
  await window.getByRole("button", { name: "하단 패널" }).click();
  const terminal = window.locator("[data-component=TerminalPanel] .xterm").first();
  await expect(terminal).toBeVisible({ timeout: 10_000 });
  await terminal.click();
  // 셸 안에서 오래 도는 자식까지 (sleep)
  await window.keyboard.type("sleep 600 &\n");
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("안녕");
  await input.press("Enter");
  await expect(window.locator("[data-component=Markdown]").last()).toHaveText("받은 메시지: 안녕", { timeout: 10_000 });

  const mainPid = app.process().pid ?? 0;
  await expect.poll(() => descendants(mainPid).length).toBeGreaterThanOrEqual(5);
  const before = descendants(mainPid);
  await app.close();
  await expect.poll(() => before.filter(alive), { timeout: 10_000 }).toEqual([]);
});
