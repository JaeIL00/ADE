import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, openProject, runMenuCommand, test, writeSession } from "./fixtures/app.mts";

// 통합 커맨드 팔레트 (UX 5B): 파일·명령·대화를 한 목록에서, 접두어로 범위
test("타이틀 바 검색 → 파일 검색 후 ⏎로 편집기에서 열기", async ({ window }) => {
  await openProject(window);
  await window.getByRole("button", { name: /파일, 명령, 대화 검색/ }).click();
  const palette = window.locator("[data-component=CommandPalette]");
  const search = palette.getByRole("combobox", { name: "팔레트 검색" });
  await expect(search).toBeFocused();
  await search.fill("readme");
  await expect(palette.getByRole("option", { name: /README\.md/ })).toBeVisible();
  await search.press("Enter");
  await expect(palette).toBeHidden();
  await expect(window.locator("[data-component=EditorTabs]").getByRole("tab", { name: /README\.md/ })).toBeVisible();
});

// 목업 02-14 · 14-12: 메뉴·단축키가 없는 화면도 이름으로 — TS 서버 재시작 · 권한 규칙 관리 · 사용량 대시보드
test("⌘K 팔레트 전용 명령: TS 서버 재시작이 보이고, 권한 규칙 관리·사용량 대시보드를 연다", async ({ app, window }) => {
  await openProject(window);
  const palette = window.locator("[data-component=CommandPalette]");
  const search = palette.getByRole("combobox", { name: "팔레트 검색" });

  await runMenuCommand(app, "palette.open");
  await search.fill("> TypeScript");
  await expect(palette.getByRole("option", { name: /TypeScript 서버 재시작/ })).toBeVisible();

  await search.fill("> 권한 규칙");
  await search.press("Enter");
  await expect(window.locator("[data-component=PermissionRulesSheet]")).toBeVisible();
  await window.getByRole("button", { name: "완료" }).click();

  await runMenuCommand(app, "palette.open");
  await search.fill("> 사용량 대시보드");
  await search.press("Enter");
  await expect(window.locator("[data-component=UsageDashboard]")).toBeVisible({ timeout: 10_000 });
});

test("⌘K → > 접두어로 명령만, ⏎로 실행 (설정 창)", async ({ app, window }) => {
  await openProject(window);
  await runMenuCommand(app, "palette.open");
  const palette = window.locator("[data-component=CommandPalette]");
  const search = palette.getByRole("combobox", { name: "팔레트 검색" });
  await search.fill("> 설정");
  await expect(palette.getByRole("option")).toHaveCount(1);
  const opened = app.waitForEvent("window");
  await search.press("Enter");
  const settings = await opened;
  await expect(settings.locator("[data-component=SettingsWindow]")).toBeVisible();
});

test("# 접두어로 지난 대화 검색, ⏎로 이어가기", async ({ app, window, userData, projectDir }) => {
  const at = new Date().toISOString();
  await writeSession(userData, projectDir, "44444444-0000-4000-8000-000000000001", [
    {
      parentUuid: null,
      type: "user",
      uuid: "u0",
      timestamp: at,
      message: { role: "user", content: "결제 모듈 리팩터링" },
    },
    {
      parentUuid: "u0",
      type: "assistant",
      uuid: "a0",
      timestamp: at,
      message: { id: "m0", role: "assistant", model: "x", content: [{ type: "text", text: "완료했습니다." }] },
    },
  ]);
  await openProject(window);
  await runMenuCommand(app, "palette.open");
  const palette = window.locator("[data-component=CommandPalette]");
  const search = palette.getByRole("combobox", { name: "팔레트 검색" });
  await search.fill("#결제");
  await expect(palette.getByRole("option", { name: /결제 모듈 리팩터링/ })).toBeVisible({ timeout: 10_000 });
  await search.press("Enter");
  await expect(window.locator("[data-component=ResumeDivider]")).toBeVisible({ timeout: 10_000 });
});

