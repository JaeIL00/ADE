import { expect, launchApp, openProject, test } from "./fixtures/app.mts";

// 상태 바 파일 감시 항목 (E): 폴링(제한)일 때만 경고, 누르면 다시 시작

test("정상(네이티브) 감시면 상태 바에 파일 감시 항목이 없다", async ({ window }) => {
  await openProject(window);
  await expect(window.locator("[data-component=TsStatusItem], [data-status-item=ts]").first()).toBeAttached();
  // 감시 상태 조회가 끝난 뒤 확인 (조회 전이면 우연히 통과)
  await window.waitForTimeout(1_000);
  await expect(window.locator("[data-component=WatcherStatusItem]")).toHaveCount(0);
});

const polling = test.extend({
  app: async ({ userData }, use, testInfo) => {
    const app = await launchApp(userData, testInfo.outputPath("main.log"), { ADE_WATCH_POLLING: "1" });
    await use(app);
    await app.close();
  },
});

polling("열 때부터 폴링이면 경고와 원인을 보이고, 다시 시작해도 폴링이면 원인을 알린다", async ({ window }) => {
  await openProject(window);
  const item = window.locator("[data-component=WatcherStatusItem]");
  await expect(item).toHaveText("파일 감시 제한됨");
  await expect(item).toHaveAttribute("title", /펼친 폴더와 열린 파일의 변경만 감지.*원인: ADE_WATCH_POLLING/);

  await item.click();
  await window.getByRole("menuitem", { name: "파일 감시 다시 시작" }).click();
  // 오류 토스트: 무엇이 실패했는지가 제목, 원인은 설명 (제목이 늘 "오류"가 아님), 오류 아이콘은 octagon
  const error = window.locator("[data-component=Toast]").filter({ hasText: "파일 감시를 다시 시작하지 못했습니다" });
  await expect(error.locator("[data-component=ToastTitle]")).toHaveText("파일 감시를 다시 시작하지 못했습니다");
  await expect(error.locator("[data-component=ToastDescription]")).toContainText("ADE_WATCH_POLLING");
  await expect(error).not.toContainText("오류");
  await expect(item).toBeVisible();
  // 오류 토스트는 닫을 때까지 유지 (보통 알림의 4초가 지나도), 닫기로 닫힘
  await window.waitForTimeout(5_000);
  await expect(error).toBeVisible();
  // Base UI는 토스트에 올리거나 포커스해야 닫기 버튼을 드러냄
  await error.hover();
  await error.getByRole("button", { name: "닫기" }).click();
  await expect(error).toHaveCount(0);
  // 알림 영역 이름은 한국어 (기본값 영어 "Notifications")
  await expect(window.getByRole("region", { name: "알림" })).toBeAttached();

  // 키보드로도: F6으로 알림에 가서 Esc로 닫기 (닫을 때까지 남는 오류 토스트를 마우스 없이)
  await item.click();
  await window.getByRole("menuitem", { name: "파일 감시 다시 시작" }).click();
  await expect(error).toBeVisible();
  await window.keyboard.press("F6");
  await expect(window.getByRole("region", { name: "알림" })).toBeFocused();
  await window.keyboard.press("Tab");
  await window.keyboard.press("Escape");
  await expect(error).toHaveCount(0);
});
