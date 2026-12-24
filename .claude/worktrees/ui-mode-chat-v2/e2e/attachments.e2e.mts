import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator } from "@playwright/test";
import { expect, openProject, runMenuCommand, test } from "./fixtures/app.mts";

// 입력창 경로 없는 이미지 붙여넣기 (스크린샷): 이름별 파일을 한 번에. 내용은 seed+순서로 서로 다름 (같은 내용은 같은 첨부)
const pasteImages = async (input: Locator, names: readonly string[], seed = 0): Promise<void> =>
  input.evaluate(
    (element, { files, start }) => {
      const data = new DataTransfer();
      files.forEach((name, index) =>
        data.items.add(new File([new Uint8Array([137, 80, 78, 71, start + index])], name, { type: "image/png" })),
      );
      element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    },
    { files: names, start: seed },
  );

// 첨부 트레이: 클립 버튼(파일 대화상자)·붙여넣기·크기 초과·전송 (M3-04, UP-01~06, 채팅 UX 4.1·4.2)
test("첨부 트레이: 파일은 2줄 카드, 거부는 이유가 카드에, 이미지는 타일, 보낸 말풍선 위에 같은 첨부 줄", async ({
  app,
  window,
  projectDir,
}) => {
  const outside = await mkdtemp(join(tmpdir(), "ade-e2e-attach-"));
  await writeFile(join(outside, "error.log"), "boom");
  await writeFile(join(outside, "big.png"), Buffer.alloc(6 * 1024 * 1024));
  const picked = [join(projectDir, "README.md"), join(outside, "error.log"), join(outside, "big.png")];
  // 네이티브 파일 대화상자 대신 고른 경로를 돌려줌
  await app.evaluate(({ dialog }, filePaths) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths })) as typeof dialog.showOpenDialog;
  }, picked);

  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await window.getByRole("button", { name: "파일 첨부" }).click();
  const composer = window.locator("[data-component=Composer]");
  const cards = composer.locator("[data-component=AttachmentCard]");
  await expect(cards).toHaveCount(3);
  await expect(cards.filter({ hasText: "README.md" })).toHaveAttribute("data-kind", "project");
  await expect(cards.filter({ hasText: "README.md" })).toContainText("프로젝트 루트");
  await expect(cards.filter({ hasText: "error.log" })).toHaveAttribute("data-kind", "file");
  await expect(cards.filter({ hasText: "error.log" })).toContainText("LOG · 4B · 프로젝트 밖");
  // 거부 이유는 툴팁 없이 카드에
  await expect(cards.filter({ hasText: "big.png" })).toHaveAttribute("data-kind", "rejected");
  // 붙이지 못한 첨부 = 실패 아이콘 (DS 9.4 오류·차단)
  await expect(cards.filter({ hasText: "big.png" }).locator('[data-icon="blocked"]')).toHaveCount(1);
  await expect(cards.filter({ hasText: "big.png" })).toContainText("이미지는 5MB까지");
  await window.getByRole("button", { name: "big.png 첨부 제거" }).click();
  await expect(cards).toHaveCount(2);

  // ⌘V: 경로 없는 이미지(스크린샷)는 64px 타일
  await pasteImages(input, ["shot.png"]);
  const tile = composer.locator("[data-component=AttachmentTile]");
  await expect(tile).toContainText("shot.png");
  expect((await tile.getByRole("button", { name: "shot.png 미리보기" }).boundingBox())?.width).toBe(64);

  await input.fill("봐줘");
  await input.press("Enter");
  const chat = window.locator("[data-component=ChatPanel]");
  const message = chat.locator("[data-component=UserMessage]").last();
  // 말풍선에는 사용자가 쓴 글만 (@경로·첨부 경로가 원문으로 찍히지 않음)
  await expect(message.locator("[data-component=MessageRow]")).toHaveText("봐줘");
  const sent = message.locator("[data-component=SentAttachments]");
  await expect(sent.locator("[data-component=AttachmentCard]")).toHaveCount(2);
  await expect(sent.locator("[data-component=AttachmentTile]")).toContainText("shot.png");
  // 보낸 첨부는 읽기 전용 (제거 버튼 없음)
  await expect(sent.getByRole("button", { name: /첨부 제거/ })).toHaveCount(0);
  await expect(cards).toHaveCount(0);
  await expect(chat.locator("[data-component=Markdown]").last()).toContainText("받은 메시지: 봐줘", {
    timeout: 10_000,
  });

  // 보낸 카드를 누르면 미리보기, Esc로 닫으면 카드로 포커스 복귀
  const readme = sent.getByRole("button", { name: "README.md 미리보기" });
  await readme.click();
  const preview = window.locator("[data-component=AttachmentPreview]");
  await expect(preview).toHaveAttribute("data-kind", "project");
  await expect(preview.locator("[data-component=CodeBlock]")).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(readme).toBeFocused();
});

