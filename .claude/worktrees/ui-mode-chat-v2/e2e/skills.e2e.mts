import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { claudeConfigDir, expect, fillScreen, openProject, test } from "./fixtures/app.mts";

// 스킬 팔레트: / 입력 → 목록·출처, 키보드 선택, 인자 안내, 터미널 전용 제외 (M3-05, SK-01~04)
test("/ 를 입력하면 스킬 팔레트, ↓⏎로 선택하면 /이름 삽입과 인자 안내", async ({ window, userData }) => {
  const config = claudeConfigDir(userData);
  await mkdir(join(config, "skills", "deploy"), { recursive: true });
  await writeFile(
    join(config, "skills", "deploy", "SKILL.md"),
    "---\nname: deploy\ndescription: 스테이징 배포 체크리스트를 실행하고 결과를 요약합니다. 마이그레이션, 환경 변수, 헬스 체크, 롤백 계획까지 순서대로 확인하며 실패한 단계는 원인과 다음 조치를 함께 보고합니다. 끝\n---\n",
  );
  await mkdir(join(config, "commands"), { recursive: true });
  await writeFile(
    join(config, "commands", "fix-issue.md"),
    "---\ndescription: 이슈 고치기\nargument-hint: <이슈 번호>\n---\n",
  );
  await writeFile(join(config, "commands", "login.md"), "---\ndescription: 터미널 전용\n---\n");

  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("/");
  const palette = window.getByRole("listbox", { name: "명령" });
  // 검색어가 없으면 출처별 섹션 (UX 2)
  const deploy = palette.getByRole("group", { name: "사용자" }).getByRole("option", { name: /\/deploy/ });
  // 목록 행에는 이름만, 설명은 선택한 항목만 아래 상세 영역에
  await expect(deploy).not.toContainText("스테이징 배포");
  await expect(window.locator("[data-component=TriggerMenuDetail]")).toContainText("스테이징 배포");
  await expect(palette.getByRole("option", { name: /\/fix-issue/ })).toBeVisible();
  await expect(palette.getByRole("option", { name: /\/login/ })).toHaveCount(0);

  // 설명은 검색하지 않음
  await input.fill("/스테이징");
  await expect(palette).toBeHidden();

  await input.fill("/fi");
  await expect(palette.getByRole("option")).toHaveCount(1);
  // 검색 중: 섹션 대신 출처 배지, 일치 글자 강조
  await expect(palette.getByRole("group")).toHaveCount(0);
  await expect(palette.getByRole("option").locator("mark").first()).toHaveText("fi");
  await expect(input).toHaveAttribute("aria-activedescendant", "skill-palette-option-0");
  await input.press("Enter");
  await expect(input).toHaveValue("/fix-issue ");
  await expect(palette).toBeHidden();
  await expect(window.locator("[data-component=SkillArgHint]")).toHaveText("인자: <이슈 번호>");

  // Esc로 닫으면 같은 입력에서는 다시 열리지 않음
  await input.fill("/de");
  await expect(palette).toBeVisible();
  await input.press("Escape");
  await expect(palette).toBeHidden();
});

// 글 중간 / (@ 멘션과 같은 규칙): 공백 뒤 / 로도 목록, 고르면 그 자리에 "/이름 ", 앱 명령은 빼고 경로는 방해하지 않음
test("글 중간에 / 를 쳐도 스킬 목록, 고르면 그 자리에 삽입", async ({ window, userData }) => {
  const config = claudeConfigDir(userData);
  await mkdir(join(config, "commands"), { recursive: true });
  await writeFile(
    join(config, "commands", "fix-issue.md"),
    "---\ndescription: 이슈 고치기\nargument-hint: <이슈 번호>\n---\n",
  );

  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const palette = window.getByRole("listbox", { name: "명령" });

  await input.fill("리뷰해줘 /");
  await expect(palette.getByRole("option", { name: /\/fix-issue/ })).toBeVisible();
  // 앱 명령은 맨 앞에서만
  await expect(palette.getByRole("option", { name: /\/clear/ })).toHaveCount(0);

  await input.fill("리뷰해줘 /fi");
  await expect(palette.getByRole("option")).toHaveCount(1);
  await input.press("Enter");
  await expect(input).toHaveValue("리뷰해줘 /fix-issue ");
  await expect(palette).toBeHidden();

  // 경로·맞는 것이 없는 / 는 안내도, ⏎ 막기도 없음
  await input.fill("로그는 /tmp/build.log 에");
  await expect(palette).toBeHidden();
  await expect(window.locator("[data-component=SkillPaletteEmpty]")).toHaveCount(0);
  await input.fill("a /zzz");
  await expect(window.locator("[data-component=SkillPaletteEmpty]")).toHaveCount(0);
  await input.press("Enter");
  await expect(window.getByText("받은 메시지: a /zzz").first()).toBeVisible({ timeout: 10_000 });
});

