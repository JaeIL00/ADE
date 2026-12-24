import { execFileSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, launchApp, openProject, test } from "./fixtures/app.mts";

// git 호출 부하 (VS Code식 status 폭주 방지)
// A: 파일 이벤트가 쏟아져도 status는 동시 1개, 쉼을 두고 실행
// B: git 무시 폴더(node_modules·dist 등)의 변경은 감시에서 빠져 status를 부르지 않음

const REAL_GIT = execFileSync("/usr/bin/which", ["git"], { encoding: "utf8" }).trim();

const git = (cwd: string, ...args: string[]): string =>
  execFileSync(REAL_GIT, ["-c", "user.email=e2e@t", "-c", "user.name=e2e", ...args], { cwd, encoding: "utf8" });

// 호출마다 "시작 끝 하위명령"을 기록하는 git (status는 느린 저장소처럼 지연, 무시 폴더 조회는 status-ignored로 구분)
const shimScript = (log: string, statusDelaySec: number): string => `#!/bin/bash
now() { perl -MTime::HiRes=time -e 'printf "%.3f", time'; }
t0=$(now)
sub=""; skip=""
for a in "$@"; do
  if [ -n "$skip" ]; then skip=""; continue; fi
  case "$a" in -c) skip=1 ;; -*) ;; *) sub="$a"; break ;; esac
done
case " $* " in *" --ignored=matching "*) sub="status-ignored" ;; esac
[ "$sub" = "status" ] && sleep ${statusDelaySec}
"${REAL_GIT}" "$@"
rc=$?
echo "$t0 $(now) $sub" >> "${log}"
exit $rc
`;

type Call = { readonly start: number; readonly end: number; readonly sub: string };

const readCalls = async (log: string, from: number): Promise<readonly Call[]> =>
  (await readFile(log, "utf8").catch(() => ""))
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split(" "))
    .map(([start, end, sub]) => ({ start: Number(start), end: Number(end), sub: sub ?? "" }))
    .filter((call) => call.start >= from);

// 같은 시각에 겹쳐 실행된 최대 개수
const maxConcurrent = (calls: readonly Call[]): number =>
  calls
    .flatMap((call) => [
      [call.start, 1],
      [call.end, -1],
    ])
    .sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0) || (a[1] ?? 0) - (b[1] ?? 0))
    .reduce((acc, [, delta]) => ({ now: acc.now + (delta ?? 0), max: Math.max(acc.max, acc.now + (delta ?? 0)) }), {
      now: 0,
      max: 0,
    }).max;

const shim = test.extend<{ statusDelaySec: number; shimDir: string; gitLog: string }>({
  statusDelaySec: [0.5, { option: true }],
  shimDir: async ({}, use) => {
    const dir = await mkdtemp(join(tmpdir(), "ade-e2e-gitshim-"));
    await use(dir);
    await rm(dir, { recursive: true, force: true });
  },
  gitLog: async ({ shimDir, statusDelaySec }, use) => {
    const log = join(shimDir, "calls.log");
    await writeFile(join(shimDir, "git"), shimScript(log, statusDelaySec));
    await chmod(join(shimDir, "git"), 0o755);
    await use(log);
  },
  app: async ({ userData, shimDir, gitLog }, use, testInfo) => {
    void gitLog;
    const app = await launchApp(userData, testInfo.outputPath("main.log"), { ADE_E2E_BIN_DIR: shimDir });
    await use(app);
    await app.close();
  },
});

// 저장소 준비 → Git 패널 열기 → 초기 조회가 끝날 때까지 대기
const openRepo = async (window: Page, projectDir: string, gitignore: string): Promise<void> => {
  git(projectDir, "init", "-q", "-b", "main");
  await writeFile(join(projectDir, ".gitignore"), gitignore);
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "init");
  await openProject(window);
  await window.getByRole("button", { name: /^Git( \(변경 \d+개\))?$/ }).click();
  await expect(window.locator("[data-component=GitPanel]")).toBeVisible();
  await window.waitForTimeout(1_500);
};