// 보고 있는 파일 (UX-AUDIT C3): 기본은 점선 제안 "눌러서 함께 보내기", 누른 파일만 함께 보내면 말풍선 위 카드
// 한 번 보낸 파일은 Claude 맥락에 있으므로 다음 메시지에는 담지 않음 (카드는 남기고 그 사실을 문구로), 새 대화는 고른 것을 비움
test("보고 있는 파일: 기본은 제안, 눌러야 함께 전송, 이미 보낸 파일은 다시 담지 않고 새 대화에서는 다시 제안", async ({
  window,
}) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const card = window.locator("[data-component=ActiveFileCard]");
  await expect(card).toHaveCount(0);

  const tree = window.getByRole("tree");
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /greet\.ts/ }).click();
  await expect(card).toContainText("greet.ts");
  // 기본은 보내지 않는 제안 (점선, 취소선 없음)
  await expect(card).toHaveAttribute("data-enabled", "false");
  await expect(card).toContainText("눌러서 함께 보내기");
  await expect(card.getByRole("button")).toHaveCSS("border-top-style", "dashed");
  await expect(card.getByRole("button")).not.toHaveCSS("text-decoration-line", "line-through");

  // 누르면 함께 보냄, 다시 누르면 제안으로 — 켜서 보냄
  await card.getByRole("button").click();
  await expect(card).toHaveAttribute("data-enabled", "true");
  await expect(card).toContainText("함께 보냄");
  await card.getByRole("button").click();
  await expect(card).toHaveAttribute("data-enabled", "false");
  await card.getByRole("button").click();
  await expect(card).toHaveAttribute("data-enabled", "true");

  const chat = window.locator("[data-component=ChatPanel]");
  const messages = chat.locator("[data-component=UserMessage]");
  await input.fill("첫 질문");
  await input.press("Enter");
  await expect(messages.last().locator("[data-component=SentAttachments]")).toContainText("greet.ts");
  await expect(messages.last().locator("[data-component=SentAttachments]")).toContainText("보고 있는 파일");
  await expect(messages.last().locator("[data-component=MessageRow]")).toHaveText("첫 질문");
  // 실제 전송 본문에 @경로 (가짜 Claude가 받은 글을 되돌려 줌)
  const turns = chat.locator("[data-component=AssistantTurn]");
  await expect(turns.first()).toContainText("받은 메시지: 첫 질문", { timeout: 10_000 });
  await expect(turns.first()).toContainText("@src/greet.ts");

  // 보낸 뒤에도 카드는 남지만, 다음 메시지에는 담지 않음
  await expect(card).toContainText("이미 보내서 다시 보내지 않음");
  await input.fill("둘째 질문");
  await input.press("Enter");
  await expect(messages.last()).toContainText("둘째 질문");
  await expect(messages.last().locator("[data-component=SentAttachments]")).toHaveCount(0);
  await expect(turns.nth(1)).toContainText("받은 메시지: 둘째 질문", { timeout: 10_000 });
  await expect(turns.nth(1)).not.toContainText("@src/greet.ts");

  // 새 대화: 같은 파일을 보고 있어도 다시 제안 (이전 대화에서 고른 것이 따라가지 않음)
  await chat.getByRole("button", { name: "새 대화", exact: true }).first().click();
  await expect(messages).toHaveCount(0, { timeout: 10_000 });
  await expect(card).toHaveAttribute("data-enabled", "false");
  await expect(card).toContainText("눌러서 함께 보내기");
});

