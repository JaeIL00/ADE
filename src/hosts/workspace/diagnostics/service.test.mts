import { describe, expect, it, vi } from "vitest";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { TsStatus } from "#shared/domain/diagnostics.mts";
import { err, ok } from "#shared/result.mts";
import type { DiagnosticsProvider } from "./provider.mts";
import type { ProviderPlan } from "./select.mts";
import { createDiagnosticsService } from "./service.mts";
import type { ServerLogSink } from "./server-log.mts";

const p = (path: string): ProjectPath => path as ProjectPath;
const PLAN: ProviderPlan = { kind: "lsp", version: "7.0.2", server: { command: "tsc", args: [] } };

// 가짜 제공자: 호출 기록 + 종료 트리거
const fakeProvider = (startOk = true) => {
  const exits: ((info: { code: number | null }) => void)[] = [];
  const pids = { next: 100 };
  const provider: DiagnosticsProvider = {
    start: vi.fn(async () =>
      startOk
        ? ok({ kind: "lsp" as const, version: "7.0.2", pid: pids.next++ })
        : err({ code: "SPAWN_FAILED" as const, message: "실행 실패" }),
    ),
    openFile: vi.fn(),
    changeFile: vi.fn(),
    closeFile: vi.fn(),
    filesChanged: vi.fn(),
    restart: vi.fn(async () => ok({ kind: "lsp" as const, version: "7.0.2", pid: pids.next++ })),
    definition: vi.fn(async () => []),
    onDiagnostics: vi.fn(() => () => undefined),
    onExit: vi.fn((listener) => {
      exits.push(listener);
      return () => undefined;
    }),
    dispose: vi.fn(async () => undefined),
  };
  return { provider, crash: () => exits.forEach((listener) => listener({ code: 1 })) };
};

const setup = (plan: ProviderPlan = PLAN, startOk = true) => {
  const statuses: TsStatus[] = [];
  const fake = fakeProvider(startOk);
  const createProvider = vi.fn(() => fake.provider);
  const service = createDiagnosticsService({
    onStatus: (status) => statuses.push(status),
    onDiagnostics: () => undefined,
    plan: async () => plan,
    createProvider,
  });
  return { service, statuses, fake, createProvider, states: () => statuses.map((status) => status.state) };
};

