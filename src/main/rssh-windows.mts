import type { BrowserWindow, WebContents } from "electron";
import type { MainEvent } from "#shared/ipc/main.contract.mts";
import { PRIMARY_WORKSPACE_ID } from "#shared/domain/workspace.mts";
import { type Supervisor, createSupervisor } from "./hosts/supervisor.mts";
import { sendTo } from "./main-windows.mts";
import { applyZoom } from "./native-state.mts";
import { hardenWebContents } from "./security.mts";
import type { ShellEnv } from "./shell-env.mts";
import { createSshWindow, revealWindow } from "./window.mts";

type RsshWindowsDeps = {
  readonly envReady: Promise<ShellEnv>;
  readonly appOrigin: string;
  // index.html 주소 (#ssh/<alias>를 붙임)
  readonly pageUrl: string;
  readonly zoom: () => number;
  // 열린 Host 이름이 바뀜 (목록의 "창 열림" 표시)
  readonly onChange: (aliases: readonly string[]) => void;
  readonly log: (level: "info" | "warn" | "error", message: string) => void;
};

/**
 * 리버스 SSH 터미널 창 (목업 19-06·08): Host마다 창, 셸은 메인 창과 따로인 pty Host 하나에서
 * (메인 창을 닫아도 SSH 창은 남음)
 */
export const createRsshWindows = ({ envReady, appOrigin, pageUrl, zoom, onChange, log }: RsshWindowsDeps) => {
  // webContents id → 창
  const entries = new Map<number, { readonly alias: string; readonly win: BrowserWindow }>();
  const aliases = (): readonly string[] => [...new Set([...entries.values()].map((entry) => entry.alias))];
  const send = (event: MainEvent): void => entries.forEach(({ win }) => sendTo(win, event));
  // pty만 지연 Host로 두고 start하지 않음: 첫 SSH 창이 연결할 때 pty Host만 뜸
  const supervisor: Promise<Supervisor> = envReady.then((env) =>
    createSupervisor({
      env,
      lazy: ["pty"],
      onCrash: (host, exitCode, restarting) => {
        log(restarting ? "warn" : "error", `SSH ${host} Host 종료 (코드 ${exitCode}, 재시작 ${restarting})`);
        send({ type: "host.crashed", host, workspaceId: PRIMARY_WORKSPACE_ID, exitCode, restarting });
      },
      log: (host, level, line) => log(level, `ssh ${host}: ${line}`),
    }),
  );

  /**
   * @param another - 이미 열린 Host여도 창을 하나 더 ("KT-011 (2)")
   */
  const open = (alias: string, another: boolean): void => {
    const existing = [...entries.values()].filter((entry) => entry.alias === alias);
    const first = existing[0];
    first && !another
      ? revealWindow(first.win, true)
      : (() => {
          const win = createSshWindow(existing.length > 0 ? `${alias} (${existing.length + 1})` : alias);
          const id = win.webContents.id;
          hardenWebContents(win.webContents, appOrigin);
          void win.loadURL(`${pageUrl}#ssh/${encodeURIComponent(alias)}`);
          win.webContents.on("did-finish-load", () => applyZoom(win, zoom()));
          win.on("focus", () => sendTo(win, { type: "window.focusChanged", focused: true }));
          win.on("blur", () => sendTo(win, { type: "window.focusChanged", focused: false }));
          win.on("closed", () => {
            entries.delete(id);
            onChange(aliases());
          });
          entries.set(id, { alias, win });
          onChange(aliases());
        })();
  };

  return {
    open,
    aliases,
    // SSH 창의 화면이면 SSH용 Host, 아니면 null (메인 창 Host로)
    supervisorOf: (contents: WebContents): Promise<Supervisor> | null => (entries.has(contents.id) ? supervisor : null),
    stop: (): void => void supervisor.then((value) => value.stop()),
  };
};
