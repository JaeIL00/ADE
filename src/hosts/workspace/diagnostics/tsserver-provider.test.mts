import { execFileSync } from "node:child_process";
import { mkdtemp, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { DiagnosticsBatch } from "#shared/domain/diagnostics.mts";
import type { DiagnosticsProvider } from "./provider.mts";
import { fromTsserverDiagnostics, wholeTextRange } from "./tsserver-convert.mts";
import { createTsserverProvider } from "./tsserver-provider.mts";
import { createServerLog } from "./server-log.mts";

const p = (path: string): ProjectPath => path as ProjectPath;
// 개발 의존성에 들어 있는 실제 typescript 6 (tsserver.js 포함)
const TSSERVER = join(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "..",
  "node_modules",
  "@typescript",
  "old",
  "lib",
  "tsserver.js",
);
const NODE = execFileSync("which", ["node"], { encoding: "utf8" }).trim();
const BROKEN = 'const n: number = "t";\nconst unused = 1;\n';

describe("fromTsserverDiagnostics · wholeTextRange", () => {
  const at = { start: { line: 1, offset: 7 }, end: { line: 1, offset: 8 } };
  it("오류·경고만, 미사용 제안 경고 제외", () => {
    expect(
      fromTsserverDiagnostics([
        { ...at, text: "e", code: 2322, category: "error" },
        { ...at, text: "w", category: "warning" },
        { ...at, text: "unused", category: "warning", reportsUnnecessary: true },
        { ...at, text: "s", category: "suggestion" },
      ]),
    ).toEqual([
      { severity: "error", message: "e", code: 2322, startLine: 1, startColumn: 7, endLine: 1, endColumn: 8 },
      { severity: "warning", message: "w", code: null, startLine: 1, startColumn: 7, endLine: 1, endColumn: 8 },
    ]);
  });

  it("전체 교체 범위", () => {
    expect(wholeTextRange("ab\ncde")).toEqual({ line: 1, offset: 1, endLine: 2, endOffset: 4 });
    expect(wholeTextRange("x\n")).toEqual({ line: 1, offset: 1, endLine: 2, endOffset: 1 });
  });
});

const providers: DiagnosticsProvider[] = [];
afterEach(async () => {
  await Promise.all(providers.splice(0).map((provider) => provider.dispose()));
});

const nextBatch = (provider: DiagnosticsProvider, match: (batch: DiagnosticsBatch) => boolean, label: string) =>
  new Promise<DiagnosticsBatch>((resolve, reject) => {
    const seen: number[] = [];
    const timer = setTimeout(() => reject(new Error(`${label}: 받은 배치 ${JSON.stringify(seen)}`)), 20_000);
    const off = provider.onDiagnostics((batch) => {
      const matched = match(batch);
      seen.push(batch.diagnostics.length);
      matched && off();
      matched && clearTimeout(timer);
      matched && resolve(batch);
    });
  });

describe("createTsserverProvider (typescript 6)", () => {
  it("import한 이름의 위치 → 정의된 파일·줄 (⌘클릭)", { timeout: 60_000 }, async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "ade-tss-def-")));
    const MAIN = 'import { greet } from "./lib";\nexport const x = greet();\n';
    await writeFile(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, noEmit: true } }));
    await writeFile(join(root, "lib.ts"), "// 인사\n\nexport const greet = () => 1;\n");
    await writeFile(join(root, "main.ts"), MAIN);
    const provider = createTsserverProvider({
      root,
      version: "6.0.3",
      server: { command: NODE, args: [TSSERVER, "--disableAutomaticTypingAcquisition"] },
    });
    providers.push(provider);
    expect((await provider.start()).ok).toBe(true);
    provider.openFile(p("main.ts"), MAIN);
    expect(await provider.definition(p("main.ts"), 2, 18)).toEqual([{ path: "lib.ts", line: 3, column: 14 }]);
  });

  it("열면 진단, 고치면 빈 배치, 재시작하면 새 PID로 다시 진단", { timeout: 60_000 }, async () => {
    const root = await mkdtemp(join(tmpdir(), "ade-tss-"));
    await writeFile(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, noEmit: true } }));
    await writeFile(join(root, "a.ts"), BROKEN);
    const provider = createTsserverProvider({
      root,
      version: "6.0.3",
      server: { command: NODE, args: [TSSERVER, "--disableAutomaticTypingAcquisition"] },
    });
    providers.push(provider);
    const started = await provider.start();
    expect(started.ok && started.value).toMatchObject({ kind: "tsserver", version: "6.0.3" });

    const first = nextBatch(provider, (batch) => batch.diagnostics.length > 0, "열기");
    provider.openFile(p("a.ts"), BROKEN);
    // 미사용 변수(제안)는 빠지고 타입 오류 1개
    expect((await first).diagnostics.map((item) => [item.code, item.startLine])).toEqual([[2322, 1]]);

    const fixed = nextBatch(provider, (batch) => batch.diagnostics.length === 0, "고침");
    provider.changeFile(p("a.ts"), "export const n: number = 1;\n");
    expect((await fixed).path).toBe("a.ts");

    provider.changeFile(p("a.ts"), BROKEN);
    const again = nextBatch(provider, (batch) => batch.diagnostics.length === 1, "재시작");
    const restarted = await provider.restart();
    expect(restarted.ok && started.ok && restarted.value.pid !== started.value.pid).toBe(true);
    await again;
  });

  it("stderr를 서버 로그로 모으고 예기치 않은 종료를 기록 (예전엔 버림)", async () => {
    const log = createServerLog();
    const provider = createTsserverProvider({
      root: tmpdir(),
      version: "5",
      server: { command: "/bin/sh", args: ["-c", "echo 'Error: out of memory' >&2; sleep 0.2; exit 134"] },
      log,
    });
    void provider.start();
    await vi.waitFor(() => expect(log.snapshot().lines.at(-1)).toMatch(/\[host\] 예기치 않게 종료 \(종료 코드 134\)$/));
    expect(log.snapshot().lines.some((line) => line.endsWith("[stderr] Error: out of memory"))).toBe(true);
    expect(log.snapshot().lines[0]).toMatch(/\[host\] 실행 \/bin\/sh -c .* \(PID \d+\)$/);
    await provider.dispose();
  });

  it("node 경로가 틀리면 SPAWN_FAILED", async () => {
    const provider = createTsserverProvider({
      root: tmpdir(),
      version: "6",
      server: { command: "/nonexistent/node", args: [TSSERVER] },
    });
    const result = await provider.start();
    expect(!result.ok && result.error.code).toBe("SPAWN_FAILED");
  });

  it("서버를 띄우면 onSpawn으로 프로세스를 알림 (Host가 PID를 Main에 보고)", async () => {
    const onSpawn = vi.fn();
    const provider = createTsserverProvider({
      root: tmpdir(),
      version: "7",
      server: { command: "/bin/cat", args: [] },
      onSpawn,
    });
    void provider.start();
    await vi.waitFor(() => expect(onSpawn).toHaveBeenCalledTimes(1));
    expect(onSpawn.mock.calls[0]?.[0]?.pid).toEqual(expect.any(Number));
    await provider.dispose();
  });
});
