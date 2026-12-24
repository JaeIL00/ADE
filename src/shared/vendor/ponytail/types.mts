// ponytail 5.3.2 hooks/band/types.d.ts 원본 (MIT, LICENSE). 고친 곳: import 확장자, 엄격 타입 옵션용 두 줄(metrics), declare module 제거·선택 속성 undefined 허용(types)
export type Tests = {
  state: "none" | "pass" | "fail" | "stale";
  passed?: number | undefined;
  failed?: number | undefined;
};

export type Tokens = { input: number; output: number; cacheRead: number; cacheWrite: number };

export type Band = {
  level: string;
  model: string;
  cost: number;
  spent: number;
  turns: number;
  turnCosts: number[];
  tokens: Tokens;
  busyMs: number;
  name: string;
  project: string;
  session: string;
  transcript: string;
  reused: string[];
  created: string[];
  dupes: { name: string; like: string }[];
  removed: string[];
  openCallers: string[];
  tests: Tests;
  details: boolean;
};