// npm install·빌드 모사: 약 3초 동안 30ms마다 파일 20개
const burst = async (dir: string): Promise<void> => {
  await mkdir(dir, { recursive: true });
  await Array.from({ length: 100 }, (_, i) => i).reduce<Promise<void>>(async (prev, i) => {
    await prev;
    await Promise.all(Array.from({ length: 20 }, (_, j) => writeFile(join(dir, `f${i}-${j}.js`), "x")));
    await new Promise((resolve) => setTimeout(resolve, 30));
  }, Promise.resolve());
};

const statusCalls = async (log: string, from: number, sub = "status"): Promise<readonly Call[]> =>
  (await readCalls(log, from)).filter((call) => call.sub === sub);

shim(
  "A: 느린 저장소에서 추적 대상 폴더 파일 폭주: status 동시 1개·횟수 제한, 폭주 뒤 실제 변경은 표시",
  async ({ window, projectDir, gitLog }) => {
    await openRepo(window, projectDir, "node_modules\n");
    const from = Date.now() / 1000;
    // 무시되지 않은 생성물 폴더: 변경마다 status가 필요한 경우
    await burst(join(projectDir, "generated"));
    await writeFile(join(projectDir, "src", "greet.ts"), "export const x = 1;\n");

    await expect(window.getByRole("list", { name: "Changes" }).getByText("greet.ts")).toBeVisible({ timeout: 10_000 });
    await window.waitForTimeout(2_000);
    const statuses = await statusCalls(gitLog, from);
    // 실행 0.5초 + 쉼 max(300ms, 1초) → 약 3.5초 폭주에 3~4회, 여유 포함 6회 이하
    expect(maxConcurrent(statuses)).toBe(1);
    expect(statuses.length).toBeLessThanOrEqual(6);
  },
);

shim.describe("B: 무시 폴더", () => {
  shim.use({ statusDelaySec: 0 });

  shim("중첩 node_modules 폭주는 status를 부르지 않음", async ({ window, projectDir, gitLog }) => {
    await openRepo(window, projectDir, "node_modules\n");
    const from = Date.now() / 1000;
    await burst(join(projectDir, "frontend", "node_modules", "pkg"));
    await window.waitForTimeout(1_500);
    // 폴더 생성 자체(frontend/, node_modules/) 이벤트로 생길 수 있는 1~2회만 허용
    expect((await statusCalls(gitLog, from)).length).toBeLessThanOrEqual(2);
  });

  shim(
    "폭주 중 새로 생긴 무시 폴더(dist/)는 다시 조회해 감시에서 빼고, 폭주 뒤 실제 변경은 표시",
    async ({ window, projectDir, gitLog }) => {
      await openRepo(window, projectDir, "dist/\n");
      const from = Date.now() / 1000;
      await burst(join(projectDir, "dist"));
      await writeFile(join(projectDir, "src", "greet.ts"), "export const x = 1;\n");
      await expect(window.getByRole("list", { name: "Changes" }).getByText("greet.ts")).toBeVisible({
        timeout: 10_000,
      });
      await window.waitForTimeout(1_500);
      const statuses = await statusCalls(gitLog, from);
      const ignoredLookups = await statusCalls(gitLog, from, "status-ignored");
      // 무시 폴더로 알기 전 첫 묶음 몇 회 + greet.ts 1회 (A만 있으면 3초에 약 9회)
      expect(statuses.length).toBeLessThanOrEqual(4);
      // 폭주 중 무시 폴더 재조회는 2초 간격이 있어 최대 1~2회
      expect(ignoredLookups.length).toBeLessThanOrEqual(2);
    },
  );
});

