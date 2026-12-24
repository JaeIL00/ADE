import js from "@eslint/js";
import betterTailwind from "eslint-plugin-better-tailwindcss";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

// 명령형 반복문·function 선언·enum 금지 (ELECTRON_ARCHITECTURE 7.5)
const restrictedSyntax = [
  { selector: "ForStatement", message: "for 대신 고차 함수를 사용하세요." },
  { selector: "ForInStatement", message: "for...in 대신 Object.entries + 고차 함수를 사용하세요." },
  { selector: "ForOfStatement", message: "for...of 대신 고차 함수를 사용하세요." },
  { selector: "WhileStatement", message: "while 대신 고차 함수나 재귀를 사용하세요." },
  { selector: "DoWhileStatement", message: "do...while 대신 고차 함수나 재귀를 사용하세요." },
  { selector: "FunctionDeclaration", message: "function 선언 대신 화살표 함수를 사용하세요." },
  { selector: "FunctionExpression", message: "function 표현식 대신 화살표 함수를 사용하세요." },
  { selector: "TSEnumDeclaration", message: "enum 대신 as const 객체 + 유니온을 사용하세요." },
];

// SDK는 hosts/agent 안에서만 사용 (7.6)
const sdkRestriction = {
  group: ["@anthropic-ai/claude-agent-sdk", "@anthropic-ai/claude-agent-sdk/*"],
  message: "Agent SDK는 src/hosts/agent/ 안에서만 import합니다 (7.6).",
};

// Renderer에서 Node·Electron 직접 접근 금지
const nodeRestriction = {
  group: ["node:*", "electron", "electron/*"],
  message: "Renderer는 window.ade(preload)만 사용합니다.",
};

// features는 스타일 입힌 components/ui와 아이콘 사전만 사용 (9.2, 9.5)
const featureRestrictions = [
  { group: ["@base-ui/react", "@base-ui/react/*"], message: "features는 components/ui만 사용합니다 (9.2)." },
  { group: ["lucide-react"], message: "아이콘은 theme/icons.tsx의 Icon 컴포넌트를 사용합니다 (9.5)." },
];

export default defineConfig([
  globalIgnores([
    "out/**",
    "dist/**",
    "node_modules/**",
    "mockups/**",
    "resources/**",
    "test-results/**",
    "coverage/**",
    "e2e/fixtures/projects/**",
    // 버리는 스파이크 코드 (M0)
    "spikes/**",
    // ponytail 원본 그대로 옮긴 코드 (MIT, 우리 규칙을 적용하지 않음)
    "src/shared/vendor/**",
  ]),

  js.configs.recommended,
  tseslint.configs.strict,
  tseslint.configs.stylistic,

  // Playwright 픽스처는 의존 없는 픽스처에도 {} 구조 분해를 요구
  { files: ["e2e/**/*.mts"], rules: { "no-empty-pattern": "off" } },

  // e2e용 Electron 테스트 앱 (CommonJS main, 팀 규칙대로 단축 평가)
  {
    files: ["e2e/fixtures/**/*.cjs"],
    languageOptions: { sourceType: "commonjs", globals: globals.node },
    rules: {
      "@typescript-eslint/no-require-imports": "off",
      "@typescript-eslint/no-unused-expressions": ["error", { allowShortCircuit: true, allowTernary: true }],
    },
  },

  // 공통 코딩 규칙
  {
    files: ["**/*.{mts,tsx}"],
    rules: {
      "func-style": ["error", "expression"],
      "prefer-arrow-callback": "error",
      "no-restricted-syntax": ["error", ...restrictedSyntax],
      "no-restricted-imports": ["error", { patterns: [sdkRestriction] }],
      "@typescript-eslint/consistent-type-definitions": ["error", "type"],
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-explicit-any": "error",
      // if 대신 삼항·단축 평가 사용 (팀 규칙)
      "@typescript-eslint/no-unused-expressions": ["error", { allowShortCircuit: true, allowTernary: true }],
    },
  },

  // Node 계열 프로세스
  {
    files: ["src/main/**", "src/hosts/**", "src/preload/**", "*.config.mts"],
    languageOptions: { globals: globals.node },
  },

  // Agent Host는 SDK import 허용
  {
    files: ["src/hosts/agent/**"],
    rules: { "no-restricted-imports": "off" },
  },

  // Renderer: 브라우저 전역, React Hooks, Node 접근 금지
  {
    files: ["src/renderer/**/*.{mts,tsx}"],
    languageOptions: { globals: globals.browser },
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "no-restricted-imports": ["error", { patterns: [sdkRestriction, nodeRestriction] }],
    },
  },
  {
    files: ["src/renderer/features/**/*.{mts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [sdkRestriction, nodeRestriction, ...featureRestrictions] }],
    },
  },

  // 전역 Window 확장은 선언 병합이 필요해 interface 허용 (7.5)
  {
    files: ["src/renderer/env.d.mts"],
    rules: { "@typescript-eslint/consistent-type-definitions": "off" },
  },

  // Tailwind: 토큰 밖 클래스·임의 값·dark:·재질 직접 조합 금지 (8.8)
  {
    files: ["src/renderer/**/*.{mts,tsx}"],
    plugins: { "better-tailwindcss": betterTailwind },
    settings: { "better-tailwindcss": { entryPoint: "src/renderer/styles/theme.css" } },
    rules: {
      "better-tailwindcss/no-unknown-classes": "error",
      "better-tailwindcss/no-conflicting-classes": "error",
      "better-tailwindcss/no-duplicate-classes": "error",
      "better-tailwindcss/no-restricted-classes": [
        "error",
        {
          restrict: [
            {
              pattern: "\\[",
              message: "대괄호 임의 값·variant는 금지입니다. 토큰 클래스나 (--var) 문법을 쓰세요 (8.6).",
            },
            {
              pattern: "(^|:)dark:",
              message: "dark: 대신 토큰을 쓰세요. 모양이 달라야 하면 theme-dark: variant (8.4).",
            },
            { pattern: "(^|:)backdrop-", message: "재질은 glass-l1·glass-l3 유틸리티를 쓰세요 (8.5)." },
            { pattern: "(^|:)shadow-", message: "그림자는 elevation-* 유틸리티를 쓰세요 (8.5)." },
            // 숫자 간격은 토큰 번호입니다 (p-1=2 · p-2=4 · p-3=6 · p-4=8 · p-5=12 · p-6=16px). Tailwind 관례(×4px)로 읽으면 절반 값이 됨
            {
              pattern: "(^|:)-?(px|pl|pr|ps|pe)-3$",
              message: "가로 6px는 금지입니다. 6px는 세로 미세 조정 전용이며 가로는 px-4(8px) 이상을 쓰세요 (DS 5.1).",
            },
            {
              pattern: "(^|:)(gap|gap-x|gap-y|space-x|space-y)-([5-9]|10)$",
              message: "12px 이상 블록 간격은 stack-* 토큰을 쓰세요: 12 stack-md · 16 stack-lg · 24 stack-xl (DS 5.2).",
            },
            {
              pattern: "(^|:)p-([5-9]|10)$",
              message:
                "12px 이상 사방 여백은 inset-* 토큰을 쓰세요: 12 inset-card·panel · 16 inset-content · 24 inset-dialog · 40 inset-page (DS 5.2).",
            },
          ],
        },
      ],
    },
  },
]);