test("⌘P는 파일 범위로 열림, Esc로 닫힘", async ({ app, window }) => {
  await openProject(window);
  await runMenuCommand(app, "file.quickOpen");
  const palette = window.locator("[data-component=CommandPalette]");
  const search = palette.getByRole("combobox", { name: "팔레트 검색" });
  await expect(search).toHaveValue("@");
  await expect(palette.getByRole("option", { name: /package\.json/ })).toBeVisible();
  await expect(palette.getByText("명령", { exact: true })).toHaveCount(0);
  await search.press("Escape");
  await expect(palette).toBeHidden();
});

test("팔레트를 닫으면 열기 전 포커스로 돌아가고, 명령이 포커스를 옮겼으면 그쪽을 따름", async ({ app, window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await input.click();
  const palette = window.locator("[data-component=CommandPalette]");
  await runMenuCommand(app, "palette.open");
  await expect(palette.getByRole("combobox", { name: "팔레트 검색" })).toBeFocused();
  await window.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);
  // 이전엔 body로 사라져 키보드로 이어 쓸 수 없었음
  await expect(input).toBeFocused();

  // 파일을 열면 포커스는 에디터에 (⌘P로 열고 바로 편집, VS Code 관례)
  await runMenuCommand(app, "palette.open");
  const search = palette.getByRole("combobox", { name: "팔레트 검색" });
  await search.fill("readme");
  await expect(palette.getByRole("option", { name: /README\.md/ })).toBeVisible();
  await search.press("Enter");
  await expect(window.locator(".monaco-editor").first()).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => window.evaluate(() => document.activeElement?.closest(".monaco-editor") !== null)).toBe(true);
  await expect(input).not.toBeFocused();
});

test("팔레트 결과 수를 화면 읽기 프로그램에 알림 (UX 리서치 5.5)", async ({ app, window }) => {
  await openProject(window);
  await runMenuCommand(app, "palette.open");
  const palette = window.locator("[data-component=CommandPalette]");
  const search = palette.getByRole("combobox", { name: "팔레트 검색" });
  const status = palette.getByRole("status");
  await search.fill("readme");
  await expect(status).toHaveText(/^결과 \d+개$/);
  await search.fill("zzzz-없는-이름");
  await expect(status).toHaveText("결과 없음");
});

// 빈 검색은 등록 순서가 아니라 최근 실행한 명령부터 (VS Code·Raycast 관례), 설정에 저장되어 다시 열어도 유지
test("팔레트에서 실행한 명령은 다음에 빈 검색 맨 위 '최근 사용'으로", async ({ app, window, userData }) => {
  await openProject(window);
  const palette = window.locator("[data-component=CommandPalette]");
  const search = palette.getByRole("combobox", { name: "팔레트 검색" });
  await runMenuCommand(app, "palette.open");
  await expect(palette.getByRole("option").first()).toHaveText(/새 창/);
  await expect(palette.getByText("최근 사용")).toHaveCount(0);
  await search.fill("> 코드 검색");
  await search.press("Enter");
  await expect(palette).toBeHidden();

  await runMenuCommand(app, "palette.open");
  await expect(palette.getByText("최근 사용")).toBeVisible();
  await expect(palette.getByRole("option").first()).toHaveText(/코드 검색/);
  // 같은 명령은 한 번만 (명령 섹션에 중복으로 나오지 않음)
  await expect(palette.getByRole("option", { name: /코드 검색/ })).toHaveCount(1);
  // 검색어를 입력하면 원래 순서의 검색 결과
  await search.fill("새 창");
  await expect(palette.getByText("최근 사용")).toHaveCount(0);
  await search.press("Escape");
  // 설정 파일에 저장 (저장은 비동기라 poll)
  await expect
    .poll(() => readFile(join(userData, "config.json"), "utf8").catch(() => ""))
    .toContain('"recentCommands": [\n      "view.search"');
});