// @ 파일 멘션 (UX 4): 퍼지 검색 → ⏎로 "@경로 " 삽입, 이메일 형식은 열지 않음
test("@ 를 입력하면 파일 멘션 메뉴, ⏎로 @경로 삽입 후 전송", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const menu = window.getByRole("listbox", { name: "파일" });

  await input.fill("a@b");
  await expect(menu).toBeHidden();

  // 폴더도 고를 수 있고, 이름이 검색어와 같은 항목이 맨 위
  await input.fill("@src");
  await expect(menu.getByRole("option").first()).toContainText("src");
  await expect(menu.getByRole("option").first()).toContainText("폴더");

  await input.fill("이 파일 봐줘 @gre");
  await expect(menu.getByRole("option", { name: /greet\.ts/ })).toContainText("src");
  await expect(input).toHaveAttribute("aria-activedescendant", "file-mention-option-0");
  await input.press("Enter");
  await expect(input).toHaveValue("이 파일 봐줘 @src/greet.ts ");
  await expect(menu).toBeHidden();

  await input.press("Enter");
  await expect(window.locator("[data-component=Markdown]").last()).toHaveText(
    "받은 메시지: 이 파일 봐줘 @src/greet.ts",
    {
      timeout: 10_000,
    },
  );
});

// / 를 쳤는데 맞는 명령이 없으면 아무것도 안 떠 명령이 없는 줄 알았음 → 왜 없는지 한 줄 (기본 명령은 세션이 시작돼야 알 수 있어 지어내지 않음)
test("명령 팔레트가 비면: 첫 메시지 전엔 언제 불러오는지, 세션 뒤엔 맞는 명령 없음, Esc로 닫힘", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const empty = window.locator("[data-component=SkillPaletteEmpty]");
  // 첫 메시지 전에는 앱 명령만 — 나머지가 언제 오는지 목록 아래 한 줄
  await input.fill("/");
  const footer = window.locator("[data-component=TriggerMenuFooter]");
  await expect(footer).toHaveText("다른 명령은 첫 메시지를 보내면 Claude Code에서 불러옵니다.");
  await input.press("Escape");
  await expect(footer).toHaveCount(0);
  await input.fill("/zz");
  await expect(empty).toContainText("첫 메시지를 보내면");
  await input.press("Escape");
  await expect(empty).toHaveCount(0);

  await input.fill("안녕");
  await input.press("Enter");
  await expect(window.locator("[data-component=AssistantTurn] [data-component=Markdown]").last()).toHaveText(
    "받은 메시지: 안녕",
    { timeout: 10_000 },
  );
  await input.fill("/없는명령zz");
  await expect(empty).toContainText("‘/없는명령zz’에 맞는 명령이 없습니다.");
});

// 목업 07-06b: 맞는 명령이 없다고 알리는 중의 ⏎는 보내지 않음 — 오타 명령이 Claude에게 글로 가지 않게, Esc로 닫으면 글로
test("맞는 명령이 없으면 ⏎로 보내지 않고 이유와 Esc 안내, Esc로 닫으면 글로 보낸다 (경로는 막지 않음)", async ({
  window,
}) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const empty = window.locator("[data-component=SkillPaletteEmpty]");
  const hint = empty.locator("[data-component=UnknownCommandHint]");
  const sent = window.locator("[data-component=UserMessage]");
  const reply = window.locator("[data-component=AssistantTurn] [data-component=Markdown]").last();

  // 세션 전에도 터미널 전용 명령은 막음 (보내도 실행되지 않음)
  await input.fill("/login");
  await expect(empty).toContainText("터미널 전용");
  await expect(hint).toHaveText("글로 보내려면 Esc로 닫으세요.");
  await input.press("Enter");
  await expect(input).toHaveValue("/login");
  await expect(sent).toHaveCount(0);

  // 세션 전 모르는 이름은 막지 않음 (기본 명령 목록을 아직 모름) — 첫 메시지로 세션 시작
  await input.fill("안녕");
  await input.press("Enter");
  await expect(reply).toHaveText("받은 메시지: 안녕", { timeout: 10_000 });

  // 세션 뒤 오타 명령: ⏎는 아무것도 하지 않고 입력이 그대로
  await input.fill("/없는명령zz");
  await expect(empty).toContainText("‘/없는명령zz’에 맞는 명령이 없습니다.");
  await expect(hint).toBeVisible();
  await input.press("Enter");
  await expect(input).toHaveValue("/없는명령zz");
  await expect(sent).toHaveCount(1);
  // Esc로 닫으면 글로 보냄
  await input.press("Escape");
  await expect(empty).toHaveCount(0);
  await input.press("Enter");
  await expect(reply).toHaveText("받은 메시지: /없는명령zz", { timeout: 10_000 });

  // 경로처럼 보이는 입력은 글로 (막지 않음)
  await input.fill("/tmp/build.log");
  await expect(hint).toHaveCount(0);
  await input.press("Enter");
  await expect(reply).toHaveText("받은 메시지: /tmp/build.log", { timeout: 10_000 });
});

