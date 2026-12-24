import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ shell: { openExternal: vi.fn(async () => undefined) } }));

const { createPonytailHandlers } = await import("./ponytail.mts");

const snapshot = {
  key: "abcd1234-1",
  started: "2026-10-23 12:00",
  name: "정렬 버그",
  session: "abcd1234-0000",
  level: "full",
  model: "claude-opus-5-5",
  cost: 1.5,
  lastTurn: 0.5,
  turns: 3,
  agentMs: 120_000,
  tokens: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 },
  reuse: null,
  reused: 0,
  created: 0,
  callersOpen: 0,
  tests: "12 passed",
};

const setup = async (env: Record<string, string> = {}) => {
  const home = await mkdtemp(join(tmpdir(), "ade-ponytail-"));
  const claude = join(home, "claude");
  const xdg = join(home, "xdg");
  await mkdir(join(claude, "plugins"), { recursive: true });
  const handlers = createPonytailHandlers(Promise.resolve({ CLAUDE_CONFIG_DIR: claude, XDG_CONFIG_HOME: xdg, ...env }));
  return { home, claude, xdg, handlers, event: {} as never };
};

describe("ponytail 상태 (PT-01·11)", () => {
  it("미설치 → 설치·꺼짐 → 켜짐, 기본 레벨은 env > config.json > full", async () => {
    const { claude, xdg, handlers, event } = await setup();
    expect(await handlers["ponytail.status"]({}, event)).toMatchObject({ ok: true, value: { state: "missing" } });
    await writeFile(
      join(claude, "plugins", "installed_plugins.json"),
      JSON.stringify({ plugins: { "ponytail@ponytail": [{ version: "5.3.2" }] } }),
    );
    await writeFile(join(claude, "settings.json"), JSON.stringify({ enabledPlugins: { "ponytail@ponytail": false } }));
    expect(await handlers["ponytail.status"]({}, event)).toMatchObject({
      value: { state: "disabled", version: "5.3.2" },
    });
    await writeFile(join(claude, "settings.json"), "{}");
    await mkdir(join(xdg, "ponytail"), { recursive: true });
    await writeFile(join(xdg, "ponytail", "config.json"), JSON.stringify({ defaultMode: "lite", keep: 1 }));
    expect(await handlers["ponytail.status"]({}, event)).toMatchObject({
      value: { state: "on", defaultLevel: "lite" },
    });
    await handlers["ponytail.setDefault"]({ level: "ultra" }, event);
    expect(JSON.parse(await readFile(join(xdg, "ponytail", "config.json"), "utf8"))).toEqual({
      defaultMode: "ultra",
      keep: 1,
    });
    const shellLevel = await setup({ PONYTAIL_DEFAULT_MODE: "Off" });
    expect(await shellLevel.handlers["ponytail.status"]({}, event)).toMatchObject({
      value: { defaultLevel: "off", envLevel: "off" },
    });
  });

  it("작업 띠 숨김은 .ponytail-band 파일과 공유 (PT-22)", async () => {
    const { claude, handlers, event } = await setup();
    await handlers["ponytail.setBandHidden"]({ hidden: true }, event);
    expect(await readFile(join(claude, ".ponytail-band"), "utf8")).toBe("off");
    expect(await handlers["ponytail.setBandHidden"]({ hidden: false }, event)).toMatchObject({
      value: { bandHidden: false },
    });
  });
});

describe("원장 (PT-23)", () => {
  it("같은 작업은 한 행으로 upsert하고 보드를 다시 만들며, 헤더가 다르면 쓰지 않음", async () => {
    const { home, xdg, handlers, event } = await setup();
    const cwd = join(home, "my-app");
    await mkdir(cwd);
    await handlers["ponytail.record"]({ cwd, snapshot }, event);
    await handlers["ponytail.record"]({ cwd, snapshot: { ...snapshot, turns: 4 } }, event);
    const file = join(xdg, "ponytail", "band", "my-app.csv");
    const rows = (await readFile(file, "utf8")).trim().split("\n");
    expect(rows).toHaveLength(2);
    expect(rows[1]).toBe(
      "abcd1234-1,2026-10-23 12:00,my-app,정렬 버그,1.50,4,2.0,15,5,,0,0,0,12 passed,full,claude-opus-5-5",
    );
    expect(await readFile(join(xdg, "ponytail", "band", "board.html"), "utf8")).toContain("<html");
    await writeFile(file, "key,started,other\n");
    expect(await handlers["ponytail.record"]({ cwd, snapshot }, event)).toMatchObject({ ok: false });
    expect(await readFile(file, "utf8")).toBe("key,started,other\n");
    expect(await handlers["ponytail.status"]({}, event)).toMatchObject({ value: { ledgerMismatch: true } });
  });
});