// 편집기 명령(줄로 이동 등)은 메뉴에 없어도 팔레트로 찾음 — 텍스트 편집기가 열려 있을 때만 (없으면 실행해도 아무 일도 없음)
test("팔레트의 편집기 명령: 편집기가 없으면 숨기고, 파일을 열면 '줄로 이동'이 보임", async ({ app, window }) => {
  await openProject(window);
  const palette = window.locator("[data-component=CommandPalette]");
  const search = palette.getByRole("combobox", { name: "팔레트 검색" });
  await runMenuCommand(app, "palette.open");
  await search.fill("> 줄로 이동");
  await expect(palette.getByRole("option", { name: /줄로 이동/ })).toHaveCount(0);
  await search.press("Escape");

  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /package\.json/ }).dblclick();
  await expect(window.locator(".monaco-editor").first()).toContainText("basic-fixture", { timeout: 15_000 });
  await runMenuCommand(app, "palette.open");
  await search.fill("> 줄로 이동");
  await expect(palette.getByRole("option", { name: /줄로 이동/ })).toHaveCount(1);
  await search.fill("> Tab 키로");
  await expect(palette.getByRole("option", { name: /Tab 키로 포커스 이동/ })).toHaveCount(1);
});

// 목업 03-05b 빠른 열기 빈 쿼리: "최근 연 파일"이 먼저 (지금 보는 파일은 빼서 ⌘P ⏎로 바로 앞 파일로), 검색어가 맞으면 결과 앞에
test("⌘P 빈 검색은 최근 연 파일부터, 검색어가 맞는 최근 파일은 결과 앞에", async ({ app, window }) => {
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /README\.md/ }).dblclick();
  await expect(window.getByRole("tab", { name: /README\.md/ })).toBeVisible();
  await tree.getByRole("treeitem", { name: /package\.json/ }).dblclick();
  await expect(window.getByRole("tab", { name: /package\.json/ })).toHaveAttribute("aria-selected", "true");

  await runMenuCommand(app, "file.quickOpen");
  const palette = window.locator("[data-component=CommandPalette]");
  const search = palette.getByRole("combobox", { name: "팔레트 검색" });
  await expect(palette.getByText("최근 연 파일", { exact: true })).toBeVisible();
  await expect(palette.getByRole("option").first()).toHaveText(/README\.md/);
  // ⏎ 한 번으로 바로 앞 파일
  await search.press("Enter");
  await expect(window.getByRole("tab", { name: /README\.md/ })).toHaveAttribute("aria-selected", "true");

  // 검색어: 맞는 최근 파일이 "최근 연 파일"로 먼저, 나머지는 "일치 결과" (같은 파일이 두 번 나오지 않음)
  await runMenuCommand(app, "file.quickOpen");
  await search.fill("@pack");
  await expect(palette.getByText("최근 연 파일", { exact: true })).toBeVisible();
  await expect(palette.getByRole("option").first()).toHaveText(/package\.json/);
  await expect(palette.getByRole("option", { name: /package\.json/ })).toHaveCount(1);
  await search.press("Escape");
});

