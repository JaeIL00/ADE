import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Locator } from "@playwright/test";
import { expect, openProject, runMenuCommand, test } from "./fixtures/app.mts";

// 빈 상태 제목 글자 크기 (첫 문단)
const titleSize = (state: Locator): Promise<string> =>
  state
    .locator("p")
    .first()
    .evaluate((node) => getComputedStyle(node).fontSize);

// DS 11.18 빈 상태 공통 구조: 화면마다 따로 그려 제목이 Title 2(15px)·Headline(13px)으로 제각각이었음 → 모두 Title 2
test("빈 상태: 대화·편집기·Git·열 수 없는 파일 모두 같은 제목 크기(Title 2)", async ({ app, window, projectDir }) => {
  await writeFile(join(projectDir, "data.bin"), Buffer.alloc(2048, 0));
  await openProject(window);
  const chat = window.locator("[data-component=EmptyChat]");
  await expect(chat).toBeVisible({ timeout: 10_000 });
  const expected = await titleSize(chat);
  expect(expected).toBe("15px");

  await runMenuCommand(app, "view.layoutReview");
  await expect.poll(() => titleSize(window.locator("[data-component=EditorEmpty]"))).toBe(expected);

  await window
    .getByRole("tree", { name: "파일" })
    .getByRole("treeitem", { name: /data\.bin/ })
    .dblclick();
  await expect.poll(() => titleSize(window.locator("[data-component=FileGuard]"))).toBe(expected);

  await runMenuCommand(app, "view.git");
  await expect.poll(() => titleSize(window.locator("[data-component=GitEmptyState]"))).toBe(expected);
});

// 목록 빈 상태도 같은 구조: 검색 결과 없음은 요약 한 마디뿐이라 아래가 빈 채였고, 대화 목록은 한 줄 글만 위에 붙어 있었음 (Apple ContentUnavailableView.search)
test("빈 목록: 코드 검색 결과 없음·대화 목록 없음도 제목과 다음 할 일", async ({ app, window }) => {
  await openProject(window);
  await runMenuCommand(app, "view.sessions");
  const sessions = window.locator("[data-component=SessionsEmpty]");
  await expect(sessions).toContainText("아직 대화가 없습니다", { timeout: 10_000 });
  await expect(sessions).toContainText("첫 메시지를 보내면");
  await expect.poll(() => titleSize(sessions)).toBe("15px");

  await window.getByRole("button", { name: "코드 검색" }).click();
  await window.getByLabel("검색어").fill("없을법한글자zz");
  const empty = window.locator("[data-component=SearchEmpty]");
  await expect(empty).toContainText("‘없을법한글자zz’에 대한 결과 없음", { timeout: 10_000 });
  await expect(empty).toContainText("철자를 확인");
  // 요약 줄은 화면에서 숨기고(두 번 쓰지 않게) 읽기 프로그램 알림으로만
  await expect(window.locator("[data-component=SearchPanel] [role=status]").getByText("결과 없음")).toHaveClass(
    /sr-only/,
  );
});