describe("createDiagnosticsService", () => {
  it("실행 계획이 실패해도 starting에 멈추지 않고 시작 실패로 표시", async () => {
    const statuses: TsStatus[] = [];
    const service = createDiagnosticsService({
      onStatus: (status) => statuses.push(status),
      onDiagnostics: () => undefined,
      plan: async () => {
        throw new Error("Cannot find module '@typescript/native/package.json'");
      },
    });
    await service.setTrusted(["/proj"]);
    await service.setRoot("/proj");
    expect(service.status()).toMatchObject({ state: "unavailable", reason: "startFailed" });
  });

  it("신뢰하지 않은 프로젝트는 서버를 띄우지 않고, 신뢰가 오면 시작", async () => {
    const { service, states, createProvider, fake } = setup();
    service.openFile(p("a.ts"), "x");
    await service.setRoot("/proj");
    expect(createProvider).not.toHaveBeenCalled();
    expect(service.status()).toEqual({ state: "unavailable", reason: "untrusted" });

    await service.setTrusted(["/proj"]);
    expect(states()).toEqual(["off", "unavailable", "off", "starting", "ready"]);
    // 프로젝트를 연 뒤 연 파일만 서버에 알림 (setRoot가 이전 파일을 비움)
    expect(fake.provider.openFile).not.toHaveBeenCalled();
  });

  it("서버가 뜨기 전에 연 파일도 시작할 때 알림", async () => {
    const { service, fake } = setup();
    await service.setTrusted(["/proj"]);
    const opening = service.setRoot("/proj");
    service.openFile(p("a.ts"), "text");
    await opening;
    expect(fake.provider.openFile).toHaveBeenCalledWith("a.ts", "text");
  });

  it("실행 불가 계획은 사유와 함께 unavailable", async () => {
    const { service } = setup({ kind: "unavailable", reason: "nodeMissing", version: "5.9.3" });
    await service.setTrusted(["/proj"]);
    await service.setRoot("/proj");
    expect(service.status()).toEqual({ state: "unavailable", reason: "nodeMissing", version: "5.9.3" });
  });

  it("재시작 중에는 이전 서버 정보를 유지하고, 끝나면 새 PID로 ready", async () => {
    const { service, statuses } = setup();
    await service.setTrusted(["/proj"]);
    await service.setRoot("/proj");
    const next = await service.restart();
    expect(statuses.at(-2)).toEqual({ state: "restarting", server: { kind: "lsp", version: "7.0.2", pid: 100 } });
    expect(next).toEqual({ state: "ready", server: { kind: "lsp", version: "7.0.2", pid: 101 } });
  });

  it("예상치 못한 종료는 crashed (크래시 배너)", async () => {
    const { service, fake } = setup();
    await service.setTrusted(["/proj"]);
    await service.setRoot("/proj");
    fake.crash();
    expect(service.status()).toMatchObject({ state: "crashed", server: { pid: 100 } });
  });

  it("서버 로그 (TS 로그 보기): 시작·재시작을 기록하고 멈춰도 남으며, 다른 프로젝트를 열면 비움", async () => {
    const fake = fakeProvider();
    const sinks: ServerLogSink[] = [];
    const service = createDiagnosticsService({
      onStatus: () => undefined,
      onDiagnostics: () => undefined,
      plan: async () => PLAN,
      createProvider: (_root, _plan, log) => {
        sinks.push(log);
        return fake.provider;
      },
    });
    await service.setTrusted(["/proj", "/other"]);
    await service.setRoot("/proj");
    // 제공자는 같은 버퍼에 stderr를 씀
    sinks[0]?.stderr("fatal: heap limit\n");
    fake.crash();
    await service.restart();
    const lines = service.log().lines.map((line) => line.replace(/^\S+ /, ""));
    expect(lines).toEqual(["[host] 시작: lsp · TypeScript 7.0.2", "[stderr] fatal: heap limit", "[host] 다시 시작"]);
    await service.setRoot("/proj");
    expect(service.log().lines).toHaveLength(4);
    await service.setRoot("/other");
    expect(service.log().lines.map((line) => line.replace(/^\S+ /, ""))).toEqual([
      "[host] 시작: lsp · TypeScript 7.0.2",
    ]);
  });

  it("시작하지 못하면 이유를 로그에 남김", async () => {
    const { service } = setup(PLAN, false);
    await service.setTrusted(["/proj"]);
    await service.setRoot("/proj");
    expect(service.log().lines.at(-1)).toMatch(/\[host\] 시작 실패: 실행 실패$/);
    const unavailable = setup({ kind: "unavailable", reason: "binaryMissing", version: "7.0.0" });
    await unavailable.service.setTrusted(["/proj"]);
    await unavailable.service.setRoot("/proj");
    expect(unavailable.service.log().lines.at(-1)).toMatch(/\[host\] 시작하지 않음 \(binaryMissing\)$/);
  });

  it("시작 실패는 startFailed, 다시 시작하면 처음부터 시도", async () => {
    const { service, createProvider } = setup(PLAN, false);
    await service.setTrusted(["/proj"]);
    await service.setRoot("/proj");
    expect(service.status()).toEqual({ state: "unavailable", reason: "startFailed", message: "실행 실패" });
    expect(createProvider).toHaveBeenCalledTimes(1);
  });

  it("신뢰가 철회되면 서버 중지, 열린 파일 변경·디스크 변경은 제공자로 전달", async () => {
    const { service, fake } = setup();
    await service.setTrusted(["/proj"]);
    await service.setRoot("/proj");
    service.openFile(p("a.ts"), "1");
    service.changeFile(p("a.ts"), "2");
    service.changeFile(p("closed.ts"), "무시");
    service.filesChanged([{ type: "update", path: p("b.ts") }]);
    expect(fake.provider.changeFile).toHaveBeenCalledTimes(1);
    expect(fake.provider.filesChanged).toHaveBeenCalledWith([{ type: "update", path: "b.ts" }]);

    await service.setTrusted([]);
    expect(fake.provider.dispose).toHaveBeenCalled();
    expect(service.status()).toEqual({ state: "unavailable", reason: "untrusted" });
  });
});