// 선택 코드 추가 (백로그 3): 에디터에서 고르고 ⌘L → 선택 카드(이름 + 줄 범위), 미리보기는 실제 줄 번호
test("선택 코드: ⌘L로 첨부하고 카드에 줄 범위, 말풍선엔 코드 펜스가 원문으로 찍히지 않음", async ({ app, window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const tree = window.getByRole("tree");
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /greet\.ts/ }).click();

  const editor = window.locator(".monaco-editor").first();
  await expect(editor).toContainText("greet", { timeout: 15_000 });
  await editor.locator(".view-lines").click();
  await window.keyboard.press("Meta+A");
  // 합성 키 입력은 메뉴 단축키를 거치지 않으므로 메뉴 항목을 직접 실행 (에디터 포커스는 유지)
  await runMenuCommand(app, "chat.focusComposer");

  const card = window.locator("[data-component=Composer] [data-component=AttachmentCard][data-kind=selection]");
  await expect(card).toContainText("greet.ts");
  await expect(card).toContainText(/1(–\d+)?줄/);
  await expect(input).toBeFocused();

  await input.fill("설명해줘");
  await input.press("Enter");
  const message = window.locator("[data-component=ChatPanel] [data-component=UserMessage]").last();
  await expect(message.locator("[data-component=MessageRow]")).toHaveText("설명해줘");
  // 같은 파일의 보고 있는 파일은 생략: 선택 카드 하나만
  const sent = message.locator("[data-component=SentAttachments] [data-component=AttachmentCard]");
  await expect(sent).toHaveCount(1);
  await expect(sent).toHaveAttribute("data-kind", "selection");

  await sent.getByRole("button").click();
  const preview = window.locator("[data-component=AttachmentPreview]");
  await expect(preview.locator("[data-component=CodeBlock]")).toContainText("export const greet");
  await window.keyboard.press("Escape");
});

// 클립보드 이미지 (목업 07-04): 클립보드가 주는 "image.png"는 "붙여넣은 이미지 N.png"로 구분, 읽기 프로그램에 알림, 같은 이미지는 다시 붙지 않음
test("스크린샷 붙여넣기: 순번 이름으로 구분하고 알리며, 같은 이미지는 한 번만", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const tiles = window.locator("[data-component=Composer] [data-component=AttachmentTile]");
  await pasteImages(input, ["image.png", "image.png"]);
  await expect(tiles).toHaveCount(2);
  await expect(tiles.nth(0)).toContainText("붙여넣은 이미지 1.png");
  await expect(tiles.nth(1)).toContainText("붙여넣은 이미지 2.png");
  // 64px 이름은 앞을 줄이고 순번·확장자는 남김 (끝을 자르면 "붙여넣은 …"만 남아 구분이 안 됨)
  await expect(tiles.nth(1).locator("[data-name-tail]")).toHaveText(" 2.png");
  await expect(tiles.nth(1).locator("[data-name-tail]")).toBeInViewport({ ratio: 1 });
  await expect(window.locator("[data-component=ModeAnnouncer]")).toHaveText("이미지 2개를 붙여넣었습니다");

  await pasteImages(input, ["image.png"], 5);
  await expect(tiles.nth(2)).toContainText("붙여넣은 이미지 3.png");
  // 첫 이미지를 다시 붙이면 새 칩 대신 기존 칩 강조
  await pasteImages(input, ["image.png"]);
  await expect(tiles.nth(0).locator("[data-attachment-flash]")).toHaveCount(1);
  await expect(tiles).toHaveCount(3);
});

// 목업 07-02: 첨부 칩 키보드 — 입력창 맨 앞 ←로 마지막 칩, ←→로 칩 사이, ⌫로 지우면 이웃 칩으로, 마지막 칩 →로 입력창, Space 미리보기
test("첨부 칩 키보드: 맨 앞 ←로 마지막 칩, ←→ 이동, ⌫로 지우면 이웃으로, →로 입력창, Space 미리보기", async ({
  window,
}) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const tiles = window.locator("[data-component=Composer] [data-component=AttachmentTile]");
  await pasteImages(input, ["a.png", "b.png", "c.png"]);
  await expect(tiles).toHaveCount(3);
  const open = (index: number) => tiles.nth(index).locator("button[data-attachment-open]");

  await input.fill("메모");
  // 글 안에서는 ←가 커서 이동 — 맨 앞에서만 칩으로
  await input.press("ArrowLeft");
  await expect(input).toBeFocused();
  await input.press("Home");
  await input.press("ArrowLeft");
  await expect(open(2)).toBeFocused();
  await window.keyboard.press("ArrowLeft");
  await expect(open(1)).toBeFocused();
  // ⌫: 지우고 앞 칩으로
  await window.keyboard.press("Backspace");
  await expect(tiles).toHaveCount(2);
  await expect(open(0)).toBeFocused();
  // Space: 미리보기 (버튼 기본 동작), 닫으면 그 칩으로
  await window.keyboard.press("Space");
  await expect(window.locator("[data-component=AttachmentPreview]")).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(window.locator("[data-component=AttachmentPreview]")).toHaveCount(0);
  await expect(open(0)).toBeFocused();
  // 마지막 칩에서 → 입력창 (쓰던 글 그대로)
  await window.keyboard.press("ArrowRight");
  await expect(open(1)).toBeFocused();
  await window.keyboard.press("ArrowRight");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("메모");
});

