import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { MAX_RECENT_PROJECTS, defaultConfig } from "#shared/domain/config.mts";
import { FALLBACK_MODELS, type ModelOption } from "#shared/domain/models.mts";
import { createConfigStore } from "./store.mts";

const ctx = { dir: "", file: "" };

beforeEach(async () => {
  ctx.dir = await mkdtemp(join(tmpdir(), "ade-store-"));
  ctx.file = join(ctx.dir, "config.json");
});

const readJson = async (): Promise<unknown> => JSON.parse(await readFile(ctx.file, "utf8"));

describe("createConfigStore 불러오기", () => {
  it("파일이 없으면 기본값", async () => {
    const store = await createConfigStore({ file: ctx.file });
    expect(store.get()).toEqual(defaultConfig());
  });

  it("손상된 JSON은 .bak-<시각>으로 백업하고 기본값", async () => {
    await writeFile(ctx.file, "{ not json");
    const store = await createConfigStore({ file: ctx.file, now: () => 1234 });
    expect(store.get()).toEqual(defaultConfig());
    expect(await readdir(ctx.dir)).toContain("config.json.bak-1234");
  });

  it("이전 버전 파일은 마이그레이션 체인으로 올려 읽고 백업하지 않음", async () => {
    await writeFile(ctx.file, JSON.stringify({ version: 0, theme: "dark" }));
    const store = await createConfigStore({
      file: ctx.file,
      now: () => 7,
      migrations: { 0: ({ theme, ...rest }) => ({ ...rest, appearance: { theme } }), 1: (raw) => raw },
    });
    expect(store.get().appearance.theme).toBe("dark");
    expect(store.get().version).toBe(2);
    expect(await readdir(ctx.dir)).not.toContain("config.json.bak-7");
  });

  it("마이그레이션 단계가 없는 이전 버전은 백업하고 기본값 (데이터를 조용히 덮어쓰지 않음)", async () => {
    await writeFile(ctx.file, JSON.stringify({ version: 0, theme: "dark" }));
    const store = await createConfigStore({ file: ctx.file, now: () => 8, migrations: {} });
    expect(store.get().appearance.theme).toBe("system");
    expect(await readdir(ctx.dir)).toContain("config.json.bak-8");
  });

  it("스키마 불일치 파일도 백업하고 기본값", async () => {
    await writeFile(ctx.file, JSON.stringify({ appearance: { theme: "neon" } }));
    const store = await createConfigStore({ file: ctx.file, now: () => 5 });
    expect(store.get().appearance.theme).toBe("system");
    expect(await readdir(ctx.dir)).toContain("config.json.bak-5");
  });

  it("정상 파일의 빠진 필드는 기본값으로 채운다", async () => {
    await writeFile(ctx.file, JSON.stringify({ appearance: { theme: "dark" } }));
    const store = await createConfigStore({ file: ctx.file });
    expect(store.get().appearance).toEqual({ theme: "dark", material: "standard", useSystemAccent: false, zoom: 1 });
  });
});

describe("updateSettings", () => {
  it("최상위 키를 통째로 교체하고 파일에 저장한다 (깊은 병합 아님)", async () => {
    const store = await createConfigStore({ file: ctx.file });
    const result = await store.updateSettings({ appearance: { theme: "dark" } });
    expect(result.ok && result.value.appearance).toEqual({
      theme: "dark",
      material: "standard",
      useSystemAccent: false,
      zoom: 1,
    });
    expect(await readJson()).toMatchObject({ appearance: { theme: "dark" } });
  });

  it("패치에 없는 다른 설정은 그대로 둔다", async () => {
    const store = await createConfigStore({ file: ctx.file });
    await store.updateSettings({ usage: { thresholds: [50] } });
    await store.updateSettings({ appearance: { theme: "dark", material: "tinted", useSystemAccent: true } });
    expect(store.get().usage.thresholds).toEqual([50]);
  });

  it("검증 실패는 INVALID_INPUT이고 저장하지 않는다", async () => {
    const store = await createConfigStore({ file: ctx.file });
    const result = await store.updateSettings({ usage: { thresholds: [150] } });
    expect(result).toMatchObject({ ok: false, error: { code: "INVALID_INPUT" } });
    expect(store.get().usage.thresholds).toEqual([80, 95]);
  });

  it("프로젝트·최근 목록 키는 settings.update로 바꿀 수 없다", async () => {
    const store = await createConfigStore({ file: ctx.file });
    const result = await store.updateSettings({ projects: {} } as never);
    expect(result).toMatchObject({ ok: false, error: { code: "INVALID_INPUT" } });
  });
});

