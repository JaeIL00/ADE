import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";

// 프로젝트 루트 기준 경로
const root = (...segments: string[]): string => resolve(import.meta.dirname, ...segments);

// 공유 코드 별칭 (package.json "imports"와 동일)
const sharedAlias = { "#shared": root("src/shared") };

export default defineConfig({
  // Main: ESM, 의존성은 외부화 (기본값)
  main: {
    resolve: { alias: sharedAlias },
    build: {
      rollupOptions: {
        input: { index: root("src/main/index.mts") },
      },
    },
  },

  // Preload: sandbox는 require 폴리필만 제공하므로 단일 CJS 파일로 번들 (4.1)
  preload: {
    resolve: { alias: sharedAlias },
    build: {
      externalizeDeps: false,
      // 입구(index·preview·pick-inject)마다 따로 단일 파일로 (여러 입구는 codeSplitting: false 불가)
      isolatedEntries: true,
      rollupOptions: {
        // preview: UI 모드 프리뷰 webview 전용 (main이 will-attach-webview에서 강제)
        // pick-inject: Electron 앱 프리뷰에 CDP로 넣는 선택 스크립트 (main이 문자열로 읽음, require 없음)
        input: {
          index: root("src/preload/index.mts"),
          preview: root("src/preload/preview.mts"),
          "pick-inject": root("src/preload/pick-inject.mts"),
        },
        output: {
          format: "cjs",
          entryFileNames: "[name].cjs",
          // 단일 파일 (Vite 8/rolldown: inlineDynamicImports 대신)
          codeSplitting: false,
        },
      },
    },
  },

  // Renderer: React + Tailwind v4
  renderer: {
    root: root("src/renderer"),
    resolve: { alias: sharedAlias },
    plugins: [react(), tailwindcss()],
    server: {
      // launch.json의 app-dev 포트와 일치
      port: 5183,
      strictPort: true,
      // 시스템 FSEvents 스트림이 고갈되면(EMFILE) 네이티브 감시가 조용히 실패하므로 폴링으로 전환
      watch: process.env["ADE_WATCH_POLLING"] === "1" ? { usePolling: true, interval: 300 } : {},
    },
    build: {
      // 첫 화면 3초 목표 (13장): electron-vite 기본값은 minify 끔
      minify: true,
      // 파일 아이콘(~1250개)은 data: URI로 JS에 넣지 않고 개별 파일로 내보냄
      assetsInlineLimit: (filePath) => (filePath.includes("material-icon-theme") ? false : undefined),
      rollupOptions: {
        input: { index: root("src/renderer/index.html") },
      },
    },
  },
});
