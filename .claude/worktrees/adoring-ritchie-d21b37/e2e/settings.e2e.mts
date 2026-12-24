import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ElectronApplication, Page } from "@playwright/test";
import { expect, openProject, runMenuCommand, test } from "./fixtures/app.mts";

// 앱 메뉴 "설정…" 클릭 (메뉴 accelerator는 합성 키로 발생하지 않음)
const openSettings = async (app: ElectronApplication): Promise<Page> => {
  const opened = app.waitForEvent("window");
  await app.evaluate(({ Menu }) => {
    const item = Menu.getApplicationMenu()
      ?.items.flatMap((menu) => menu.submenu?.items ?? [])
      .find((entry) => entry.label === "설정…");
    item?.click();
  });
  const settings = await opened;
  await settings.waitForLoadState("domcontentloaded");
  return settings;
};

test("⌘, 설정 창: 즉시 저장, 필드 오류, 이미 열려 있으면 새로 만들지 않음 (M5-04)", async ({
  app,
  window,
  userData,
}) => {
  await expect(window.locator("body")).toBeVisible();
  const settings = await openSettings(app);
  await expect(settings.locator("[data-component=SettingsWindow]")).toBeVisible();

  // 테마: 메인 창에도 즉시 반영
  await settings.getByRole("group", { name: "테마" }).getByRole("button", { name: "다크" }).click();
  await expect(window.locator("html")).toHaveAttribute("data-theme", "dark");

  // 새 대화 기본값: 전체 허용은 선택지에 없음
  await settings.getByRole("navigation", { name: "설정 항목" }).getByRole("button", { name: "새 대화 기본값" }).click();
  await settings.getByRole("combobox", { name: "권한 모드" }).click();
  await expect(settings.getByRole("option", { name: "편집 자동 승인" })).toBeVisible();
  await expect(settings.getByRole("option", { name: "전체 허용" })).toHaveCount(0);
  await settings.getByRole("option", { name: "Plan" }).click();

  // Git · PR: 잘못된 도메인은 저장하지 않고 줄 번호와 함께 오류
  await settings.getByRole("navigation", { name: "설정 항목" }).getByRole("button", { name: "Git · PR" }).click();
  const domains = settings.getByRole("textbox", { name: "Gitea 도메인" });
  await domains.fill("git.acme.io\nhttps://bad/path");
  await domains.blur();
  await expect(settings.getByRole("alert")).toContainText("2번째 줄: 도메인 형식이 아닙니다");
  await domains.fill("git.acme.io\ncode.corp:3000");
  await domains.blur();
  await expect(settings.getByRole("alert")).toHaveCount(0);

  const config = JSON.parse(await readFile(join(userData, "config.json"), "utf8")) as {
    appearance: { theme: string };
    defaults: { permissionMode: string };
    gitea: { domains: string[] };
  };
  expect(config.appearance.theme).toBe("dark");
  expect(config.defaults.permissionMode).toBe("plan");
  expect(config.gitea.domains).toEqual(["git.acme.io", "code.corp:3000"]);

  // 다시 열면 기존 창을 앞으로 (창 수 그대로)
  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()
      ?.items.flatMap((menu) => menu.submenu?.items ?? [])
      .find((entry) => entry.label === "설정…")
      ?.click(),
  );
  expect(app.windows()).toHaveLength(2);
});

test("액티비티 바 톱니: 설정 창 열기, 다시 누르면 기존 창을 앞으로", async ({ app, window }) => {
  await openProject(window);
  const settingsButton = window.getByRole("navigation", { name: "액티비티" }).getByRole("button", { name: "설정" });
  const opened = app.waitForEvent("window");
  await settingsButton.click();
  const settings = await opened;
  await expect(settings.locator("[data-component=SettingsWindow]")).toBeVisible();

  await settingsButton.click();
  await expect.poll(() => app.windows().length).toBe(2);
});