describe("updateProject", () => {
  it("동시에 보낸 레이아웃·신뢰 저장이 서로의 값을 지우지 않는다", async () => {
    const store = await createConfigStore({ file: ctx.file });
    await Promise.all([
      store.updateProject("/p", { layout: { side: 240 } }),
      store.updateProject("/p", { trusted: true, trustHash: "h1" }),
    ]);
    const expected = {
      trusted: true,
      trustHash: "h1",
      trustedAt: null,
      trustKeys: null,
      layout: { side: 240 },
      lastChat: null,
    };
    expect(store.get().projects["/p"]).toEqual(expected);
    expect(await readJson()).toMatchObject({ projects: { "/p": expected } });
  });

  it("다른 프로젝트 항목은 건드리지 않는다", async () => {
    const store = await createConfigStore({ file: ctx.file });
    await store.updateProject("/a", { trusted: true });
    await store.updateProject("/b", { trusted: false });
    expect(store.get().projects["/a"]?.trusted).toBe(true);
  });
});

describe("touchRecent", () => {
  it("최근 목록 맨 앞에 두고 중복을 없애며 최대 개수를 지킨다", async () => {
    const clock = { value: 0 };
    const store = await createConfigStore({ file: ctx.file, now: () => ++clock.value });
    await Array.from({ length: MAX_RECENT_PROJECTS + 2 }, (_, i) => `/p${i}`).reduce(
      (chain, root) => chain.then(() => store.touchRecent(root)).then(() => undefined),
      Promise.resolve(),
    );
    await store.touchRecent("/p5");
    const roots = store.get().recentProjects.map((project) => project.root);
    expect(roots[0]).toBe("/p5");
    expect(roots).toHaveLength(MAX_RECENT_PROJECTS);
    expect(new Set(roots).size).toBe(roots.length);
  });

  it("restoreRecent는 지운 항목을 원래 시각 순서 자리로 되돌린다 (목업 01-02)", async () => {
    const clock = { value: 0 };
    const store = await createConfigStore({ file: ctx.file, now: () => ++clock.value });
    await ["/a", "/b", "/c"].reduce(
      (chain, root) => chain.then(() => store.touchRecent(root)).then(() => undefined),
      Promise.resolve(),
    );
    const removed = store.get().recentProjects.find((project) => project.root === "/b");
    await store.removeRecent("/b");
    removed && (await store.restoreRecent(removed));
    expect(store.get().recentProjects.map((project) => project.root)).toEqual(["/c", "/b", "/a"]);
  });

  it("removeRecent는 목록에서만 지운다", async () => {
    const store = await createConfigStore({ file: ctx.file });
    await store.touchRecent("/a");
    await store.removeRecent("/a");
    expect(store.get().recentProjects).toEqual([]);
  });
});

describe("setKnownModels", () => {
  const opus = FALLBACK_MODELS[0] as ModelOption;
  const haiku = FALLBACK_MODELS[2] as ModelOption;

  it("마지막으로 받은 모델 목록을 저장하고 바뀌었는지 알려줌", async () => {
    const store = await createConfigStore({ file: ctx.file });
    expect(store.get().knownModels).toEqual([]);
    expect(await store.setKnownModels([opus])).toBe(true);
    expect(store.get().knownModels).toEqual([opus]);
    expect(await readJson()).toMatchObject({ knownModels: [opus] });
  });

  it("같은 목록이면 저장하지 않음", async () => {
    const store = await createConfigStore({ file: ctx.file });
    await store.setKnownModels([opus, haiku]);
    expect(await store.setKnownModels([opus, haiku])).toBe(false);
  });

  it("settings.update로는 바꿀 수 없음", async () => {
    const store = await createConfigStore({ file: ctx.file });
    const result = await store.updateSettings({ knownModels: [] } as never);
    expect(result).toMatchObject({ ok: false, error: { code: "INVALID_INPUT" } });
  });
});
