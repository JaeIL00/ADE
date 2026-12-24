import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base, expect } from "@playwright/test";
import { launchApp } from "../fixtures/app.mts";
import { recordPerf } from "./record.mts";

// 첫 화면 3초 이내 (PRD 8): 실행 → ready-to-show(Main 기록) → 시작 화면 표시
base("첫 화면: 실행 후 3초 안에 시작 화면 @perf", async ({}, testInfo) => {
  const userData = await mkdtemp(join(tmpdir(), "ade-perf-start-"));
  await writeFile(join(userData, "config.json"), JSON.stringify({ recentProjects: [] }));
  const log = testInfo.outputPath("main.log");
  process.env["ADE_TRACE"] = "1";
  const started = Date.now();
  const app = await launchApp(userData, log);
  const window = await app.firstWindow();
  await expect(window.locator("[data-component=WelcomeScreen]")).toBeVisible({ timeout: 10_000 });
  const visibleMs = Date.now() - started;
  await app.close();
  delete process.env["ADE_TRACE"];
  const trace = await readFile(log, "utf8");
  const readyToShow = Number(/\[trace\] (\d+)ms ready-to-show/.exec(trace)?.[1] ?? NaN);
  await recordPerf("startup", { readyToShowMs: readyToShow, welcomeVisibleMs: visibleMs });
  await rm(userData, { recursive: true, force: true });
  expect(visibleMs).toBeLessThan(3_000);
});
