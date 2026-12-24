import { mkdtemp, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { DiagnosticsBatch } from "#shared/domain/diagnostics.mts";
import { createLspProvider, logMessageOf } from "./lsp-provider.mts";
import type { DiagnosticsProvider } from "./provider.mts";
import { planProvider } from "./select.mts";
import { createServerLog } from "./server-log.mts";

const p = (path: string): ProjectPath => path as ProjectPath;
const BROKEN = 'const n: number = "text";\nexport const f = (x: string) => x.nope;\n';
const FIXED = "export const n: number = 1;\n";

const providers: DiagnosticsProvider[] = [];
const rootOf = new WeakMap<DiagnosticsProvider, string>();
afterEach(async () => {
  await Promise.all(providers.splice(0).map((provider) => provider.dispose()));
});

// 번들 TS 7로 임시 프로젝트 진단
const setup = async (): Promise<DiagnosticsProvider> => {
  // 실제 경로 (macOS 임시 폴더는 /var → /private/var 링크라 서버가 준 경로와 어긋남)
  const root = await realpath(await mkdtemp(join(tmpdir(), "ade-lsp-")));
  await writeFile(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, noEmit: true } }));
  await writeFile(join(root, "a.ts"), BROKEN);
  const plan = await planProvider(root, "");
  const provider =
    plan.kind === "bundled"
      ? createLspProvider({ root, kind: plan.kind, version: plan.version, server: plan.server })
      : null;
  provider && providers.push(provider);
  provider && rootOf.set(provider, root);
  return provider ?? Promise.reject(new Error(`번들 TS 7이 아님: ${plan.kind}`));
};

// 조건에 맞는 다음 배치 (20초 안에 안 오면 받은 배치를 담아 실패)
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