test("설정 > Claude Code 모델 목록: 끈 모델은 대화 모델 메뉴에서 빠짐", async ({ app, window, userData }) => {
  await openProject(window);
  const bar = window.locator("[data-component=ConfigBar]");
  await expect(bar.getByRole("button", { name: "모델: Opus 5.5" })).toBeVisible({ timeout: 10_000 });

  const settings = await openSettings(app);
  await settings.getByRole("navigation", { name: "설정 항목" }).getByRole("button", { name: "Claude Code" }).click();
  await settings.getByRole("switch", { name: "Sonnet 5 표시" }).click();

  // 메인 창 메뉴에 즉시 반영, 나머지는 그대로
  await bar.getByRole("button", { name: /^모델:/ }).click();
  await expect(window.getByRole("menuitemradio", { name: /^Haiku 4\.5/ })).toBeVisible();
  await expect(window.getByRole("menuitemradio", { name: /^Sonnet 5/ })).toHaveCount(0);

  const config = JSON.parse(await readFile(join(userData, "config.json"), "utf8")) as { hiddenModels: string[] };
  expect(config.hiddenModels).toEqual(["sonnet"]);
});

test("설정 창에서 ⌘W·⇧⌘W는 설정 창만 닫음 (메인 창의 탭·창은 그대로)", async ({ app, window }) => {
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /README/ }).dblclick();
  await expect(window.getByRole("tab", { name: /README\.md/ })).toBeVisible({ timeout: 15_000 });
  // 메뉴를 설정 창에서 누른 것처럼 (대상 창 = 설정 창)
  const closeFromSettings = async (id: string): Promise<void> => {
    const settings = await openSettings(app);
    expect(app.windows()).toHaveLength(2);
    await app.evaluate(
      ({ BrowserWindow, Menu }, { itemId, url }) => {
        const target = BrowserWindow.getAllWindows().find((win) => win.webContents.getURL() === url);
        Menu.getApplicationMenu()?.getMenuItemById(itemId)?.click(undefined, target);
      },
      { itemId: id, url: settings.url() },
    );
    await expect.poll(() => app.windows().length).toBe(1);
    await expect(window.getByRole("tab", { name: /README\.md/ })).toBeVisible();
  };
  await closeFromSettings("file.closeTab");
  await closeFromSettings("window.close");
});

test("설정 창에서 누른 메인 창 명령(⌘K)은 메인 창을 앞으로 가져와 실행 (설정 창 뒤에서 몰래 일어나지 않게)", async ({
  app,
  window,
}) => {
  await openProject(window);
  const mainUrl = window.url();
  const settings = await openSettings(app);
  // 투명 모드에선 앞으로 가져오기가 showInactive로 일어나므로 그 호출을 기록
  await app.evaluate(({ BrowserWindow }, url) => {
    const main = BrowserWindow.getAllWindows().find((win) => win.webContents.getURL() === url);
    const original = main?.showInactive.bind(main);
    main &&
      (main.showInactive = () => {
        (globalThis as { revealed?: boolean }).revealed = true;
        original?.();
      });
  }, mainUrl);
  await app.evaluate(({ BrowserWindow, Menu }, url) => {
    const target = BrowserWindow.getAllWindows().find((win) => win.webContents.getURL() === url);
    Menu.getApplicationMenu()?.getMenuItemById("palette.open")?.click(undefined, target);
  }, settings.url());
  await expect(window.locator("[data-component=CommandPalette]")).toBeVisible();
  expect(await app.evaluate(() => (globalThis as { revealed?: boolean }).revealed)).toBe(true);
});

test("설정 > 일반 > 알림: 종류별로 끄면 설정에 저장 (HIG: 알림을 사용자가 조절)", async ({ app, window, userData }) => {
  await openProject(window);
  const settings = await openSettings(app);
  const done = settings.getByRole("switch", { name: "응답이 끝났을 때 알림" });
  await expect(done).toBeChecked();
  await expect(settings.getByRole("switch", { name: "승인·질문을 기다릴 때 알림" })).toBeChecked();
  await done.click();
  await expect(done).not.toBeChecked();
  await expect
    .poll(async () => JSON.parse(await readFile(join(userData, "config.json"), "utf8")).notifications)
    .toEqual({ approval: true, done: false });
});

