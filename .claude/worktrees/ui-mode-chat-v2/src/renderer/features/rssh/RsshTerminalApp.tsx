import { useEffect, useState } from "react";
import type { RsshHost } from "#shared/domain/rssh.mts";
import type { PtyCommands, PtyEvent } from "#shared/ipc/pty.contract.mts";
import { Button } from "../../components/ui/Button.tsx";
import { InlineBanner } from "../../components/ui/InlineBanner.tsx";
import { useHostClient } from "../../ipc/use-host-client.mts";
import { Icon } from "../../theme/icons.tsx";
import { XtermView } from "../terminal/XtermView.tsx";
import { groupColors, groupKeyOf } from "./rssh-model.mts";

// 창 제목 막대에 쓰는 Host 정보 (config에서 찾지 못하면 이름만)
type HostInfo = { readonly host: RsshHost; readonly group: string | null; readonly color: string };

type Session = { readonly terminalId: string } | { readonly error: string };

/**
 * 리버스 SSH 터미널 창 (목업 19-06·07): `ssh <alias>` 하나, 제목은 Main이 Host 이름으로 고정
 * @param alias - #ssh/<alias>의 Host 이름
 */
export const RsshTerminalApp: React.FC<{ readonly alias: string }> = ({ alias }) => {
  const pty = useHostClient<PtyCommands, PtyEvent>("pty");
  const client = pty.status === "connected" ? pty.client : null;
  const [info, setInfo] = useState<HostInfo | null>(null);
  // 다시 연결할 때마다 늘어남 (새 ssh 프로세스)
  const [attempt, setAttempt] = useState(0);
  const [session, setSession] = useState<Session | null>(null);
  const [exitCode, setExitCode] = useState<number | null>(null);

  useEffect(
    () =>
      void window.ade.invoke("rssh.list", {}).then((result) => {
        const colors = result.ok ? groupColors(result.value.groups) : new Map<string, string>();
        const group = result.ok
          ? result.value.groups.find((item) => item.hosts.some((host) => host.alias === alias))
          : undefined;
        const host = group?.hosts.find((item) => item.alias === alias);
        host && group && setInfo({ host, group: group.name, color: colors.get(groupKeyOf(group)) ?? "" });
      }),
    [alias],
  );

  useEffect(() => {
    const state = { disposed: false };
    client &&
      void client.request("pty.createSsh", { alias, cols: 80, rows: 24 }).then((result) => {
        state.disposed ||
          setSession(result.ok ? { terminalId: result.value.terminalId } : { error: result.error.message });
        state.disposed || setExitCode(null);
      });
    return () => {
      state.disposed = true;
    };
  }, [client, alias, attempt]);

  const terminalId = session && "terminalId" in session ? session.terminalId : null;
  useEffect(
    () =>
      client?.onEvent(
        (event) => event.type === "pty.exit" && event.terminalId === terminalId && setExitCode(event.code),
      ),
    [client, terminalId],
  );

  const ended = exitCode !== null;
  const reconnect = (): void => setAttempt((count) => count + 1);
  // ⌘R: 끊긴 뒤 같은 창에서 다시 연결
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const hit = ended && event.metaKey && event.key.toLowerCase() === "r";
      hit && event.preventDefault();
      hit && reconnect();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ended]);

  return (
    <div data-component="RsshTerminalApp" className="flex h-screen flex-col bg-surface text-fg">
      {/* 제목 막대 44px: 신호등 자리 비우고 가운데 그룹 칩 + Host 이름, 아래 2px 그룹 색 (목업 19-06) */}
      <header
        className="relative flex h-bar-lg shrink-0 items-center justify-center gap-4 bg-window app-drag"
        style={{ boxShadow: info ? `inset 0 -2px 0 ${info.color}` : undefined }}
      >
        {info && (
          <span className="flex h-control-mini items-center gap-2 rounded-full bg-surface-sunken px-4 text-caption text-fg-secondary">
            <span aria-hidden className="size-4" style={{ background: info.color }} />
            {info.group ?? "그룹 없음"}
          </span>
        )}
        <h1 className="text-callout font-semibold">{alias}</h1>
        {ended && (
          <span className="absolute right-inset-panel rounded-full bg-warning-subtle px-4 text-caption text-warning">
            끊김
          </span>
        )}
      </header>

      {session && "error" in session ? (
        <InlineBanner tone="danger" icon="blocked">
          <span className="flex-1">SSH를 시작하지 못했습니다. {session.error}</span>
          <Button size="sm" onClick={reconnect}>
            다시 시도
          </Button>
        </InlineBanner>
      ) : pty.status === "failed" ? (
        <InlineBanner tone="danger" icon="blocked">
          <span className="flex-1">
            터미널 프로세스에 연결하지 못했습니다. 창을 닫고 다시 여세요. {pty.error.message}
          </span>
        </InlineBanner>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col">
        {client && terminalId && (
          <XtermView
            key={terminalId}
            client={client}
            terminalId={terminalId}
            active
            attachable={false}
            startingLabel="연결 중…"
          />
        )}
      </div>

      {ended && (
        // 원인은 ssh 원문 출력에 있으므로 다음 행동만 (목업 19-07)
        <InlineBanner tone={exitCode === 0 ? "info" : "warning"} icon={exitCode === 0 ? "info" : "warning"}>
          <span className="flex-1">
            {exitCode === 0
              ? "세션을 마쳤습니다."
              : `연결이 끊겼거나 연결하지 못했습니다 (exit ${exitCode}). 위 출력에서 원인을 확인하세요.`}
          </span>
          <Button size="sm" onClick={reconnect}>
            다시 연결 ⌘R
          </Button>
        </InlineBanner>
      )}

      {info && (
        <footer className="flex h-bar-sm shrink-0 items-center gap-stack-md bg-window px-inset-panel text-caption text-fg-secondary numeric">
          <span className="font-mono">
            {info.host.user ? `${info.host.user}@` : ""}localhost:{info.host.port}
          </span>
          <span className="flex items-center gap-2">
            <Icon concept="back" size={12} className="rotate-180" />
            {info.host.jump} 경유
          </span>
        </footer>
      )}
    </div>
  );
};
