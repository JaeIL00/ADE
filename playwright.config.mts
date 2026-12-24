import { defineConfig } from "@playwright/test";

// Electron E2E (ARCH 14.1): build:e2e 산출물(out/)로 실행, 패키징 전
export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.e2e.mts",
  // 앱 인스턴스를 테스트마다 띄우므로 병렬 수를 제한
  workers: 2,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  reporter: [["list"]],
  outputDir: "test-results",
  use: { trace: "retain-on-failure" },
});