describe("설정 파일이 바뀌면 다시 시작 (TS-05)", () => {
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  it("tsconfig가 없어 꺼져 있다가 tsconfig.json이 생기면 계획부터 다시 찾아 시작", async () => {
    const plans: ProviderPlan[] = [{ kind: "unavailable", reason: "noTsconfig" } as ProviderPlan, PLAN];
    const fake = fakeProvider();
    const service = createDiagnosticsService({
      onStatus: () => undefined,
      onDiagnostics: () => undefined,
      plan: async () => plans.shift() ?? PLAN,
      createProvider: () => fake.provider,
      configDebounceMs: 0,
    });
    await service.setTrusted(["/proj"]);
    await service.setRoot("/proj");
    expect(service.status()).toMatchObject({ state: "unavailable", reason: "noTsconfig" });
    service.filesChanged([{ type: "create", path: p("tsconfig.json") }]);
    await wait(20);
    expect(service.status()).toMatchObject({ state: "ready" });
  });

  it("실행 중이면 package.json 연이은 변경을 한 번의 재시작으로, 다른 파일 변경은 무시", async () => {
    const fake = fakeProvider();
    const statuses: TsStatus[] = [];
    const service = createDiagnosticsService({
      onStatus: (status) => statuses.push(status),
      onDiagnostics: () => undefined,
      plan: async () => PLAN,
      createProvider: () => fake.provider,
      configDebounceMs: 10,
    });
    await service.setTrusted(["/proj"]);
    await service.setRoot("/proj");
    service.filesChanged([{ type: "update", path: p("src/a.ts") }]);
    service.filesChanged([{ type: "update", path: p("package.json") }]);
    service.filesChanged([{ type: "update", path: p("package.json") }]);
    service.filesChanged([{ type: "update", path: p("packages/web/tsconfig.json") }]);
    await wait(40);
    expect(fake.provider.restart).toHaveBeenCalledTimes(1);
    // 재시작 이유와 마지막으로 바뀐 설정 파일 (대화의 자동 재시작 줄·상태 바 툴팁)
    expect(statuses.filter((status) => status.state === "restarting")).toEqual([
      expect.objectContaining({ reason: "config", file: "packages/web/tsconfig.json" }),
    ]);
    await service.dispose();
  });

  it("설정에서 자동 재시작을 끄면 설정 파일이 바뀌어도 다시 시작하지 않음 (TS-05)", async () => {
    const fake = fakeProvider();
    const service = createDiagnosticsService({
      onStatus: () => undefined,
      onDiagnostics: () => undefined,
      plan: async () => PLAN,
      createProvider: () => fake.provider,
      configDebounceMs: 0,
    });
    await service.setTrusted(["/proj"]);
    await service.setRoot("/proj");
    service.setAutoRestart(false);
    service.filesChanged([{ type: "update", path: p("package.json") }]);
    await wait(20);
    expect(fake.provider.restart).not.toHaveBeenCalled();
    service.setAutoRestart(true);
    service.filesChanged([{ type: "update", path: p("tsconfig.json") }]);
    await wait(20);
    expect(fake.provider.restart).toHaveBeenCalledTimes(1);
    await service.dispose();
  });
});
