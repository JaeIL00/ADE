import { resolve } from "node:path";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

const MODULE_PATH_SUFFIX = "?modulePath";

// electron-vite의 `?modulePath` import(Host 진입 경로)를 테스트에서 경로 문자열로 대체
const modulePathStub = (): Plugin => ({
  name: "module-path-stub",
  enforce: "pre",
  resolveId: (id) => (id.endsWith(MODULE_PATH_SUFFIX) ? `\0${id}` : null),
  load: (id) =>
    id.startsWith("\0") && id.endsWith(MODULE_PATH_SUFFIX)
      ? `export default ${JSON.stringify(id.slice(1, -MODULE_PATH_SUFFIX.length))};`
      : null,
});

// 순수 함수 단위 테스트 (ELECTRON_ARCHITECTURE 14.1)
export default defineConfig({
  plugins: [modulePathStub()],
  resolve: {
    alias: { "#shared": resolve(import.meta.dirname, "src/shared") },
  },
  test: {
    include: ["src/**/*.test.{mts,tsx}"],
    environment: "node",
    // 테스트가 만드는 임시 저장소마다 fsmonitor 데몬이 남지 않게 (사용자 전역 core.fsmonitor=true 대비)
    env: { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.fsmonitor", GIT_CONFIG_VALUE_0: "false" },
    // npm run test:coverage (verify에는 넣지 않음): 하한선 아래로 떨어지면 실패
    coverage: {
      provider: "v8",
      include: ["src/**/*.{mts,tsx}"],
      exclude: ["src/**/*.test.{mts,tsx}", "src/**/__fixtures__/**", "src/**/fake/**", "src/**/*.d.mts"],
      reporter: ["text-summary", "html"],
      reportsDirectory: "coverage",
      // 2026-09-30 측정값(구문 50.2·분기 47.0·함수 45.5·줄 50.5%)보다 약 2%p 낮게: 테스트가 줄면 실패
      thresholds: { statements: 48, branches: 45, functions: 43, lines: 48 },
    },
  },
});