// 목업 03-05b: 빈 검색에 이 대화에서 Claude가 바꾼 파일 — 리뷰할 파일을 이름을 몰라도 바로 엶
// (Claude가 쓴 파일 하나는 편집기에 바로 열리므로 "최근 연 파일"에 있고, 나머지가 이 섹션에 — 중복 없음)
test("⌘P 빈 검색에 이 대화에서 Claude가 수정한 파일", async ({ app, window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("도구 많이 써줘");
  await input.press("Enter");
  await expect(window.getByText(/이 턴에서 파일 \d+개 변경/)).toBeVisible({ timeout: 20_000 });

  await runMenuCommand(app, "file.quickOpen");
  const palette = window.locator("[data-component=CommandPalette]");
  await expect(palette.getByText("Claude가 수정한 파일", { exact: true })).toBeVisible();
  // 섹션 머리(aria-hidden)와 항목 순서로 섹션별 항목을 읽음
  const sections = await palette.evaluate((root) =>
    [...root.querySelectorAll("[role=listbox] > li")].reduce<Record<string, string[]>>((acc, li) => {
      const header = li.querySelector("span[aria-hidden]")?.textContent;
      const keys = Object.keys(acc);
      const section = header ?? keys.at(-1) ?? "";
      const option = li.querySelector("[role=option]")?.textContent ?? "";
      return { ...acc, [section]: [...(acc[section] ?? []), option] };
    }, {}),
  );
  const touched = sections["Claude가 수정한 파일"] ?? [];
  expect(touched.length).toBeGreaterThan(0);
  expect(touched.length).toBeLessThanOrEqual(5);
  expect(touched.every((text) => /many-\d+\.ts/.test(text))).toBe(true);
  // 다른 섹션과 겹치지 않음
  const others = Object.entries(sections)
    .filter(([key]) => key !== "Claude가 수정한 파일")
    .flatMap(([, list]) => list);
  expect(touched.some((text) => others.includes(text))).toBe(false);
  // 누르면 그 파일을 엶 (가짜 시나리오의 many-*.ts는 디스크에 없어 탭 대신 팔레트가 닫히는 것까지 확인)
  const name = touched[0]?.match(/many-\d+\.ts/)?.[0] ?? "";
  await palette.getByRole("option", { name: new RegExp(`^${name.replace(".", "\\.")}`) }).click();
  await expect(palette).toBeHidden();
});

// 목업 03-05·05b: 일치한 글자를 강조(스킬·@ 멘션과 같은 --accent 굵게) — 흩어진 글자 일치도 어디가 맞았는지 보임,
// 결과가 없으면 무엇이 없는지(범위대로)와 왜(생성 폴더 제외)
test("팔레트: 일치 글자 강조, 결과가 없으면 범위별 이유", async ({ app, window }) => {
  await openProject(window);
  await runMenuCommand(app, "palette.open");
  const palette = window.locator("[data-component=CommandPalette]");
  const search = palette.getByRole("combobox", { name: "팔레트 검색" });
  // 결과가 있는 검색어를 치는 동안 파일 검색이 돌아오기 전 "없음"이 깜빡이지 않음
  await window.evaluate(() => {
    const flags = window as unknown as { __emptyFlash: boolean };
    flags.__emptyFlash = false;
    new MutationObserver(() => {
      flags.__emptyFlash ||= document.querySelector("[data-component=PaletteEmpty]") !== null;
    }).observe(document.body, { subtree: true, childList: true });
  });
  await search.pressSequentially("readme", { delay: 30 });
  const readme = palette.getByRole("option", { name: /README\.md/ });
  await expect(readme.locator("mark[data-match]")).toHaveText(["README"]);
  expect(await window.evaluate(() => (window as unknown as { __emptyFlash: boolean }).__emptyFlash)).toBe(false);

  // 글자 순서 일치: src/greet.ts ← "@sgre" → 파일명의 gre, 폴더의 s (화면 순서: 이름 → 경로)
  await search.fill("@sgre");
  const greet = palette.getByRole("option", { name: /greet\.ts/ });
  await expect(greet.locator("mark[data-match]")).toHaveText(["gre", "s"]);

  await search.fill("@zzqq");
  const empty = palette.locator("[data-component=PaletteEmpty]");
  await expect(empty).toContainText("‘zzqq’와 일치하는 파일이 없습니다");
  await expect(empty).toContainText("생성 폴더는 검색하지 않습니다");
  await search.fill("> zzqq");
  await expect(empty).toContainText("‘zzqq’와 일치하는 명령이 없습니다");
  await expect(empty).not.toContainText("생성 폴더");
  // 결과 수 알림은 기존 한 곳(role=status)만
  await expect(palette.getByRole("status")).toHaveText("결과 없음");
});

// 목업 03-05 빠른 열기 ⌥⏎: 파일을 열지 않고 대화에 첨부 — 고른 항목이 파일일 때만 하단에 안내, 첨부 뒤 입력창으로
test("⌘P에서 ⌥⏎로 파일을 대화에 첨부하고 입력창으로", async ({ app, window }) => {
  await openProject(window);
  await runMenuCommand(app, "file.quickOpen");
  const palette = window.locator("[data-component=CommandPalette]");
  const search = palette.getByRole("combobox", { name: "팔레트 검색" });
  await search.fill("@readme");
  await expect(palette.getByRole("option").first()).toHaveText(/README\.md/);
  await expect(palette.locator("[data-component=PaletteAttachHint]")).toHaveText("⌥⏎ 채팅에 첨부");
  await search.press("Alt+Enter");
  await expect(palette).toBeHidden();
  const composer = window.locator("[data-component=Composer]");
  await expect(composer.locator("[data-component=AttachmentCard]").filter({ hasText: "README.md" })).toHaveCount(1);
  await expect(window.getByRole("textbox", { name: "메시지 입력" })).toBeFocused();
  // 파일을 열지는 않음
  await expect(window.getByRole("tab", { name: /README\.md/ })).toHaveCount(0);

  // 명령을 고르면 첨부 안내가 없음
  await runMenuCommand(app, "palette.open");
  await search.fill("> 새 대화");
  await expect(palette.getByRole("option").first()).toHaveText(/새 대화/);
  await expect(palette.locator("[data-component=PaletteAttachHint]")).toHaveCount(0);
  await search.press("Escape");
});

// 목업 03-05 ":12 줄 이동": "long:20"은 그 파일의 20행으로 열고, ":5"는 지금 파일 안에서 — 열린 파일이 없으면 그 이유
test("⌘P에서 파일:줄로 그 줄을 열고, :줄로 지금 파일 안에서 이동", async ({ app, window, projectDir }) => {
  const lines = Array.from({ length: 30 }, (_, index) => `export const v${index + 1} = ${index + 1};`);
  await writeFile(join(projectDir, "long.ts"), `${lines.join("\n")}\n`);
  await openProject(window);
  const palette = window.locator("[data-component=CommandPalette]");
  const search = palette.getByRole("combobox", { name: "팔레트 검색" });

  // 열린 파일 없이 ":5"
  await runMenuCommand(app, "file.quickOpen");
  await search.fill("@:5");
  await expect(palette.locator("[data-component=PaletteEmpty]")).toContainText("줄로 이동할 파일이 열려 있지 않습니다");

  await search.fill("@long:20");
  const option = palette.getByRole("option", { name: /long\.ts/ });
  await expect(option).toContainText("20행");
  await search.press("Enter");
  const editor = window.locator(".monaco-editor").first();
  await expect(editor.locator(".active-line-number")).toHaveText("20", { timeout: 15_000 });

  await runMenuCommand(app, "file.quickOpen");
  await search.fill("@:5");
  await expect(palette.getByRole("option").first()).toHaveText(/5행으로 이동.*long\.ts/);
  await search.press("Enter");
  await expect(editor.locator(".active-line-number")).toHaveText("5");
});

// DS 키보드 원칙 (포커스가 body로 사라지지 않게): 팔레트·메뉴처럼 먼저 닫히는 곳에서 연 시트·확인창을 닫으면 그 전 자리로
test("팔레트·메뉴에서 연 시트와 확인창을 닫으면 포커스가 body가 아니라 연 곳(입력창·메뉴 버튼)으로", async ({
  app,
  window,
}) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.focus();

  // ⌘K → 권한 규칙 관리 → Esc: 팔레트는 이미 닫혔으므로 팔레트를 열기 전 입력창으로
  await runMenuCommand(app, "palette.open");
  const search = window.locator("[data-component=CommandPalette]").getByRole("combobox", { name: "팔레트 검색" });
  await search.fill("> 권한 규칙");
  await search.press("Enter");
  await expect(window.getByRole("dialog")).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(window.getByRole("dialog")).toHaveCount(0);
  await expect(input).toBeFocused();

  // 권한 모드 메뉴 → 전체 허용 → 취소: 메뉴 항목은 사라졌으므로 메뉴를 연 버튼으로
  const mode = window.locator("[data-component=ConfigBar]").getByRole("button", { name: /^권한 모드:/ });
  await mode.click();
  await window.getByRole("menuitemradio", { name: "전체 허용" }).click();
  const alert = window.getByRole("alertdialog");
  await expect(alert).toBeVisible();
  await alert.getByRole("button", { name: "취소" }).click();
  await expect(alert).toHaveCount(0);
  await expect(mode).toBeFocused();
});