// 큰 붙여넣기 (4.5): 입력창을 덮지 않고 텍스트 첨부 카드, 미리보기에서 입력창으로 되돌림
test("큰 텍스트 붙여넣기: 텍스트 첨부 카드로 바뀌고 입력창에 펼칠 수 있음", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const log = Array.from({ length: 60 }, (_, index) => `line ${index + 1}`).join("\n");
  await input.evaluate((element, text) => {
    const data = new DataTransfer();
    data.setData("text/plain", text);
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, log);
  const card = window.locator("[data-component=Composer] [data-component=AttachmentCard][data-kind=pasted]");
  await expect(card).toContainText("붙여넣은 텍스트 · 60줄");
  await expect(input).toHaveValue("");

  await card.getByRole("button", { name: /미리보기/ }).click();
  await window.getByRole("button", { name: "입력창에 펼치기" }).click();
  await expect(card).toHaveCount(0);
  await expect(input).toHaveValue(log);
});

// 첨부가 많으면 트레이는 2줄까지만, 나머지는 +N (D1)
test("첨부 트레이: 2줄을 넘으면 +N으로 접고 누르면 펼침", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const names = Array.from({ length: 30 }, (_, index) => `shot-${index + 1}.png`);
  await pasteImages(input, names);
  const composer = window.locator("[data-component=Composer]");
  const more = composer.locator("[data-component=AttachmentMore]");
  await expect(more).toBeVisible();
  const tiles = composer.locator("[data-component=AttachmentTile]");
  const shown = await tiles.count();
  expect(shown).toBeLessThan(names.length);
  await expect(more).toHaveText(`+${names.length - shown}`);
  // 보이는 타일은 2줄 안
  const tops = new Set(
    await tiles.evaluateAll((elements) => elements.map((element) => (element as HTMLElement).offsetTop)),
  );
  expect(tops.size).toBeLessThanOrEqual(2);

  await more.getByRole("button").click();
  await expect(tiles).toHaveCount(names.length);
  await expect(composer).toContainText(`첨부 ${names.length}개`);
});

// 보고 있는 파일이 바이너리면 Claude가 읽을 수 없어 보내지 않음 (예전엔 "함께 보냄"이라 하고 @경로를 실제로 보냈음) — 이미지는 읽을 수 있어 보냄
test("보고 있는 파일: 바이너리는 보내지 않는다고 알리고 실제로도 빼며, 이미지는 함께 보냄", async ({
  window,
  projectDir,
}) => {
  await writeFile(join(projectDir, "data.bin"), Buffer.alloc(2048, 0));
  await writeFile(
    join(projectDir, "dot.png"),
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAE0lEQVR4nGN46uH7nwEEQAwQBgA8KgdshUXOrAAAAABJRU5ErkJggg==",
      "base64",
    ),
  );
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const tree = window.getByRole("tree", { name: "파일" });
  const active = window.locator("[data-component=ActiveFileCard]");

  await tree.getByRole("treeitem", { name: /dot\.png/ }).dblclick();
  await expect(active).toContainText("보고 있는 파일 · 눌러서 함께 보내기");
  await active.getByRole("button").click();
  await expect(active).toContainText("보고 있는 파일 · 함께 보냄");
  // 이미지는 실제로 함께 감 (보낸 말풍선 위 첨부) — 아래 바이너리 확인의 대조
  await input.fill("이 그림 봐 줘");
  await input.press("Enter");
  await expect(
    window.locator("[data-component=UserMessage]").last().locator("[data-component=SentAttachments]"),
  ).toContainText("dot.png", { timeout: 10_000 });

  await tree.getByRole("treeitem", { name: /data\.bin/ }).dblclick();
  await expect(active).toContainText("바이너리라 보내지 않음");
  await input.fill("이 파일 봐 줘");
  await input.press("Enter");
  // 보낸 말풍선에 첨부(data.bin)가 붙지 않음
  const sent = window.locator("[data-component=UserMessage]").last();
  await expect(sent).toContainText("이 파일 봐 줘", { timeout: 10_000 });
  await expect(sent.locator("[data-component=SentAttachments]")).toHaveCount(0);
});
