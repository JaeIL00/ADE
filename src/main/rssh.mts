import { execFile, spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmod, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  RSSH_CONTROL_PATH,
  type RsshLayout,
  applyRsshLayout,
  listeningPorts,
  parseRsshConfig,
  rsshConnectArgs,
} from "#shared/domain/rssh.mts";
import { ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";
import type { WebContents } from "electron";
import type { MainHandlers } from "./ipc.mts";
import type { ShellEnv } from "./shell-env.mts";
import { type Holders, holderKey, withHolder, withoutHolders } from "./rssh-holders.mts";

export type RsshCommand =
  "rssh.list" | "rssh.status" | "rssh.open" | "rssh.openConfig" | "rssh.connect" | "rssh.disconnect";

const run = promisify(execFile);

// 중계 서버의 LISTEN 포트 (ss가 없는 서버는 netstat, 둘 다 4번째 열이 로컬 주소)
const LISTEN_COMMAND = "ss -Htln 2>/dev/null || netstat -tln";

type RsshDeps = {
  readonly shellEnv: Promise<ShellEnv>;
  readonly openWindow: (alias: string, another: boolean) => void;
  readonly openAliases: () => readonly string[];
  // 패널에서 정한 그룹 (앱 설정)
  readonly layout: () => RsshLayout;
  // 비밀번호를 ssh에 넘기는 SSH_ASKPASS 스크립트 위치 (앱 데이터 폴더)
  readonly askpassPath: string;
  // 리버스 SSH 대화의 작업 폴더 (프로젝트와 분리)
  readonly workdir: string;
  readonly configPath?: string;
};

// 비밀번호는 환경 변수에 두지 않음 (백그라운드 ssh가 30분 남아 ps eww로 읽힘): 소유자만 읽는 일회용 파일을 읽자마자 지움
const ASKPASS_SCRIPT = `#!/bin/sh\ncat "$ADE_SSH_PASSFILE"\nrm -f "$ADE_SSH_PASSFILE"\n`;

// 기기 터널이 없을 때 ssh가 내는 오류 (비밀번호로는 해결되지 않음)
const OFFLINE = /stdio forwarding failed|open failed: connect failed|Connection refused|closed by UNKNOWN/;

type Opened = { readonly ok: true } | { readonly ok: false; readonly message: string };

/**
 * 창 없이 공유 연결을 엶 (인증이 끝나면 ssh가 백그라운드로 남고 이 프로세스는 끝남)
 * 'close' 대신 'exit': 백그라운드 마스터가 stderr를 물려받아 파이프가 닫히지 않음
 */
const openMaster = (alias: string, env: ShellEnv, askpass: { script: string; passfile: string } | null) =>
  new Promise<Opened>((resolve) => {
    const child = spawn("ssh", [...rsshConnectArgs(alias, askpass !== null)], {
      env: askpass
        ? { ...env, SSH_ASKPASS: askpass.script, SSH_ASKPASS_REQUIRE: "force", ADE_SSH_PASSFILE: askpass.passfile }
        : { ...env },
      stdio: ["ignore", "ignore", "pipe"],
    });
    const output = { stderr: "" };
    child.stderr.on("data", (chunk: Buffer) => void (output.stderr += chunk.toString("utf8")));
    const timer = setTimeout(() => child.kill(), 20_000);
    child.on("error", (error) => resolve({ ok: false, message: error.message }));
    child.on("exit", (code) => {
      clearTimeout(timer);
      child.stderr.destroy();
      resolve(
        code === 0
          ? { ok: true }
          : { ok: false, message: lastLine({ stderr: output.stderr }) || "연결 시간이 지났습니다." },
      );
    });
  });

// 오류 출력의 마지막 줄 ("ssh: connect to host … port 27779: Operation timed out")
const lastLine = (error: unknown): string => {
  const stderr = String((error as { stderr?: unknown }).stderr ?? "").trim();
  return stderr.split("\n").at(-1) || (error instanceof Error ? error.message : String(error));
};

// 스크립트는 매번 써서 내용·권한(소유자만 실행)을 보장, 비밀번호 파일은 만들 때부터 소유자만 읽기(0600)
const writeAskpass = async (script: string, password: string): Promise<{ script: string; passfile: string }> => {
  await writeFile(script, ASKPASS_SCRIPT);
  await chmod(script, 0o700);
  const passfile = `${script}.${randomUUID()}`;
  await writeFile(passfile, password, { mode: 0o600, flag: "wx" });
  return { script, passfile };
};

/**
 * 리버스 SSH 명령 (목업 19): config는 요청마다 다시 읽음 — 사용자가 고치면 다음 확인에 반영
 */
export const createRsshHandlers = ({
  shellEnv,
  openWindow,
  openAliases,
  layout,
  askpassPath,
  workdir,
  configPath = join(homedir(), ".ssh", "config"),
}: RsshDeps) => {
  const readConfig = async () => parseRsshConfig(await readFile(configPath, "utf8").catch(() => ""));
  // 서버별로 공유 연결을 쓰는 대화, 닫힘을 지켜보는 화면
  const state: { holders: Holders; watched: ReadonlySet<number> } = { holders: new Map(), watched: new Set() };
  const exitArgs = (alias: string): string[] => ["-o", `ControlPath=${RSSH_CONTROL_PATH}`, "-O", "exit", "--", alias];
  // 마지막 대화가 떠난 서버의 연결을 닫음 (SSH 창이 열려 있으면 그 창이 같은 연결을 쓰므로 남김)
  const release = (drop: (key: string) => boolean): void => {
    const { holders, emptied } = withoutHolders(state.holders, drop);
    state.holders = holders;
    emptied
      .filter((alias) => !openAliases().includes(alias))
      .forEach(
        (alias) =>
          void shellEnv.then((env) =>
            run("ssh", exitArgs(alias), { env: { ...env }, timeout: 5_000 }).catch(() => undefined),
          ),
      );
  };
  // 창이 닫히면 그 창의 대화 모두 놓음 (화면마다 한 번만 지켜봄)
  const watch = (contents: WebContents): void => {
    const fresh = !state.watched.has(contents.id);
    fresh && (state.watched = new Set([...state.watched, contents.id]));
    fresh && contents.once("destroyed", () => release((key) => key.startsWith(`${contents.id}:`)));
  };
  const handlers: Pick<MainHandlers, RsshCommand> = {
    "rssh.list": async () => {
      const config = await readConfig();
      return ok({ ...config, groups: applyRsshLayout(config.groups, layout()), open: [...openAliases()] });
    },
    // 항목마다 접속하지 않고 중계 서버 한 번으로 전체 판정. BatchMode: 비밀번호 입력을 기다리며 멈추지 않게
    "rssh.status": async ({ jump }) => {
      const known = (await readConfig()).jumps.some((item) => item.name === jump);
      const output = known
        ? await run("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=8", "--", jump, LISTEN_COMMAND], {
            env: { ...(await shellEnv) },
            timeout: 15_000,
          }).then(
            ({ stdout }) => ({ ok: true as const, stdout }),
            (error: unknown) => ({ ok: false as const, message: lastLine(error) }),
          )
        : null;
      return output === null
        ? err(ipcError("INVALID_INPUT", `~/.ssh/config에 없는 중계 서버입니다: ${jump}`))
        : output.ok
          ? ok({ ports: [...listeningPorts(output.stdout)] })
          : err(ipcError("HANDLER_FAILED", output.message));
    },
    // config에 있는 Host만 (Renderer가 임의 대상으로 ssh를 띄우지 못하게)
    "rssh.open": async ({ alias, another }) => {
      const known = (await readConfig()).groups.some((group) => group.hosts.some((host) => host.alias === alias));
      known && openWindow(alias, another ?? false);
      return known ? ok({}) : err(ipcError("INVALID_INPUT", `~/.ssh/config에 없는 Host입니다: ${alias}`));
    },
    // 이미 열린 공유 연결이면 그대로, 아니면 키 로그인 → 안 되면 비밀번호를 받아 다시 (비밀번호는 저장·기록하지 않음)
    "rssh.connect": async ({ alias, password, chatId }, event) => {
      const known = (await readConfig()).groups.some((group) => group.hosts.some((host) => host.alias === alias));
      // 이 대화가 연결을 씀 — 창이 닫히면 그 창의 대화 모두 놓음
      const contentsId = event.sender.id;
      known && (state.holders = withHolder(state.holders, alias, holderKey(contentsId, chatId)));
      known && watch(event.sender);
      const env = await shellEnv;
      const alive =
        known &&
        (await run("ssh", ["-o", `ControlPath=${RSSH_CONTROL_PATH}`, "-O", "check", "--", alias], {
          env: { ...env },
          timeout: 5_000,
        }).then(
          () => true,
          () => false,
        ));
      const askpass = !known || alive || password === undefined ? null : await writeAskpass(askpassPath, password);
      const opened: Opened = !known || alive ? { ok: true } : await openMaster(alias, env, askpass);
      // ssh가 읽지 않고 끝났어도 비밀번호 파일은 남기지 않음
      askpass && (await rm(askpass.passfile, { force: true }));
      const denied = !opened.ok && /Permission denied/.test(opened.message);
      // 인증 실패만 비밀번호 칸(틀렸으면 이유와 함께), 터널 없음·시간 초과 등은 오류 (비밀번호로 해결되지 않음)
      return !known
        ? err(ipcError("INVALID_INPUT", `~/.ssh/config에 없는 Host입니다: ${alias}`))
        : opened.ok
          ? ok({ state: "connected" as const, cwd: workdir })
          : denied
            ? ok({
                state: "needsPassword" as const,
                cwd: workdir,
                ...(password === undefined ? {} : { message: "비밀번호가 맞지 않습니다." }),
              })
            : err(
                ipcError(
                  "HANDLER_FAILED",
                  OFFLINE.test(opened.message)
                    ? "기기 터널이 열려 있지 않습니다 (오프라인). 기기 전원·네트워크를 확인한 뒤 다시 시도하세요."
                    : opened.message,
                ),
              );
    },
    // 추가·수정은 config 파일에서 (서식·주석을 앱이 건드리지 않음, 그룹은 패널에서 앱 설정으로). 확장자가 없어 기본 텍스트 편집기로(-t)
    "rssh.openConfig": async () =>
      run("open", ["-t", configPath]).then(
        () => ok({}),
        (error: unknown) => err(ipcError("FILE_NOT_FOUND", lastLine(error))),
      ),
    // 대화 탭을 닫거나 새 대화로 바뀜 (목업 19)
    "rssh.disconnect": async ({ chatId }, event) => (
      release((key) => key === holderKey(event.sender.id, chatId)),
      ok({})
    ),
  };
  return {
    handlers,
    // 앱 종료: 이번 실행에서 쓴 서버와 열린 SSH 창의 연결을 모두 닫음 (종료 중이라 동기로)
    closeAll: (): void =>
      [...new Set([...state.holders.keys(), ...openAliases()])].forEach((alias) =>
        spawnSync("ssh", exitArgs(alias), { timeout: 3_000, stdio: "ignore" }),
      ),
  };
};
