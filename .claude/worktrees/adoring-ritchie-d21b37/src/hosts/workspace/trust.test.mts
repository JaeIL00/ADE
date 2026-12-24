import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { inspectTrust } from "./trust.mts";

const ctx = { root: "" };

beforeEach(async () => {
  ctx.root = await mkdtemp(join(tmpdir(), "ade-trust-"));
  await mkdir(join(ctx.root, ".claude"));
});

const write = (file: string, value: unknown): Promise<void> =>
  writeFile(join(ctx.root, file), typeof value === "string" ? value : JSON.stringify(value, null, 2));

const HOOKS = {
  hooks: {
    PostToolUse: [{ matcher: "Edit|Write", hooks: [{ type: "command", command: "./scripts/format.sh" }] }],
    Stop: [{ hooks: [{ type: "command", command: "./scripts/notify.sh" }] }],
  },
};

describe("inspectTrust", () => {
  it("설정 파일이 없으면 확인이 필요 없다", async () => {
    const report = await inspectTrust(ctx.root);
    expect(report).toMatchObject({
      hooks: [],
      mcpServers: [],
      permissions: [],
      unreadable: [],
      needsConfirmation: false,
    });
  });

  it("hooks만 있으면 이벤트·matcher·명령을 모은다", async () => {
    await write(".claude/settings.json", HOOKS);
    const report = await inspectTrust(ctx.root);
    expect(report.hooks).toEqual([
      { file: ".claude/settings.json", event: "PostToolUse", matcher: "Edit|Write", commands: ["./scripts/format.sh"] },
      { file: ".claude/settings.json", event: "Stop", commands: ["./scripts/notify.sh"] },
    ]);
    expect(report.needsConfirmation).toBe(true);
  });

  it(".mcp.json만 있으면 서버 이름과 실행 명령을 모은다", async () => {
    await write(".mcp.json", {
      mcpServers: {
        github: { command: "npx", args: ["@modelcontextprotocol/server-github"] },
        postgres: { command: "uvx", args: ["mcp-server-postgres"] },
      },
    });
    const report = await inspectTrust(ctx.root);
    expect(report.mcpServers).toEqual([
      { name: "github", command: "npx @modelcontextprotocol/server-github" },
      { name: "postgres", command: "uvx mcp-server-postgres" },
    ]);
    expect(report.needsConfirmation).toBe(true);
  });

  it("hooks와 MCP가 둘 다 있고 settings.local.json의 권한 규칙도 모은다", async () => {
    await write(".claude/settings.json", HOOKS);
    await write(".claude/settings.local.json", { permissions: { allow: ["Bash(git push:*)"], deny: ["Bash(rm:*)"] } });
    await write(".mcp.json", { mcpServers: { url: { type: "http", url: "https://example.com/mcp" } } });
    const report = await inspectTrust(ctx.root);
    expect(report.hooks).toHaveLength(2);
    expect(report.permissions).toEqual([
      { file: ".claude/settings.local.json", allow: ["Bash(git push:*)"], deny: ["Bash(rm:*)"] },
    ]);
    expect(report.mcpServers).toEqual([{ name: "url", command: "https://example.com/mcp" }]);
    expect(report.sources.map((source) => source.file)).toEqual([
      ".claude/settings.json",
      ".claude/settings.local.json",
      ".mcp.json",
    ]);
  });

  it("hooks·권한 없는 settings.json(예: 모델 설정만)은 확인이 필요 없지만 해시에는 포함된다", async () => {
    const empty = await inspectTrust(ctx.root);
    await write(".claude/settings.json", { model: "opus" });
    const report = await inspectTrust(ctx.root);
    expect(report.needsConfirmation).toBe(false);
    expect(report.hash).not.toBe(empty.hash);
  });

  it("파일 내용이 바뀌면 해시가 바뀌고, 같으면 같다", async () => {
    await write(".claude/settings.json", HOOKS);
    const first = await inspectTrust(ctx.root);
    expect((await inspectTrust(ctx.root)).hash).toBe(first.hash);
    await write(".claude/settings.json", { ...HOOKS, extra: true });
    expect((await inspectTrust(ctx.root)).hash).not.toBe(first.hash);
  });

  it("깨진 JSON은 판단할 수 없으므로 확인 대상", async () => {
    await write(".mcp.json", "{ not json");
    const report = await inspectTrust(ctx.root);
    expect(report).toMatchObject({ unreadable: [".mcp.json"], needsConfirmation: true });
  });
});