test("설정 > 일반 > 화면 크기: 고르면 모든 창 배율, 이어서 ⌘+는 그 값에서 한 단계", async ({ app, window }) => {
  await openProject(window);
  const settings = await openSettings(app);
  const size = settings.getByRole("group", { name: "화면 크기" });
  await size.getByRole("button", { name: "125%" }).click();
  const zoomOf = () =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((win) => win.webContents.getZoomFactor()));
  await expect.poll(zoomOf).toEqual([1.25, 1.25]);
  await runMenuCommand(app, "view.zoomIn");
  await expect.poll(zoomOf).toEqual([1.5, 1.5]);
  await runMenuCommand(app, "view.zoomReset");
  await expect.poll(zoomOf).toEqual([1, 1]);
});

// 사용량 경고 기준: 한 줄에 숫자 하나 쓰는 목록 대신 주의·위험 두 칸, 순서가 뒤집히면 저장하지 않음
test("사용량 경고 기준은 주의·위험 두 칸, 위험이 주의보다 작으면 이유를 보이고 저장하지 않음", async ({
  app,
  window,
  userData,
}) => {
  await expect(window.locator("body")).toBeVisible();
  const settings = await openSettings(app);
  await settings.getByRole("navigation", { name: "설정 항목" }).getByRole("button", { name: "사용량" }).click();
  const warn = settings.getByRole("spinbutton", { name: "주의 기준" });
  const danger = settings.getByRole("spinbutton", { name: "위험 기준" });
  await expect(warn).toHaveValue("80");
  await expect(danger).toHaveValue("95");
  await expect(settings.getByRole("textbox", { name: "사용률 경고 기준" })).toHaveCount(0);

  await danger.fill("70");
  await danger.press("Enter");
  await expect(settings.getByRole("alert")).toHaveText("위험 기준은 주의 기준보다 커야 합니다.");

  await danger.fill("90");
  await danger.press("Enter");
  await expect(settings.getByRole("alert")).toHaveCount(0);
  await expect
    .poll(async () => {
      const config = JSON.parse(await readFile(join(userData, "config.json"), "utf8").catch(() => "{}")) as {
        usage?: { thresholds: number[] };
      };
      return config.usage?.thresholds;
    })
    .toEqual([80, 90]);
});

// 목업 12-06: 사용량 알림 방식(자동·앱 안만·끄기)과 모델 전환 제안을 끌 수 있고, 메인 창이 바로 따름
test("사용량 알림 방식·모델 전환 제안 설정: 끄면 메인 창이 알리지도 권하지도 않음", async ({
  app,
  window,
  userData,
}) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const settings = await openSettings(app);
  await settings.getByRole("navigation", { name: "설정 항목" }).getByRole("button", { name: "사용량" }).click();
  const notify = settings.getByRole("group", { name: "사용량 알림 방식" });
  await expect(notify.getByRole("button", { name: "자동" })).toHaveAttribute("aria-pressed", "true");
  await notify.getByRole("button", { name: "끄기" }).click();
  await expect(settings.getByText("알리지 않습니다. 상태 바 색과 한도 도달 배너는 그대로 보입니다.")).toBeVisible();
  const suggest = settings.getByRole("switch", { name: "위험 기준에서 모델 전환 제안" });
  await expect(suggest).toBeChecked();
  await suggest.click();
  // 기준 칸 값은 그대로 (사용량 설정을 통째로 덮지 않음)
  await expect
    .poll(async () => JSON.parse(await readFile(join(userData, "config.json"), "utf8").catch(() => "{}")).usage)
    .toEqual({ thresholds: [80, 95], notify: "off", suggestSwitch: false });
  await settings.close();

  // 메인 창: 위험 기준을 넘어도 토스트·전환 제안 없음, 상태 바 색은 그대로
  await input.fill("사용량 위험");
  await input.press("Enter");
  await expect(window.locator("[data-component=UsageStatusItem]")).toContainText("96%", { timeout: 10_000 });
  await expect(window.getByRole("button", { name: "중단" })).toHaveCount(0);
  await expect(window.locator("[data-component=ModelSwitchNotice]")).toHaveCount(0);
  await expect(window.getByText("한도의 95%를 사용했습니다", { exact: false })).toHaveCount(0);
});

