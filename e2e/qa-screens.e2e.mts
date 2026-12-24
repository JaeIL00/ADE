import { join } from "node:path";
import { expect, openProject, test } from "./fixtures/app.mts";

// 화면 조합: 테마·대비·재질·창 포커스 (DS 16장 "4가지 환경" + 비활성 창)
const VARIANTS: readonly { readonly name: string; readonly attrs: Readonly<Record<string, string | null>> }[] = [
  // 테스트 창은 포커스를 잃은 상태일 수 있어 비활성 외에는 data-window-focus를 지움 (액센트가 회색으로 찍히지 않게)
  {
    name: "light",
    attrs: { "data-theme": "light", "data-contrast": null, "data-material": "standard", "data-window-focus": null },
  },
  {
    name: "dark",
    attrs: { "data-theme": "dark", "data-contrast": null, "data-material": "standard", "data-window-focus": null },
  },
  {
    name: "contrast",
    attrs: { "data-theme": "light", "data-contrast": "more", "data-material": "standard", "data-window-focus": null },
  },
  {
    name: "tinted-dark",
    attrs: { "data-theme": "dark", "data-contrast": null, "data-material": "tinted", "data-window-focus": null },
  },
  { name: "blur", attrs: { "data-theme": "light", "data-window-focus": "blur" } },
];

// 릴리스 점검용 화면 캡처 (M5-07, DS 16장): test-results/qa/*.png — 사람이 보고 판정
test("QA 화면 캡처: 대화·도구 카드·승인·상태 바, 1024·1440px × 5가지 환경", async ({ app, window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("로그인 폼 만들어줘");
  await input.press("Enter");
  await expect(window.locator("[data-component=ApprovalCard]").first()).toBeVisible({ timeout: 10_000 });
  const dir = join(import.meta.dirname, "..", "test-results", "qa");
  await [1024, 1440].reduce<Promise<void>>(async (acc, width) => {
    await acc;
    await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0]?.setSize(w, 820), width);
    await VARIANTS.reduce<Promise<void>>(async (inner, variant) => {
      await inner;
      await window.evaluate((attrs) => {
        Object.entries(attrs).forEach(([key, value]) =>
          value === null
            ? document.documentElement.removeAttribute(key)
            : document.documentElement.setAttribute(key, value),
        );
        // 캡처에는 창 vibrancy가 담기지 않아 L0 영역에 창 배경색을 칠함 (다크에서 사이드 패널이 흰색으로 찍히던 문제)
        document.documentElement.style.background = "var(--bg-window)";
      }, variant.attrs);
      // 가장 긴 전환(--duration-slow 360ms)이 끝난 뒤 찍음
      await window.waitForTimeout(400);
      await window.screenshot({ path: join(dir, `${width}-${variant.name}.png`) });
    }, Promise.resolve());
  }, Promise.resolve());
});
