import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { claudeConfigDir, expect, fillScreen, launchApp, openProject, test } from "./fixtures/app.mts";

const SHOTS = join(import.meta.dirname, "..", "test-results", "qa", "ponytail");

// ponytail이 설치·켜진 Claude Code (테스트 폴더) + 원장은 테스트 폴더의 XDG_CONFIG_HOME으로
const installed = test.extend({
  app: async ({ userData }, use, testInfo) => {
    const claude = claudeConfigDir(userData);
    await mkdir(join(claude, "plugins"), { recursive: true });
    await writeFile(
      join(claude, "plugins", "installed_plugins.json"),
      JSON.stringify({ plugins: { "ponytail@ponytail": [{ version: "5.3.2", installPath: join(userData, "none") }] } }),
    );
    const app = await launchApp(userData, testInfo.outputPath("main.log"), { XDG_CONFIG_HOME: join(userData, "xdg") });
    await use(app);
    await app.close();
  },
});

installed(
  "ponytail: 기본 레벨 캡슐 → 첫 메시지 전 lite, 원장 행, /ponytail ultra 확정",
  async ({ app, window, userData }) => {
    await openProject(window);
    await fillScreen(app);
    const input = window.getByRole("textbox", { name: "메시지 입력" });
    await expect(input).toBeEnabled({ timeout: 10_000 });

    // 기본 레벨 full, 첫 메시지 전에 lite로 (턴 없음)
    const capsule = window.getByRole("button", { name: /^ponytail 레벨:/ });
    await expect(capsule).toHaveAccessibleName("ponytail 레벨: full");
    await capsule.click();
    await expect(window.getByText("첫 메시지부터 적용 · 턴을 쓰지 않습니다")).toBeVisible();
    await window.getByRole("menuitemradio", { name: /^lite/ }).click();
    await expect(capsule).toHaveAccessibleName("ponytail 레벨: lite");

    // 작업 흐름 띠: Matt 스킬이 없으면 설치 버튼
    const flow = window.locator("[data-component=SkillFlowBand]");
    await expect(flow.getByRole("button", { name: "Matt Pocock 스킬 설치" })).toBeVisible();
    await input.fill("ponytail 테스트 돌려줘");
    await input.press("Enter");

    // 원장 행: CLI와 같은 헤더, 프로젝트는 폴더 이름, 레벨 lite
    const csv = join(userData, "xdg", "ponytail", "band", "basic.csv");
    await expect.poll(async () => readFile(csv, "utf8").catch(() => ""), { timeout: 5_000 }).toContain(",lite,");
    expect((await readFile(csv, "utf8")).split("\n")[0]).toBe(
      "key,started,project,name,cost_usd,turns,agent_minutes,tokens_total,tokens_output,reuse_pct,reused,new,callers_open,tests,level,model",
    );

    // 대화 중 레벨 변경: /ponytail ultra를 보내고 훅 출력으로 확정
    await capsule.click();
    await expect(window.getByText("/ponytail <레벨>을 보냅니다 · 짧은 턴 1개")).toBeVisible();
    await window.getByRole("menuitemradio", { name: /^ultra/ }).click();
    await expect(capsule).toHaveAccessibleName("ponytail 레벨: ultra", { timeout: 15_000 });
    await window.screenshot({ path: join(SHOTS, "01-skill-flow-band.png") });
  },
);

installed(
  "ponytail: 기존 함수 재사용·이름 바꾼 함수의 남은 호출자를 원장에 기록",
  async ({ app, window, userData, projectDir }) => {
    // 정의 색인은 Git 저장소에서만 (git grep --untracked), 옛 이름 greet를 부르는 파일
    await writeFile(join(projectDir, "src", "main.ts"), 'import { greet } from "./greet";\nconsole.log(greet("a"));\n');
    execFileSync("git", ["init", "-q"], { cwd: projectDir });
    await openProject(window);
    await fillScreen(app);
    const input = window.getByRole("textbox", { name: "메시지 입력" });
    await expect(input).toBeEnabled({ timeout: 10_000 });
    await input.fill("ponytail 리팩터 해줘");
    await input.press("Enter");

    const csv = join(userData, "xdg", "ponytail", "band", "basic.csv");
    await expect.poll(async () => readFile(csv, "utf8").catch(() => ""), { timeout: 15_000 }).toContain(",33,1,2,2,");
  },
);

test("ponytail 미설치: 캡슐 없이 설치 안내만", async ({ window }) => {
  await openProject(window);
  await expect(window.getByRole("textbox", { name: "메시지 입력" })).toBeEnabled({ timeout: 10_000 });
  await expect(window.locator("[data-component=PonytailInstallNotice]")).toContainText("ponytail 설치");
  await expect(window.getByRole("button", { name: /^ponytail 레벨:/ })).toHaveCount(0);
  await window
    .locator("[data-component=PonytailInstallNotice]")
    .getByRole("button", { name: "다시 보지 않기" })
    .click();
  await expect(window.locator("[data-component=PonytailInstallNotice]")).toHaveCount(0);
});