// 앱 명령 (목업 14-12 "/permissions"): CLI 습관대로 쳐도 Claude에게 보내지 않고 앱 화면으로 — 권한 규칙 시트 · 대화 목록 · 새 대화
test("앱 명령: /permissions는 권한 규칙 시트, /resume은 대화 목록, /clear는 새 대화", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  // 팔레트에서 고르면 바로 실행 (인자 없음), 터미널 전용 안내 대신 "앱" 섹션
  await input.fill("/");
  const palette = window.getByRole("listbox", { name: "명령" });
  await palette
    .getByRole("group", { name: "앱" })
    .getByRole("option", { name: /\/permissions/ })
    .click();
  await expect(window.locator("[data-component=PermissionRulesSheet]")).toBeVisible();
  await window.getByRole("button", { name: "완료" }).click();
  // 시트가 열린 동안 바깥은 접근성 트리에서 숨으므로 닫은 뒤 확인
  await expect(input).toHaveValue("");

  // 다 치고 ⏎해도 실행 (보내지 않음)
  await input.fill("/resume");
  await input.press("Escape");
  await input.press("Enter");
  await expect(window.locator("[data-component=SessionsPanel]")).toBeVisible();
  await expect(window.locator("[data-component=UserMessage]")).toHaveCount(0);

  await input.fill("안녕");
  await input.press("Enter");
  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.locator("[data-component=Markdown]").last()).toHaveText("받은 메시지: 안녕", { timeout: 10_000 });
  await input.fill("/clear");
  await input.press("Escape");
  await input.press("Enter");
  await expect(chat.locator("[data-component=EmptyChat]")).toBeVisible();
  await expect(input).toHaveValue("");
});

// 목업 07-05: 터미널 전용 명령(/login·/doctor …)을 치면 "없음"이 아니라 쓰는 곳이 다르다고
test("터미널 전용 명령을 치면 '터미널 전용' 안내와 쓰는 곳", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("/logo");
  const hint = window.locator("[data-component=SkillPaletteEmpty] [data-component=TerminalOnlyCommands]");
  await expect(hint).toHaveText("터미널 전용: /logout — 하단 터미널에서 claude를 실행해 입력하세요.");
  await input.fill("/log");
  await expect(hint).toContainText("/login · /login-method · /logout");
});

// 작업 흐름 띠: 설치된 Matt Pocock 스킬만 단계 메뉴로, 고르면 /플러그인:스킬을 보내고 그 단계를 강조
test("작업 흐름 띠: 단계 메뉴에서 스킬을 고르면 입력창 커서 자리에 넣고 그 단계를 강조", async ({
  app,
  window,
  userData,
}) => {
  const config = claudeConfigDir(userData);
  const plugin = join(userData, "matt-plugin");
  await Promise.all(
    ["grill-me", "pr"].map(async (name) => {
      await mkdir(join(plugin, "skills", name), { recursive: true });
      await writeFile(join(plugin, "skills", name, "SKILL.md"), `---\nname: ${name}\ndescription: ${name} 설명\n---\n`);
    }),
  );
  await mkdir(join(config, "plugins"), { recursive: true });
  await writeFile(
    join(config, "plugins", "installed_plugins.json"),
    JSON.stringify({ plugins: { "mattpocock-skills@claude-plugins-official": [{ installPath: plugin }] } }),
  );

  await openProject(window);
  await fillScreen(app);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const flow = window.locator("[data-component=SkillFlowBand]");
  // 스킬이 있는 단계만, 설치 버튼 없음
  await expect(flow.getByRole("button")).toHaveText(["구상", "마무리"]);

  await flow.getByRole("button", { name: "구상" }).click();
  // 스킬마다 무엇을 하는지 한 줄
  await expect(window.getByRole("menuitem", { name: /grill-me/ })).toContainText("계획·설계를 질문 공세로 다듬기");
  // 보내지 않고 입력창 커서 자리에 "/이름 " (선택 영역은 대체)
  await input.fill("계획 지울글 다듬어줘");
  await input.evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(3, 6));
  await window.getByRole("menuitem", { name: /grill-me/ }).click();
  await expect(input).toHaveValue("계획 /mattpocock-skills:grill-me  다듬어줘");
  await expect(input).toBeFocused();
  await expect(window.locator("[data-component=UserMessage]")).toHaveCount(0);
  await expect(flow.getByRole("button", { name: "구상" })).toHaveAttribute("aria-current", "step");
  await expect(flow.getByRole("button", { name: "마무리" })).not.toHaveAttribute("aria-current", "step");
  await flow.getByRole("button", { name: "마무리" }).click();
  await window.screenshot({ path: join(import.meta.dirname, "..", "test-results", "qa", "skill-flow", "01-menu.png") });
});
