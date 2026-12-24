import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseFrontmatter, scanSkills } from "./skills.mts";

describe("parseFrontmatter", () => {
  it("한 줄·따옴표·접힘 블록", () => {
    expect(
      parseFrontmatter(`---\nname: "orca"\ndescription: >-\n  첫 줄\n  둘째 줄\nargument-hint: <pr>\n---\n본문`),
    ).toEqual({ name: "orca", description: "첫 줄 둘째 줄", "argument-hint": "<pr>" });
    expect(parseFrontmatter("머리말 없음")).toEqual({});
  });
});

const write = async (path: string, text: string) => {
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, text);
};

describe("scanSkills", () => {
  it("프로젝트·사용자 스킬·명령, 활성화된 플러그인만 (플러그인:이름)", async () => {
    const base = await mkdtemp(join(tmpdir(), "ade-skills-"));
    const config = join(base, "config");
    const cwd = join(base, "project");
    await write(join(cwd, ".claude", "skills", "deploy", "SKILL.md"), "---\nname: deploy\ndescription: 배포\n---");
    await write(join(cwd, ".claude", "commands", "fix.md"), "---\ndescription: 고치기\nargument-hint: <issue>\n---");
    await write(join(config, "skills", "notes", "SKILL.md"), "---\ndescription: 메모\n---");
    await write(join(config, "skills", "broken", "README.md"), "SKILL.md 없음");
    const pluginA = join(base, "plugins", "a");
    const pluginB = join(base, "plugins", "b");
    await write(join(pluginA, "skills", "design", "SKILL.md"), "---\nname: design\ndescription: 디자인\n---");
    await write(join(pluginB, "commands", "off.md"), "---\ndescription: 꺼짐\n---");
    await write(
      join(config, "plugins", "installed_plugins.json"),
      JSON.stringify({ plugins: { "fd@m": [{ installPath: pluginA }], "off@m": [{ installPath: pluginB }] } }),
    );
    await write(join(config, "settings.json"), JSON.stringify({ enabledPlugins: { "off@m": false } }));

    const skills = await scanSkills({ configDir: config, cwd });
    expect(skills.map((s) => [s.name, s.source, s.description, s.argumentHint])).toEqual([
      ["deploy", "project", "배포", ""],
      ["fix", "project", "고치기", "<issue>"],
      ["notes", "user", "메모", ""],
      ["fd:design", "plugin", "디자인", ""],
    ]);
  });

  it("plugin.json skills 경로의 하위 폴더 스킬 (Matt Pocock 배치)", async () => {
    const base = await mkdtemp(join(tmpdir(), "ade-skills-"));
    const config = join(base, "config");
    const plugin = join(base, "plugins", "matt");
    await write(join(plugin, "skills", "engineering", "tdd", "SKILL.md"), "---\nname: tdd\ndescription: 테스트\n---");
    await write(join(plugin, "skills", "misc", "grill", "SKILL.md"), "---\nname: grill\ndescription: 질문\n---");
    await write(
      join(plugin, ".claude-plugin", "plugin.json"),
      JSON.stringify({ skills: ["./skills/engineering/tdd", "./skills/misc"] }),
    );
    await write(
      join(config, "plugins", "installed_plugins.json"),
      JSON.stringify({ plugins: { "mattpocock-skills@m": [{ installPath: plugin }] } }),
    );

    const skills = await scanSkills({ configDir: config, cwd: join(base, "none") });
    expect(skills.map((s) => s.name)).toEqual(["mattpocock-skills:tdd", "mattpocock-skills:grill"]);
  });
});