// 맥락 전용 단축키도 설정 › 단축키에서 찾을 수 있게 (대화에서 찾기 ⌘F는 메뉴에 없음)
test("설정 › 단축키에 맥락 전용 키(대화에서 찾기 ⌘F·탐색기 파일 동작)가 있다", async ({ app, window }) => {
  await expect(window.locator("body")).toBeVisible();
  const settings = await openSettings(app);
  await settings.getByRole("navigation", { name: "설정 항목" }).getByRole("button", { name: "단축키" }).click();
  const group = settings.getByRole("region", { name: "대화", exact: true });
  await expect(group).toContainText("대화에서 찾기");
  await expect(group).toContainText("⌘F");
  // 탐색기 파일 동작도 (우클릭 메뉴에만 보이던 키)
  const explorer = settings.getByRole("region", { name: "탐색기" });
  await expect(explorer).toContainText("이름 변경");
  await expect(explorer).toContainText("휴지통으로 이동");
  await expect(explorer).toContainText("탐색기에서");
  // 닫을 때까지 남는 오류 알림에 키보드로 가는 길 (라이브러리 기본 키 F6, 어디에도 적혀 있지 않았음)
  const appGroup = settings.getByRole("region", { name: "앱" });
  await expect(appGroup).toContainText("알림으로 이동 · Esc로 닫기");
  await expect(appGroup).toContainText("F6");
});

// 37개 단축키를 스크롤로만 찾던 목록에 검색 (VS Code 키보드 단축키·macOS 설정 관례): 이름·키 기호·영어 키 이름
test("설정 › 단축키를 이름이나 키(⌘K, cmd+k)로 검색하고, 없으면 그렇다고 말함", async ({ app, window }) => {
  await expect(window.locator("body")).toBeVisible();
  const settings = await openSettings(app);
  await settings.getByRole("navigation", { name: "설정 항목" }).getByRole("button", { name: "단축키" }).click();
  const search = settings.getByRole("searchbox", { name: "단축키 검색" });
  await expect(settings.getByRole("region", { name: "파일" })).toBeVisible();

  await search.fill("cmd+k");
  await expect(settings.getByText("명령 팔레트", { exact: true })).toBeVisible();
  await expect(settings.getByRole("region", { name: "파일" })).toHaveCount(0);

  await search.fill("커밋");
  await expect(settings.getByRole("region", { name: "Git" })).toContainText("커밋");
  await expect(settings.getByText("명령 팔레트", { exact: true })).toHaveCount(0);

  await search.fill("없는단축키");
  await expect(settings.getByRole("status")).toHaveText("‘없는단축키’에 맞는 단축키가 없습니다.");

  await search.fill("");
  await expect(settings.getByRole("region", { name: "파일" })).toBeVisible();
  await expect(settings.getByRole("region", { name: "앱" })).toBeVisible();
});

// 재질 강도 선택지를 화면의 다른 선택지처럼 한국어로, 결과를 말하는 이름 (Clear·Standard·Tinted 영어가 남아 있었음)
test("설정 › 일반 재질 강도는 투명·기본·불투명, 불투명을 고르면 창 재질이 바뀜", async ({ app, window }) => {
  await expect(window.locator("body")).toBeVisible();
  const settings = await openSettings(app);
  const material = settings.getByRole("group", { name: "재질 강도" });
  await expect(material.getByRole("button")).toHaveText(["투명", "기본", "불투명"]);
  await expect(settings.getByText("시스템 '투명도 줄이기'가 켜지면 불투명으로 고정됩니다.")).toBeVisible();
  await material.getByRole("button", { name: "불투명" }).click();
  await expect(window.locator("html")).toHaveAttribute("data-material", "tinted");
});