describe("createLspProvider (번들 TS 7)", () => {
  it("import한 이름의 위치 → 정의된 파일·줄 (⌘클릭)", { timeout: 60_000 }, async () => {
    const provider = await setup();
    const root = rootOf.get(provider) ?? "";
    const MAIN = 'import { greet } from "./lib";\nexport const x = greet();\n';
    await writeFile(join(root, "lib.ts"), "// 인사\n\nexport const greet = () => 1;\n");
    await writeFile(join(root, "main.ts"), MAIN);
    expect((await provider.start()).ok).toBe(true);
    provider.openFile(p("main.ts"), MAIN);
    // 2줄 "greet()"의 g (1부터 18열)
    expect(await provider.definition(p("main.ts"), 2, 18)).toEqual([{ path: "lib.ts", line: 3, column: 14 }]);
  });

  it("열면 오류 진단, 고치면 빈 배치, 재시작하면 다시 진단", { timeout: 60_000 }, async () => {
    const provider = await setup();
    const started = await provider.start();
    expect(started.ok && started.value).toMatchObject({ kind: "bundled", pid: expect.any(Number) });

    const first = nextBatch(provider, (batch) => batch.diagnostics.length > 0, "열기");
    provider.openFile(p("a.ts"), BROKEN);
    const broken = await first;
    expect(broken.path).toBe("a.ts");
    expect(broken.diagnostics.map((item) => [item.severity, item.startLine])).toEqual([
      ["error", 1],
      ["error", 2],
    ]);

    const fixed = nextBatch(provider, (batch) => batch.diagnostics.length === 0, "고침");
    provider.changeFile(p("a.ts"), FIXED);
    expect((await fixed).diagnostics).toEqual([]);

    provider.changeFile(p("a.ts"), BROKEN);
    const again = nextBatch(provider, (batch) => batch.diagnostics.length === 2, "재시작");
    const restarted = await provider.restart();
    expect(restarted.ok && started.ok && restarted.value.pid !== started.value.pid).toBe(true);
    await again;
  });

  it("닫으면 빈 배치", { timeout: 60_000 }, async () => {
    const provider = await setup();
    await provider.start();
    const closed = nextBatch(provider, (batch) => batch.diagnostics.length === 0, "닫기");
    provider.openFile(p("a.ts"), BROKEN);
    provider.closeFile(p("a.ts"));
    expect((await closed).path).toBe("a.ts");
  });

  it("닫힌 파일의 디스크 변경을 알리면 의존하는 열린 파일 진단 갱신", { timeout: 60_000 }, async () => {
    const provider = await setup();
    const root = rootOf.get(provider) ?? "";
    const importer = 'import { v } from "./b";\nexport const n: number = v;\n';
    await writeFile(join(root, "b.ts"), "export const v = 1;\n");
    await writeFile(join(root, "a.ts"), importer);
    await provider.start();
    const clean = nextBatch(provider, (batch) => batch.path === "a.ts", "열기");
    provider.openFile(p("a.ts"), importer);
    expect((await clean).diagnostics).toEqual([]);

    await writeFile(join(root, "b.ts"), 'export const v = "s";\n');
    const broken = nextBatch(provider, (batch) => batch.diagnostics.length === 1, "디스크 변경");
    provider.filesChanged([{ type: "update", path: p("b.ts") }]);
    expect((await broken).diagnostics[0]?.startLine).toBe(2);
  });

  it("서버 로그: 실행 줄·window/logMessage를 모으고, 재시작해도 직전 기록이 남음", { timeout: 60_000 }, async () => {
    const root = await mkdtemp(join(tmpdir(), "ade-lsp-log-"));
    await writeFile(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true } }));
    const plan = await planProvider(root, "");
    const log = createServerLog();
    const provider =
      plan.kind === "bundled"
        ? createLspProvider({ root, kind: plan.kind, version: plan.version, server: plan.server, log })
        : null;
    provider && providers.push(provider);
    const started = await provider?.start();
    const pid = started?.ok ? started.value.pid : -1;
    await vi.waitFor(() => expect(log.snapshot().lines.some((line) => / \[(info|log)\] /.test(line))).toBe(true));
    await provider?.restart();
    const lines = log.snapshot().lines;
    expect(lines[0]).toMatch(new RegExp(`\\[host\\] 실행 .*tsc --lsp --stdio \\(PID ${pid}\\)$`));
    await vi.waitFor(() =>
      expect(log.snapshot().lines.filter((line) => line.includes("[host] 실행 "))).toHaveLength(2),
    );
  });

  it("stderr는 줄로 모으고, 끝나면 남은 조각과 종료 줄을 기록", async () => {
    const log = createServerLog();
    const provider = createLspProvider({
      root: tmpdir(),
      kind: "lsp",
      version: "7",
      server: { command: "/bin/sh", args: ["-c", "printf 'boom\\nhalf' >&2; sleep 0.3; exit 3"] },
      log,
    });
    const started = provider.start();
    await vi.waitFor(() => expect(log.snapshot().lines.some((line) => line.endsWith("[stderr] boom"))).toBe(true));
    expect(log.snapshot().lines.some((line) => line.endsWith("[stderr] half"))).toBe(false);
    expect((await started).ok).toBe(false);
    expect(log.snapshot().lines.at(-1)).toMatch(/\[host\] 예기치 않게 종료 \(종료 코드 3\)$/);
    expect(log.snapshot().lines.at(-2)).toMatch(/\[stderr\] half$/);
  });

  it("window/logMessage·showMessage만 로그 줄로", () => {
    expect(logMessageOf({ method: "window/logMessage", params: { type: 1, message: "bad" } })).toEqual([
      "error",
      "bad",
    ]);
    expect(logMessageOf({ method: "window/showMessage", params: { type: 3, message: "hi" } })).toEqual(["info", "hi"]);
    expect(logMessageOf({ method: "textDocument/publishDiagnostics", params: {} })).toBeNull();
  });

  it("실행 파일이 없으면 SPAWN_FAILED", async () => {
    const provider = createLspProvider({
      root: tmpdir(),
      kind: "lsp",
      version: "7",
      server: { command: "/nonexistent/tsc", args: [] },
    });
    const result = await provider.start();
    expect(!result.ok && result.error.code).toBe("SPAWN_FAILED");
  });

  it("서버를 띄우면 onSpawn으로 프로세스를 알림 (Host가 PID를 Main에 보고)", async () => {
    const onSpawn = vi.fn();
    const provider = createLspProvider({
      root: tmpdir(),
      kind: "lsp",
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
