import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, openProject, test } from "./fixtures/app.mts";

// 되감기: Esc Esc·flag 버튼 → 선택 없이 대화만 되감고 파일은 유지 (M4-08, CH-13)
test("두 턴 편집 후 되감으면 대화만 그 메시지 전으로 돌아가고 파일은 그대로", async ({ window, projectDir }) => {
  const file = join(projectDir, "src", "hello.ts");
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const chat = window.locator("[data-component=ChatPanel]");
  const send = async (text: string, turns: number): Promise<void> => {
    await input.fill(text);
    await input.press("Enter");
    await expect(chat.locator("[data-component=TurnChangeSummary]")).toHaveCount(turns, { timeout: 10_000 });
  };
  await send("파일 만들기 v1", 1);
  await window.waitForTimeout(1500);
  {
    const info = await window.evaluate(() => [...document.querySelectorAll(".monaco-editor .view-lines")].map((el) => (el as HTMLElement).innerText));
    console.log("TEMPDUMP after-v1", JSON.stringify(info));
  }
  // 첫 턴 뒤 열린 diff 탭이 보고 있는 파일로 붙지 않게 끔 (본문이 그대로 파일에 쓰임)
  await window.locator("[data-component=ActiveFileCard]").getByRole("button").click();
  await send("파일 만들기 v2", 2);
  // TEMP 재현
  await window.waitForTimeout(2000);
  const dump = async (label: string) => {
    const info = await window.evaluate(() => ({
      tabs: [...document.querySelectorAll("[role=tab]")].map((el) => `${el.textContent}|${el.getAttribute("aria-selected")}`),
      lines: [...document.querySelectorAll(".monaco-editor .view-lines")].map((el) => (el as HTMLElement).innerText),
      comps: [...new Set([...document.querySelectorAll("[data-component]")].map((el) => el.getAttribute("data-component")))].join(","),
    }));
    console.log("TEMPDUMP", label, JSON.stringify(info));
    await window.screenshot({ path: `/private/tmp/claude-501/-Users-jay-Desktop-project-claude-ade/47612c02-733e-457c-9edc-babffdc5e92c/scratchpad/${label}.png` });
  };
  await dump("after-v2");

  // Esc Esc: 마지막 메시지(v2)의 되감기 시트 (선택지 없음)
  await input.focus();
  await input.press("Escape");
  await input.press("Escape");
  const sheet = window.locator("[data-component=RewindSheet]");
  await expect(sheet).toContainText("파일 만들기 v2");
  await expect(window.getByRole("radio")).toHaveCount(0);
  // 영향 요약 (목업 14-06): 잃는 것(대화)과 남는 것(파일)을 숫자·이름으로 — 되돌릴 수 없는 결정
  const impact = sheet.locator("[data-component=RewindImpact]");
  await expect(impact).toContainText("메시지 1개와 그 응답이 대화에서 사라집니다.");
  await expect(impact).toContainText("이 사이에 바뀐 파일 1개는 그대로 남습니다.");
  await expect(impact.locator("[data-component=RewindKeptFiles] li")).toHaveText(["src/hello.ts"]);
  // 위험 버튼도 hover 밝게 · 눌림 어둡게 (목업 13-06 — 누른 반응이 없던 것)
  const confirm = window.getByRole("button", { name: "되감기", exact: true });
  const filterOf = () => confirm.evaluate((el) => getComputedStyle(el).filter);
  await confirm.hover();
  await expect.poll(filterOf).toBe("brightness(1.08)");
  await window.mouse.down();
  await expect.poll(filterOf).toBe("brightness(0.9)");
  await window.mouse.up();
  await expect(sheet).toBeHidden();
  await expect(chat.locator("[data-component=MessageRow]")).toHaveCount(1);
  await expect(chat.locator("[data-component=RewindMark]")).toContainText(
    /여기로 되감음 · \d{2}:\d{2} · 파일은 그대로/,
  );
  expect(await readFile(file, "utf8")).toContain('"v2"');
  // 되감은 메시지는 입력창으로, 커서는 끝 (목업 14-07): 고쳐서 다시 보내는 흐름
  await expect(input).toHaveValue("파일 만들기 v2");
  await expect(input).toBeFocused();
  expect(await input.evaluate((element: HTMLTextAreaElement) => element.selectionStart)).toBe("파일 만들기 v2".length);
  // 입력창에 쓰던 글이 있으면 덮지 않음
  await input.fill("쓰던 글");

  // 첫 메시지 flag 버튼: 대화가 비고 파일은 그대로
  const first = chat.locator("[data-component=MessageRow]").first();
  await first.hover();
  await first.getByRole("button", { name: "여기로 되감기" }).click();
  await window.getByRole("button", { name: "되감기", exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(chat.locator("[data-component=MessageRow]")).toHaveCount(0);
  expect(await readFile(file, "utf8")).toContain('"v2"');
  await expect(input).toHaveValue("쓰던 글");
});

// 메시지 수정(fork): 대화만 그 메시지 전으로 되감고 수정한 내용으로 같은 세션에서 이어감
test("보낸 메시지를 수정해 다시 보내면 그 턴부터 지우고 수정한 메시지로 이어감", async ({ window, projectDir }) => {
  const file = join(projectDir, "src", "hello.ts");
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const chat = window.locator("[data-component=ChatPanel]");
  const summaries = chat.locator("[data-component=TurnChangeSummary]");
  const rows = chat.locator("[data-component=MessageRow]");
  await input.fill("파일 만들기 v1");
  await input.press("Enter");
  await expect(summaries).toHaveCount(1, { timeout: 10_000 });
  // 첫 턴 뒤 열린 diff 탭이 보고 있는 파일로 붙지 않게 끔 (본문이 그대로 파일에 쓰임)
  await window.locator("[data-component=ActiveFileCard]").getByRole("button").click();
  await input.fill("파일 만들기 v2");
  await input.press("Enter");
  await expect(summaries).toHaveCount(2, { timeout: 10_000 });

  // Esc: 수정 취소, 말풍선 그대로
  await rows.nth(1).hover();
  await rows.nth(1).getByRole("button", { name: "메시지 수정" }).click();
  const editor = window.getByRole("textbox", { name: "수정할 메시지 입력" });
  await expect(editor).toHaveValue("파일 만들기 v2");
  await editor.press("Escape");
  await expect(editor).toBeHidden();
  await expect(rows.nth(1)).toContainText("파일 만들기 v2");

  // 수정 후 ⏎: v2 턴이 사라지고 v3 턴이 이어짐
  await rows.nth(1).hover();
  await rows.nth(1).getByRole("button", { name: "메시지 수정" }).click();
  await editor.fill("파일 만들기 v3");
  await editor.press("Enter");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toContainText("파일 만들기 v3");
  await expect(chat).not.toContainText("파일 만들기 v2");
  await expect(summaries).toHaveCount(2, { timeout: 10_000 });
  // 요약 카드가 그려진 직후 파일 쓰기가 아직 끝나지 않았을 수 있음 (전체 실행 부하에서 실패하던 경합)
  await expect.poll(() => readFile(file, "utf8"), { timeout: 5_000 }).toContain('"v3"');
});
