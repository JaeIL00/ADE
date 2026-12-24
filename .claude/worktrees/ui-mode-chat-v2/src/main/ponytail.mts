import { execFile } from "node:child_process";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { shell } from "electron";
import { type PonytailLevel, type PonytailStatus, isPonytailLevel } from "#shared/domain/ponytail.mts";
import { ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";
import { boardHtml, tasksFrom } from "#shared/vendor/ponytail/board.mts";
import { CSV_HEADER, type Snapshot, upsertCsv } from "#shared/vendor/ponytail/metrics.mts";
import type { MainHandlers } from "./ipc.mts";
import type { ShellEnv } from "./shell-env.mts";

export type PonytailCommand =
  "ponytail.status" | "ponytail.setDefault" | "ponytail.setBandHidden" | "ponytail.record" | "ponytail.openBoard";

const PLUGIN = "ponytail@ponytail";
const run = promisify(execFile);

const readText = (path: string): Promise<string | null> => readFile(path, "utf8").catch(() => null);
const readJson = async (path: string): Promise<Record<string, unknown> | null> => {
  const text = await readText(path);
  // JSON.parse는 예외로만 실패를 알림
  try {
    const value: unknown = text === null ? null : JSON.parse(text.replace(/^\uFEFF/, ""));
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};
const field = (value: unknown, key: string): unknown =>
  value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;

// ponytail과 같은 경로 규칙 (ponytail-config.js, band/register.tsx): CLAUDE_CONFIG_DIR·XDG_CONFIG_HOME 존중
export const ponytailPaths = (env: ShellEnv, home = homedir()) => {
  const claude = env["CLAUDE_CONFIG_DIR"] ?? join(home, ".claude");
  const config = join(env["XDG_CONFIG_HOME"] ?? join(home, ".config"), "ponytail");
  return {
    installed: join(claude, "plugins", "installed_plugins.json"),
    settings: join(claude, "settings.json"),
    bandFlag: join(claude, ".ponytail-band"),
    config: join(config, "config.json"),
    band: join(config, "band"),
  };
};

// 원장 파일 이름 (band/register.tsx ledgerFile과 같음): 슬래시가 남지 않아 band 폴더 밖으로 못 나감
const ledgerFile = (dir: string, project: string): string => join(dir, `${project.replace(/[^\w.-]/g, "_")}.csv`);

// 워크트리도 저장소 이름으로 묶음 (기획 7.1): 공용 git 폴더의 부모 폴더 이름
const projectOf = async (cwd: string): Promise<string> => {
  const common = await run("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, timeout: 3_000 })
    .then(({ stdout }) => stdout.trim())
    .catch(() => "");
  return basename(common.endsWith("/.git") ? dirname(common) : cwd);
};

/**
 * ponytail 명령 (설정 섹션·작업 띠·원장·보드)
 * @param shellEnv - 로그인 셸 환경 (PONYTAIL_DEFAULT_MODE·XDG_CONFIG_HOME)
 */
export const createPonytailHandlers = (shellEnv: Promise<ShellEnv>): Pick<MainHandlers, PonytailCommand> => {
  // 원장 형식이 다른 버전이라 쓰기를 멈춤 (PT-23)
  const ledger = { mismatch: false, writes: Promise.resolve() };

  const status = async (): Promise<PonytailStatus> => {
    const env = await shellEnv;
    const paths = ponytailPaths(env);
    const [installed, settings, config, band] = await Promise.all([
      readJson(paths.installed),
      readJson(paths.settings),
      readJson(paths.config),
      readText(paths.bandFlag),
    ]);
    const installs = field(field(installed, "plugins"), PLUGIN);
    const latest: unknown = Array.isArray(installs) ? installs.at(-1) : undefined;
    const version = field(latest, "version");
    const envLevel = env["PONYTAIL_DEFAULT_MODE"]?.trim().toLowerCase();
    const configLevel = field(config, "defaultMode");
    return {
      state: !latest ? "missing" : field(field(settings, "enabledPlugins"), PLUGIN) === false ? "disabled" : "on",
      version: typeof version === "string" ? version : null,
      defaultLevel: isPonytailLevel(envLevel) ? envLevel : isPonytailLevel(configLevel) ? configLevel : "full",
      envLevel: isPonytailLevel(envLevel) ? envLevel : null,
      bandHidden: band?.trim() === "off",
      ledgerMismatch: ledger.mismatch,
    };
  };

  // config.json의 defaultMode만 바꾸고 다른 키는 보존 (ponytail writeDefaultMode와 같음)
  const setDefault = async (level: PonytailLevel): Promise<void> => {
    const path = ponytailPaths(await shellEnv).config;
    const config = (await readJson(path)) ?? {};
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${JSON.stringify({ ...config, defaultMode: level }, null, 2)}\n`);
  };

  // `/ponytail band`와 같은 파일: 숨김이면 "off", 보이면 파일 없음
  const setBandHidden = async (hidden: boolean): Promise<void> => {
    const path = ponytailPaths(await shellEnv).bandFlag;
    await (hidden
      ? mkdir(dirname(path), { recursive: true }).then(() => writeFile(path, "off"))
      : rm(path, { force: true }));
  };

  // 모든 프로젝트 원장으로 board.html 다시 만들기 (band/register.tsx writeBoard)
  const writeBoard = async (dir: string): Promise<string> => {
    const names = await readdir(dir).catch(() => []);
    const texts = await Promise.all(
      names.filter((name) => name.endsWith(".csv")).map((name) => readText(join(dir, name))),
    );
    const file = join(dir, "board.html");
    await mkdir(dir, { recursive: true });
    await writeFile(
      file,
      boardHtml(
        texts.flatMap((text) => tasksFrom(text ?? "")),
        Date.now(),
      ),
    );
    return file;
  };

  // 작업 행 upsert + 보드 재생성. 탭(Host)이 여럿이어도 main 한 곳에서 차례로 (기획 7.2)
  const record = async (cwd: string, snapshot: Omit<Snapshot, "project">): Promise<void> => {
    const dir = ponytailPaths(await shellEnv).band;
    const project = await projectOf(cwd);
    const file = ledgerFile(dir, project);
    const existing = (await readText(file)) ?? "";
    const header = existing.split("\n", 1)[0] ?? "";
    ledger.mismatch = existing !== "" && header !== CSV_HEADER;
    await (ledger.mismatch
      ? undefined
      : mkdir(dir, { recursive: true })
          .then(() => writeFile(file, upsertCsv(existing, { ...snapshot, project })))
          .then(() => writeBoard(dir)));
  };

  return {
    "ponytail.status": async () => ok(await status()),
    "ponytail.setDefault": async ({ level }) =>
      setDefault(level).then(
        async () => ok(await status()),
        (error: unknown) => err(ipcError("HANDLER_FAILED", `기본 레벨을 저장하지 못했습니다: ${String(error)}`)),
      ),
    "ponytail.setBandHidden": async ({ hidden }) =>
      setBandHidden(hidden).then(
        async () => ok(await status()),
        (error: unknown) => err(ipcError("HANDLER_FAILED", `작업 띠 설정을 저장하지 못했습니다: ${String(error)}`)),
      ),
    "ponytail.record": async ({ cwd, snapshot }) => {
      const written = ledger.writes.then(() => record(cwd, snapshot));
      ledger.writes = written.catch(() => undefined);
      return written.then(
        () => (ledger.mismatch ? err(ipcError("HANDLER_FAILED", "원장 형식이 달라 기록을 멈췄습니다.")) : ok({})),
        (error: unknown) => err(ipcError("HANDLER_FAILED", `작업 기록을 쓰지 못했습니다: ${String(error)}`)),
      );
    },
    "ponytail.openBoard": async () =>
      writeBoard(ponytailPaths(await shellEnv).band)
        .then((file) => shell.openExternal(pathToFileURL(file).href))
        .then(
          () => ok({}),
          (error: unknown) => err(ipcError("HANDLER_FAILED", `보드를 열지 못했습니다: ${String(error)}`)),
        ),
  };
};
