import { expect, test } from "./fixtures/app.mts";

// 앱 메뉴: 표준 항목(편집·윈도우·도움말·앱 메뉴)도 한국어 — role 기본 이름(영어)이 "파일·보기" 옆에 섞이지 않게
test("앱 메뉴의 표준 항목도 한국어 (Edit·Window·Help·Hide Others 등 영어 없음)", async ({ app, window }) => {
  await expect(window.locator("body")).toBeVisible();
  const menu = await app.evaluate(({ Menu }) =>
    (Menu.getApplicationMenu()?.items ?? []).map((item) => ({
      label: item.label,
      items: (item.submenu?.items ?? []).filter((sub) => sub.type !== "separator").map((sub) => sub.label),
    })),
  );
  const tops = menu.map((item) => item.label);
  expect(tops.slice(1)).toEqual(["파일", "작업 공간", "보기", "대화", "편집", "윈도우", "도움말"]);
  expect(menu.find((item) => item.label === "편집")?.items).toContain("실행 취소");
  expect(menu.find((item) => item.label === "윈도우")?.items).toContain("최소화");
  // 앱 메뉴·보기의 표준 항목에 영어 이름 없음 (앱 이름 자체는 제외)
  const english = menu
    .flatMap((item) => item.items)
    .filter((label) =>
      /^(About|Hide|Show All|Quit|Toggle|Undo|Redo|Cut|Copy|Paste|Select All|Minimize|Zoom|Bring)/.test(label),
    );
  expect(english).toEqual([]);
});