// 목업 12-07 (WS-03·04): 신뢰한 프로젝트를 확인·해제(행에서 되돌리기)하고, 기억된 대화 설정을 지움
test("설정 › 프로젝트: 신뢰 해제와 되돌리기, 기억된 대화 설정 지우기", async ({ app, window, userData }) => {
  await expect(window.locator("body")).toBeVisible();
  const settings = await openSettings(app);
  // 신뢰 시트를 통과한 프로젝트·대화 설정이 기억된 프로젝트를 만듦 (열기 흐름과 같은 project.update)
  await settings.evaluate(async () => {
    const ade = (window as unknown as { ade: { invoke: (cmd: string, input: unknown) => Promise<unknown> } }).ade;
    await ade.invoke("project.update", { root: "/Users/me/hooked-app", patch: { trusted: true, trustHash: "h1" } });
    await ade.invoke("project.update", {
      root: "/Users/me/api",
      patch: { lastChat: { model: "opus", effort: "high", thinking: true, permissionMode: "acceptEdits" } },
    });
  });
  await settings.getByRole("navigation", { name: "설정 항목" }).getByRole("button", { name: "프로젝트" }).click();
  const trustedGroup = settings.getByRole("region", { name: "신뢰한 프로젝트" });
  const row = trustedGroup.locator("[data-component=ProjectRow]").filter({ hasText: "hooked-app" });
  await expect(row).toContainText("/Users/me/hooked-app");
  // 날짜는 앱 공통 표기 (DS 13.3): 올해면 "10월 19일" (예전엔 로케일 기본 "2026. 10. 19.")
  await expect(row).toContainText(/\d{1,2}월 \d{1,2}일에 신뢰함/);

  await row.getByRole("button", { name: "신뢰 해제" }).click();
  await expect(row).toContainText("신뢰를 해제했습니다");
  const config = async () =>
    JSON.parse(await readFile(join(userData, "config.json"), "utf8")) as {
      projects: Record<string, { trusted: boolean }>;
    };
  await expect.poll(async () => (await config()).projects["/Users/me/hooked-app"]?.trusted).toBe(false);
  await row.getByRole("button", { name: "되돌리기" }).click();
  await expect(row.getByRole("button", { name: "신뢰 해제" })).toBeVisible();
  await expect.poll(async () => (await config()).projects["/Users/me/hooked-app"]?.trusted).toBe(true);

  const remembered = settings.getByRole("region", { name: "기억된 대화 설정" });
  const api = remembered.locator("[data-component=ProjectRow]").filter({ hasText: "api" });
  await expect(api).toContainText("opus · high · 편집 자동 승인");
  await api.getByRole("button", { name: "지우기" }).click();
  await expect(api).toHaveCount(0);
});