shim.describe("C: 열린 파일 diff", () => {
  shim.use({ statusDelaySec: 0 });

  shim(
    "다른 파일이 바뀌면 열린 파일 diff를 다시 실행하지 않고, 그 파일이 바뀔 때만 실행",
    async ({ window, projectDir, gitLog }) => {
      await openRepo(window, projectDir, "node_modules\n");
      // 에디터에 greet.ts를 열어 거터 hunk 조회를 활성화
      await window.getByRole("button", { name: "탐색기", exact: true }).click();
      const tree = window.getByRole("tree", { name: "파일" });
      await tree.getByRole("treeitem", { name: /src/ }).click();
      await tree.getByRole("treeitem", { name: /greet\.ts/ }).click();
      await expect(window.locator(".monaco-editor").first()).toContainText("hello", { timeout: 15_000 });
      await window.waitForTimeout(1_000);

      const from = Date.now() / 1000;
      await burst(join(projectDir, "generated"));
      await window.waitForTimeout(1_500);
      expect(await statusCalls(gitLog, from, "diff")).toHaveLength(0);

      const edited = Date.now() / 1000;
      await writeFile(join(projectDir, "src", "greet.ts"), "export const greet = () => 'changed';\n");
      await expect.poll(async () => (await statusCalls(gitLog, edited, "diff")).length, { timeout: 5_000 }).toBe(1);
    },
  );
});

// stage·unstage는 인덱스만 바꿈: 작성자(blame)와 PR 조회는 다시 실행하지 않고, 커밋(HEAD 변경)에는 다시 실행 (감사 9·10번)
shim.describe("D: stage와 커밋", () => {
  shim.use({ statusDelaySec: 0 });

  shim("파일 10개를 차례로 stage해도 blame·PR 조회 0회, 커밋하면 다시 조회", async ({ window, projectDir, gitLog }) => {
    await openRepo(window, projectDir, "node_modules\n");
    // 에디터에 greet.ts를 열어 작성자 조회를 활성화한 뒤 Git 패널로 돌아옴 (PR 조회 활성)
    await window.getByRole("button", { name: "탐색기", exact: true }).click();
    const tree = window.getByRole("tree", { name: "파일" });
    await tree.getByRole("treeitem", { name: /src/ }).click();
    await tree.getByRole("treeitem", { name: /greet\.ts/ }).click();
    await expect(window.locator("[data-component=BlameStatusItem]")).toHaveText("e2e", { timeout: 15_000 });
    await window.getByRole("button", { name: /^Git( \(변경 \d+개\))?$/ }).click();
    await expect(window.locator("[data-component=GitPanel]")).toBeVisible();
    const names = Array.from({ length: 10 }, (_, index) => `staged-${index}.ts`);
    await Promise.all(names.map((name) => writeFile(join(projectDir, name), "export {};\n")));
    await expect(window.getByRole("list", { name: "Changes" }).getByText("staged-9.ts")).toBeVisible({
      timeout: 10_000,
    });
    await window.waitForTimeout(1_500);

    const from = Date.now() / 1000;
    await names.reduce<Promise<void>>(async (previous, name) => {
      await previous;
      git(projectDir, "add", name);
      await new Promise((resolve) => setTimeout(resolve, 150));
    }, Promise.resolve());
    await expect(window.getByRole("list", { name: "Staged" }).getByText("staged-9.ts")).toBeVisible({
      timeout: 10_000,
    });
    await window.waitForTimeout(1_500);
    expect(await statusCalls(gitLog, from, "blame")).toHaveLength(0);
    expect(await statusCalls(gitLog, from, "remote")).toHaveLength(0);

    // 커밋은 HEAD를 옮김: 작성자·PR이 달라질 수 있으므로 다시 조회해야 함
    const committed = Date.now() / 1000;
    git(projectDir, "commit", "-qm", "stage 10");
    await expect
      .poll(async () => (await statusCalls(gitLog, committed, "blame")).length, { timeout: 5_000 })
      .toBeGreaterThan(0);
    await expect
      .poll(async () => (await statusCalls(gitLog, committed, "remote")).length, { timeout: 5_000 })
      .toBeGreaterThan(0);
  });
});
