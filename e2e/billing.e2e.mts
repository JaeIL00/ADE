import { expect, launchApp, openProject, test } from "./fixtures/app.mts";

// 비용 표시를 로그인 방식에 맞춤: 구독은 청구되지 않는 환산값이라 상태 바에 $를 내세우지 않고, API 키면 상태 바·턴 메타에 실제 비용
// (예전엔 구독에서도 상태 바에 "$0.42"가 늘 보이고, 팝오버 작은 글씨로만 "참고용 추정치"라 알렸음)

// 안녕을 보내고 턴이 끝날 때까지
const sendHello = async (window: Parameters<Parameters<typeof test>[2]>[0]["window"]): Promise<void> => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("안녕");
  await input.press("Enter");
  await expect(window.locator("[data-component=AssistantTurn] [data-component=Markdown]").last()).toHaveText(
    "받은 메시지: 안녕",
    { timeout: 10_000 },
  );
};

test("구독 로그인: 상태 바에 $ 없음, 팝오버는 'API 환산 비용'과 청구되지 않는다는 안내", async ({ window }) => {
  await sendHello(window);
  const item = window.locator("[data-component=ContextCostItem]");
  await expect(item).toContainText("컨텍스트");
  await expect(item).not.toContainText("$");
  await expect(window.locator("[data-component=TurnMeta]").last()).not.toContainText("$");
  await item.click();
  const popover = window.locator("[data-component=ContextCostPopover]");
  await expect(popover).toContainText("API 환산 비용");
  await expect(popover).toContainText("토큰 단위로 청구되지 않습니다");
});

const apiKey = test.extend({
  app: async ({ userData }, use, testInfo) => {
    const app = await launchApp(userData, testInfo.outputPath("main.log"), { ADE_FAKE_CLI_API_KEY: "1" });
    await use(app);
    await app.close();
  },
});

apiKey("API 키 로그인: 상태 바와 턴 메타에 실제 비용, 팝오버는 '비용'", async ({ window }) => {
  await sendHello(window);
  const item = window.locator("[data-component=ContextCostItem]");
  await expect(item).toContainText("$");
  await expect(window.locator("[data-component=TurnMeta]").last()).toContainText("$");
  await item.click();
  const popover = window.locator("[data-component=ContextCostPopover]");
  await expect(popover).not.toContainText("API 환산");
  await expect(popover).not.toContainText("추정");
});