// 목업 12-12: 보호 브랜치는 목록 — main·master 잠금 행, 추가는 ⏎, 중복은 이유, 행마다 보호 해제
test("설정 › Git · PR 보호 브랜치: 기본 보호 표시, ⏎로 추가, 중복은 이미 보호 중, 보호 해제", async ({
  app,
  window,
  userData,
}) => {
  await openProject(window);
  const settings = await openSettings(app);
  await settings.getByRole("navigation", { name: "설정 항목" }).getByRole("button", { name: "Git · PR" }).click();
  const list = settings.getByRole("list", { name: "보호 브랜치" });
  await expect(list.getByRole("listitem")).toHaveText([/main.*기본 보호/, /master.*기본 보호/]);
  await expect(list.getByRole("button", { name: /보호 해제/ })).toHaveCount(0);

  const input = settings.getByRole("textbox", { name: "보호할 브랜치 추가" });
  await input.fill("develop");
  await input.press("Enter");
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await expect(input).toHaveValue("");
  const saved = async (): Promise<string[]> =>
    (JSON.parse(await readFile(join(userData, "config.json"), "utf8")) as { git: { protectedBranches: string[] } }).git
      .protectedBranches;
  await expect.poll(saved).toEqual(["develop"]);

  await input.fill("main");
  await input.press("Enter");
  await expect(settings.getByRole("alert")).toHaveText("이미 보호 중입니다.");
  await expect(list.getByRole("listitem")).toHaveCount(3);

  await list.getByRole("listitem").filter({ hasText: "develop" }).hover();
  await list.getByRole("button", { name: "develop 보호 해제" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect.poll(saved).toEqual([]);
});

// 목업 12-04: 기본 모델이 지원하지 않는 effort는 고를 수 없고, 모델을 바꿔 범위를 벗어나면 가장 가까운 하위 단계로 낮추며 이유를 그 행에
test("설정 › 새 대화 기본값: effort는 모델이 지원하는 단계만, 모델을 바꾸면 낮추고 이유를 알림", async ({
  app,
  window,
  userData,
}) => {
  // 메인 창이 SDK 모델 목록을 받아 설정에 기억해야 설정 창이 모델별 범위를 앎
  await openProject(window);
  await expect(window.locator("[data-component=ConfigBar]").getByRole("button", { name: /^모델:/ })).toBeVisible({
    timeout: 10_000,
  });
  const settings = await openSettings(app);
  await settings.getByRole("navigation", { name: "설정 항목" }).getByRole("button", { name: "새 대화 기본값" }).click();
  const effort = settings.getByRole("group", { name: "effort" });
  await effort.getByRole("button", { name: "max", exact: true }).click();
  await expect(effort.getByRole("button", { name: "max", exact: true })).toHaveAttribute("aria-pressed", "true");

  // Sonnet(가짜 목록: low·medium·high) → max는 high로, xhigh·max는 비활성, 이유는 행 안내
  await settings.getByRole("combobox", { name: "모델" }).click();
  await settings.getByRole("option", { name: /^Sonnet/ }).click();
  await expect(effort.getByRole("button", { name: "high", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(effort.getByRole("button", { name: "max", exact: true })).toBeDisabled();
  await expect(effort.getByRole("button", { name: "xhigh", exact: true })).toBeDisabled();
  await expect(settings.getByText("새 모델이 지원하지 않는 단계라 낮췄습니다 (max → high).")).toBeVisible();
  await expect
    .poll(
      async () =>
        (JSON.parse(await readFile(join(userData, "config.json"), "utf8")) as { defaults: { effort: string } }).defaults
          .effort,
    )
    .toBe("high");

  // Haiku는 effort를 쓰지 않음: 모두 비활성 + 이유
  await settings.getByRole("combobox", { name: "모델" }).click();
  await settings.getByRole("option", { name: /^Haiku/ }).click();
  await expect(effort.getByRole("button", { name: "low", exact: true })).toBeDisabled();
  await expect(settings.getByText("이 모델은 effort를 쓰지 않습니다.")).toBeVisible();
});

// 목업 12-05: Git 패널 커밋 방식 메뉴에만 있던 Co-Authored-By·기본 동작을 설정에서도 (설정을 찾는 곳에 같은 값)
test("설정 › 커밋 메시지: Co-Authored-By 줄 미리보기와 켜기, 커밋 버튼 기본 동작", async ({
  app,
  window,
  userData,
}) => {
  await expect(window.locator("body")).toBeVisible();
  const settings = await openSettings(app);
  await settings.getByRole("navigation", { name: "설정 항목" }).getByRole("button", { name: "커밋 메시지" }).click();
  await expect(settings.locator("[data-component=CoAuthorPreview]")).toHaveText(
    "Co-Authored-By: Claude <noreply@anthropic.com>",
  );
  await settings.getByRole("switch", { name: "Co-Authored-By 줄 추가" }).click();
  await settings
    .getByRole("group", { name: "커밋 버튼 기본 동작" })
    .getByRole("button", { name: "커밋 & 푸시", exact: true })
    .click();
  const commit = async () =>
    (
      JSON.parse(await readFile(join(userData, "config.json"), "utf8")) as {
        commitMessage: { coAuthor: boolean; defaultAction: string };
      }
    ).commitMessage;
  await expect.poll(commit).toMatchObject({ coAuthor: true, defaultAction: "commitPush" });
});
