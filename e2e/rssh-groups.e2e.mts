import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { closeApp, expect, launchApp, openProject, test } from "./fixtures/app.mts";

// 리버스 SSH 패널에서 그룹 관리: config는 그대로 두고 앱 설정에 저장, 항목은 끌어서 그룹 이동

const SSH_CONFIG = `Host JumpServer
  HostName proxy.invalid
Host ------KT-evo-------
Host kt-1
  Port 50849
  ProxyJump JumpServer
Host kt-2
  Port 7325
  ProxyJump JumpServer
`;

// HOME을 테스트 폴더로 (~/.ssh/config를 실제 파일 대신)
const rssh = test.extend({
  app: async ({ userData }, use, testInfo) => {
    await mkdir(join(userData, ".ssh"), { recursive: true });
    await writeFile(join(userData, ".ssh", "config"), SSH_CONFIG);
    const app = await launchApp(userData, testInfo.outputPath("main.log"), { HOME: userData });
    await use(app);
    await closeApp(app, testInfo);
  },
});

rssh("새 그룹을 만들고 항목을 끌어 옮기면 앱 설정에 저장, config는 그대로", async ({ window, userData }) => {
  await openProject(window);
  await window.getByRole("button", { name: "리버스 SSH" }).click();
  const panel = window.locator("[data-component=RsshPanel]");
  const group = (name: string) => panel.locator("[data-component=RsshGroup]").filter({ hasText: name });
  await expect(group("KT-evo")).toContainText("kt-1");

  await panel.getByRole("button", { name: "새 그룹" }).click();
  const input = panel.getByRole("textbox", { name: "그룹 이름" });
  // 겹치는 이름은 ⏎에도 남아 이유를 보임
  await input.fill("KT-evo");
  await input.press("Enter");
  await expect(panel.getByRole("alert")).toHaveText("“KT-evo” 그룹이 이미 있습니다.");
  await input.fill("Lab");
  await input.press("Enter");
  await expect(group("Lab")).toContainText("항목을 여기로 끌어 놓으세요");

  await panel.locator("[data-component=RsshHostRow]", { hasText: "kt-2" }).dragTo(group("Lab"));
  await expect(group("Lab")).toContainText("kt-2");
  await expect(group("KT-evo")).not.toContainText("kt-2");

  await expect
    .poll(async () => JSON.parse(await readFile(join(userData, "config.json"), "utf8")).rssh)
    .toEqual({ groups: ["KT-evo", "Lab"], assign: { "kt-1": "KT-evo", "kt-2": "Lab" } });
  expect(await readFile(join(userData, ".ssh", "config"), "utf8")).toBe(SSH_CONFIG);
});
