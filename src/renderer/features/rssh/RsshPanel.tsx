import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { RsshGroup, RsshHost, RsshList } from "#shared/domain/rssh.mts";
import type { ContextMenuItem } from "#shared/ipc/main.contract.mts";
import type { IpcResult } from "#shared/ipc/rpc.mts";
import { DelayedLoading } from "../../components/ui/DelayedLoading.tsx";
import { EmptyState } from "../../components/ui/EmptyState.tsx";
import { InlineError } from "../../components/ui/InlineError.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Spinner } from "../../components/ui/Spinner.tsx";
import { cn } from "../../lib/cn.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { Icon } from "../../theme/icons.tsx";
import { useScope } from "../../stores/scope.mts";
import { useRsshTarget } from "../../stores/rssh-target.mts";
import { openChatTab } from "../chat-tabs/chat-tabs.mts";
import { linkRssh } from "./rssh-link.mts";
import { rsshLayoutOf } from "#shared/domain/rssh.mts";
import {
  type JumpStatus,
  addGroup,
  deleteGroup,
  filterGroups,
  groupColors,
  groupKeyOf,
  groupNameError,
  isOnline,
  moveHost,
  renameGroup,
} from "./rssh-model.mts";

// 상태 확인 주기: 패널이 보이는 동안만 (목업 19-01)
const POLL_MS = 30_000;
const COLLAPSED_KEY = "ade.rssh.collapsed";
const LIST_KEY = ["rssh", "list"] as const;
// 끌어 옮기는 항목의 Host 이름 (파일 등 다른 끌기와 구분)
const DRAG_TYPE = "application/x-ade-rssh-host";

// 그룹 이름 입력 중: 새 그룹(항목을 옮겨 넣으며 만들 수도) · 이름 바꾸기
type GroupEdit = { readonly kind: "add"; readonly alias?: string } | { readonly kind: "rename"; readonly name: string };

type GroupNameInputProps = {
  readonly initial: string;
  readonly error: (name: string) => string | null;
  readonly onSubmit: (name: string) => void;
  readonly onCancel: () => void;
};

// 그룹 이름 입력: ⏎ 확정 · esc 취소 · 바깥을 누르면 맞는 이름만 확정
const GroupNameInput: React.FC<GroupNameInputProps> = ({ initial, error, onSubmit, onCancel }) => {
  const [value, setValue] = useState(initial);
  // 확정·취소로 사라질 때 blur가 한 번 더 오지 않게
  const done = useRef(false);
  const finish = (submit: boolean): void => {
    done.current || (submit ? onSubmit(value.trim()) : onCancel());
    done.current = true;
  };
  const problem = error(value);
  const shown = value.trim() === "" ? null : problem;
  return (
    <div className="flex flex-col gap-1 py-1 pr-4 pl-2">
      <input
        // 사용자가 방금 새 그룹·이름 바꾸기를 골랐음
        autoFocus
        aria-label="그룹 이름"
        aria-invalid={shown !== null}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onFocus={(event) => event.currentTarget.select()}
        onKeyDown={(event) => {
          // 겹치는 이름이면 ⏎에도 입력을 남겨 고치게, 빈 이름 ⏎은 취소
          const settle = event.key === "Escape" || (event.key === "Enter" && (problem === null || value.trim() === ""));
          (event.key === "Enter" || event.key === "Escape") && event.preventDefault();
          settle && finish(event.key === "Enter" && problem === null);
        }}
        onBlur={() => finish(problem === null)}
        className="h-control-sm w-full rounded-md border border-separator-strong bg-surface-raised px-2 text-callout text-fg focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent aria-invalid:border-danger"
      />
      {shown && (
        <p role="alert" className="text-caption text-danger">
          {shown}
        </p>
      )}
    </div>
  );
};

// Main 결과 → 쿼리 값 (실패는 오류로)
const unwrap = async <T,>(result: Promise<IpcResult<T>>): Promise<T> => {
  const value = await result;
  return value.ok ? value.value : Promise.reject(new Error(value.error.message));
};

// 접힌 그룹 (보기 편의라 브라우저 저장소, 못 읽으면 모두 펼침)
const readCollapsed = (): ReadonlySet<string> => {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? "[]");
    return new Set(Array.isArray(value) ? value.filter((item) => typeof item === "string") : []);
  } catch {
    return new Set();
  }
};
const writeCollapsed = (keys: ReadonlySet<string>): void => {
  try {
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...keys]));
  } catch {
    // 저장소를 못 쓰면 이번 실행에서만 기억
  }
};

// 상태 표시: 색이 없어도 모양으로 구분 — 온라인 채운 원, 오프라인 빈 원
const MARK = { online: "bg-success", offline: "border border-fg-tertiary" } as const;

type RowProps = {
  readonly host: RsshHost;
  readonly online: boolean;
  readonly opened: boolean;
  readonly onOpen: (alias: string, another: boolean) => void;
  readonly onClaude: (host: RsshHost) => void;
  // 그룹 옮기기: 끌기 시작·끝, 우클릭 메뉴(키보드는 ⇧F10)
  readonly onDragStart: (event: React.DragEvent) => void;
  readonly onDragEnd: () => void;
  readonly onMenu: () => void;
};

// 항목 행 (목업 19-01): 상태 · 이름(메모) · [창 열림] · [Claude 대화] · [연결] · 포트
const HostRow: React.FC<RowProps> = ({ host, online, opened, onOpen, onClaude, onDragStart, onDragEnd, onMenu }) => (
  <li
    data-component="RsshHostRow"
    draggable
    onDragStart={onDragStart}
    onDragEnd={onDragEnd}
    onContextMenu={(event) => (event.preventDefault(), onMenu())}
    className="group/row flex h-control-sm items-center gap-4 rounded-md pr-4 pl-7 focus-within:bg-hover hover:bg-hover"
  >
    <span
      role="img"
      aria-label={online ? "온라인" : "오프라인"}
      title={online ? "온라인" : "오프라인"}
      className={cn("size-4 shrink-0 rounded-full", online ? MARK.online : MARK.offline)}
    />
    <button
      type="button"
      data-rssh-open
      title={`ssh ${host.alias} · ${host.user ? `${host.user}@` : ""}localhost:${host.port} · ${host.jump} 경유`}
      onDoubleClick={() => onOpen(host.alias, false)}
      onKeyDown={(event) => event.key === "Enter" && (event.preventDefault(), onOpen(host.alias, event.altKey))}
      className={cn(
        "min-w-0 flex-1 truncate text-left text-callout outline-none",
        online ? "text-fg" : "text-fg-secondary",
      )}
    >
      {host.name}
      {host.memo && <span className="ml-2 text-caption text-fg-tertiary">{host.memo}</span>}
    </button>
    {opened && (
      <span role="img" aria-label="창 열림" title="창 열림 · ⏎ 로 앞으로" className="text-accent">
        <Icon concept="newWindow" size={12} />
      </span>
    )}
    <button
      type="button"
      aria-label={`${host.alias}에 명령할 Claude 대화 시작`}
      title="이 서버에 명령할 Claude 대화 시작"
      onClick={() => onClaude(host)}
      className="hidden size-control-sm items-center justify-center rounded-md text-fg-secondary group-focus-within/row:flex group-hover/row:flex hover:bg-pressed hover:text-fg"
    >
      <Icon concept="newChat" size={12} />
    </button>
    <button
      type="button"
      aria-label={`${host.alias} 새 창으로 연결`}
      title="새 창으로 연결 ⏎ · 하나 더 ⌥⏎"
      onClick={(event) => onOpen(host.alias, event.altKey)}
      className="hidden size-control-sm items-center justify-center rounded-md text-fg-secondary group-focus-within/row:flex group-hover/row:flex hover:bg-pressed hover:text-fg"
    >
      <Icon concept="terminalCommand" size={12} />
    </button>
    <span className="min-w-9 text-right font-mono text-caption text-fg-secondary numeric">{host.port}</span>
  </li>
);

type GroupProps = {
  readonly group: RsshGroup;
  readonly color: string;
  readonly open: boolean;
  readonly online: number;
  readonly onToggle: () => void;
  // 그룹 메뉴 (이름 바꾸기·삭제), 그룹 없음은 없음
  readonly onMenu?: () => void;
  // 이름 바꾸는 중이면 헤더 대신 입력
  readonly nameEditor?: React.ReactNode;
  // 끌어 놓기 대상 (접혀 있어도 헤더에 놓으면 됨)
  readonly dropping: boolean;
  readonly onDragOver: (event: React.DragEvent) => void;
  readonly onDragLeave: (event: React.DragEvent) => void;
  readonly onDrop: (event: React.DragEvent) => void;
  readonly children: React.ReactNode;
};

// 그룹 헤더 (목업 19-03): 접어도 온라인 n/전체는 보임
const HostGroup: React.FC<GroupProps> = ({
  group,
  color,
  open,
  online,
  onToggle,
  onMenu,
  nameEditor,
  dropping,
  onDragOver,
  onDragLeave,
  onDrop,
  children,
}) => (
  <li
    data-component="RsshGroup"
    onDragOver={onDragOver}
    onDragLeave={onDragLeave}
    onDrop={onDrop}
    className={cn("rounded-md", dropping && "bg-accent-subtle")}
  >
    {nameEditor ?? (
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        onContextMenu={(event) => onMenu && (event.preventDefault(), onMenu())}
        className="mt-2 flex h-bar-sm w-full items-center gap-3 rounded-md pr-4 pl-2 text-callout font-semibold text-fg hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent"
      >
        <Icon
          concept="dropdown"
          size={12}
          className={cn("text-fg-tertiary transition-transform", open ? "rotate-0" : "-rotate-90")}
        />
        <span aria-hidden className="size-4 shrink-0" style={{ background: color }} />
        <span className="min-w-0 flex-1 truncate text-left">{group.name ?? "그룹 없음"}</span>
        <span className="text-caption text-fg-tertiary numeric">
          <b className={online > 0 ? "text-success" : ""}>{online}</b>/{group.hosts.length}
        </span>
      </button>
    )}
    {open && <ul>{children}</ul>}
  </li>
);

type RsshPanelProps = { readonly showError: (message: string) => void };

/**
 * 리버스 SSH 사이드 패널 (목업 19-01): ~/.ssh/config의 ProxyJump 항목을 그룹으로, 중계 서버 한 번으로 온라인 판정
 */
export const RsshPanel: React.FC<RsshPanelProps> = ({ showError }) => {
  const bridged = hasAdeBridge();
  const queryClient = useQueryClient();
  const list = useQuery({
    queryKey: LIST_KEY,
    enabled: bridged,
    queryFn: () => unwrap(window.ade.invoke("rssh.list", {})),
    refetchInterval: POLL_MS,
  });
  const jumps = list.data?.jumps ?? [];
  const statuses = useQueries({
    queries: jumps.map((jump) => ({
      queryKey: ["rssh", "status", jump.name],
      queryFn: () => unwrap(window.ade.invoke("rssh.status", { jump: jump.name })),
      refetchInterval: POLL_MS,
      retry: false,
    })),
  });
  const statusOf = (jump: string): JumpStatus => {
    const query = statuses[jumps.findIndex((item) => item.name === jump)];
    return query?.data
      ? { kind: "ok", ports: new Set(query.data.ports) }
      : query?.isError
        ? { kind: "error", message: query.error.message }
        : { kind: "pending" };
  };

  // 창이 열리고 닫히면 "창 열림" 표시만 바꿈 (config는 다시 읽지 않음)
  useEffect(
    () =>
      bridged
        ? window.ade.onMainEvent(
            (event) =>
              event.type === "rssh.windows" &&
              queryClient.setQueryData<RsshList>(LIST_KEY, (current) => current && { ...current, open: event.open }),
          )
        : undefined,
    [bridged, queryClient],
  );

  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const toggle = (key: string): void => {
    const next = new Set(collapsed);
    next.has(key) ? next.delete(key) : next.add(key);
    setCollapsed(next);
    writeCollapsed(next);
  };
  const collapseAll = (): void => {
    const next = new Set((list.data?.groups ?? []).map(groupKeyOf));
    setCollapsed(next);
    writeCollapsed(next);
  };
  const refresh = (): void => void queryClient.invalidateQueries({ queryKey: ["rssh"] });
  const open = (alias: string, another: boolean): void =>
    void window.ade
      .invoke("rssh.open", { alias, another })
      .then((result) => result.ok || showError(`SSH 창을 열지 못했습니다. ${result.error.message}`));
  // 이 서버를 다루는 Claude 대화 (목업 19): 새 대화 탭에 서버를 지정 → 세션 지침으로 전달, 연결은 창 없이 확인
  // (키 로그인이 안 되면 대화 안에 로그인 카드)
  const scope = useScope();
  const startClaude = (host: RsshHost): void => {
    const tab = openChatTab(scope);
    const target = useRsshTarget.of(tab);
    target.setState({ host, cwd: null, link: "checking", error: null, pending: null });
    void linkRssh(target, host, tab.id);
  };
  const openConfig = (): void =>
    void window.ade
      .invoke("rssh.openConfig", {})
      .then((result) => result.ok || showError(`~/.ssh/config를 열지 못했습니다. ${result.error.message}`));

  // 키보드 (목업 19-01): 검색 ↓ → 첫 행, 행 사이 ↑↓, 첫 행에서 ↑ → 검색
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const rows = (): readonly HTMLButtonElement[] => [
    ...(listRef.current?.querySelectorAll<HTMLButtonElement>("button[data-rssh-open]") ?? []),
  ];
  const onSearchKey = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    const down = event.key === "ArrowDown" && rows().length > 0;
    // 첫 결과 연결
    const first = event.key === "Enter" ? groups[0]?.hosts[0] : undefined;
    const escape = event.key === "Escape";
    (down || first || escape) && event.preventDefault();
    down && rows()[0]?.focus();
    first && open(first.alias, event.altKey);
    escape && (query === "" ? event.currentTarget.blur() : setQuery(""));
  };
  const onListKey = (event: React.KeyboardEvent): void => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    const buttons = rows();
    const current = buttons.findIndex((button) => button === document.activeElement);
    const target = step === 0 || current < 0 ? undefined : current + step;
    target !== undefined && event.preventDefault();
    target !== undefined && (target < 0 ? searchRef.current?.focus() : buttons[target]?.focus());
  };

  // 그룹 관리 (config는 그대로, 앱 설정 rssh에 지금 그룹을 통째로 저장): 바로 반영하고 저장 뒤 다시 읽음
  const all = list.data?.groups ?? [];
  const save = (next: readonly RsshGroup[]): void => {
    const layout = rsshLayoutOf(next);
    queryClient.setQueryData<RsshList>(LIST_KEY, (current) => current && { ...current, groups: next });
    const patch = { rssh: { groups: [...layout.groups], assign: layout.assign } };
    void window.ade.invoke("settings.update", { patch }).then((result) => {
      result.ok || showError(`그룹을 저장하지 못했습니다. ${result.error.message}`);
      void queryClient.invalidateQueries({ queryKey: LIST_KEY });
    });
  };
  const groupOf = (alias: string): string | null | undefined =>
    all.find((group) => group.hosts.some((host) => host.alias === alias))?.name;
  const moveTo = (alias: string, to: string | null): void => {
    const from = groupOf(alias);
    from !== undefined && from !== to && save(moveHost(all, alias, to));
  };
  const [edit, setEdit] = useState<GroupEdit | null>(null);
  const submitEdit = (name: string): void => {
    setEdit(null);
    edit?.kind === "rename"
      ? edit.name !== name && save(renameGroup(all, edit.name, name))
      : save(edit?.alias ? moveHost(addGroup(all, name), edit.alias, name) : addGroup(all, name));
  };
  const popup = async (items: readonly ContextMenuItem[]): Promise<string | null> => {
    const result = await window.ade.invoke("contextMenu.popup", { items: [...items] });
    return result.ok ? result.value.id : null;
  };
  // 항목 우클릭: 다른 그룹으로 · 새 그룹으로
  const hostMenu = async (host: RsshHost): Promise<void> => {
    const current = groupOf(host.alias);
    const targets = [null, ...all.flatMap((group) => (group.name === null ? [] : [group.name]))].filter(
      (name) => name !== current,
    );
    const id = await popup([
      ...targets.map((name, index) => ({
        type: "item" as const,
        id: `move:${index}`,
        label: name === null ? "그룹 없음으로 이동" : `${name} 그룹으로 이동`,
      })),
      ...(targets.length > 0 ? [{ type: "separator" as const }] : []),
      { type: "item", id: "new", label: "새 그룹으로 이동…" },
    ]);
    id === "new" && setEdit({ kind: "add", alias: host.alias });
    id?.startsWith("move:") && moveTo(host.alias, targets[Number(id.slice("move:".length))] ?? null);
  };
  // 그룹 우클릭: 이름 바꾸기 · 삭제(항목은 그룹 없음으로라 확인 없음) · 새 그룹
  const groupMenu = async (name: string): Promise<void> => {
    const id = await popup([
      { type: "item", id: "rename", label: "이름 바꾸기…" },
      { type: "item", id: "delete", label: "그룹 삭제 (항목은 그룹 없음으로)" },
      { type: "separator" },
      { type: "item", id: "new", label: "새 그룹…" },
    ]);
    id === "rename" && setEdit({ kind: "rename", name });
    id === "delete" && save(deleteGroup(all, name));
    id === "new" && setEdit({ kind: "add" });
  };

  // 끌어 놓기로 그룹 옮기기 (접힌 그룹은 헤더에 놓음)
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropKey, setDropKey] = useState<string | null>(null);
  const endDrag = (): void => {
    setDragging(null);
    setDropKey(null);
  };
  const dragStart =
    (alias: string) =>
    (event: React.DragEvent): void => {
      event.dataTransfer.setData(DRAG_TYPE, alias);
      event.dataTransfer.effectAllowed = "move";
      setDragging(alias);
    };
  const dropProps = (name: string | null) => ({
    dropping: dragging !== null && dropKey === (name ?? ""),
    onDragOver: (event: React.DragEvent): void => {
      const allowed = event.dataTransfer.types.includes(DRAG_TYPE);
      allowed && event.preventDefault();
      allowed && setDropKey(name ?? "");
    },
    onDragLeave: (event: React.DragEvent): void =>
      void (event.currentTarget.contains(event.relatedTarget as Node | null) || setDropKey(null)),
    onDrop: (event: React.DragEvent): void => {
      event.preventDefault();
      moveTo(event.dataTransfer.getData(DRAG_TYPE), name);
      endDrag();
    },
  });

  const config = list.data;
  const colors = groupColors(config?.groups ?? []);
  const groups = filterGroups(config?.groups ?? [], query);
  const total = (config?.groups ?? []).flatMap((group) => group.hosts);
  const searching = query.trim() !== "";

  return (
    <div data-component="RsshPanel" className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-bar-md shrink-0 items-center gap-1 pr-4 pl-inset-panel section-label">
        <span className="flex-1">리버스 SSH</span>
        <IconButton
          icon="restart"
          label="지금 상태 확인"
          onClick={refresh}
          loading={list.isFetching || statuses.some((item) => item.isFetching)}
        />
        <IconButton icon="newFolder" label="새 그룹" onClick={() => setEdit({ kind: "add" })} />
        <IconButton icon="collapseAll" label="모두 접기" onClick={collapseAll} />
        <IconButton icon="fileText" label="~/.ssh/config 열기" onClick={openConfig} />
      </header>

      {jumps.map((jump) => {
        const status = statusOf(jump.name);
        const hosts = total.filter((host) => host.jump === jump.name);
        const online = hosts.filter((host) => isOnline(host, status)).length;
        const checkedAt = statuses[jumps.indexOf(jump)]?.dataUpdatedAt ?? 0;
        return (
          <div
            key={jump.name}
            data-component="RsshJump"
            className={cn(
              "mx-4 mb-4 flex items-center gap-4 rounded-md px-4 py-3 text-callout",
              status.kind === "error" ? "bg-danger-subtle" : "bg-surface-sunken",
            )}
          >
            {status.kind === "pending" ? (
              <Spinner />
            ) : status.kind === "error" ? (
              <Icon concept="blocked" size={12} className="shrink-0 text-danger" />
            ) : (
              <span aria-hidden className="size-4 shrink-0 rounded-full bg-success" />
            )}
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="font-semibold">
                {status.kind === "error" ? `${jump.name}에 연결할 수 없음` : jump.name}
              </span>
              <span
                title={status.kind === "error" ? status.message : jump.address}
                className="truncate text-caption text-fg-tertiary"
              >
                {status.kind === "error" ? status.message : jump.address}
              </span>
            </div>
            {status.kind === "ok" && (
              <span className="text-right text-caption text-fg-secondary numeric">
                온라인 {online}/{hosts.length}
                <br />
                <span className="text-fg-tertiary">{new Date(checkedAt).toTimeString().slice(0, 5)} 확인</span>
              </span>
            )}
          </div>
        );
      })}

      <div className="px-inset-panel pb-2">
        <input
          type="search"
          aria-label="리버스 SSH 검색"
          placeholder="이름 또는 포트 검색"
          ref={searchRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onSearchKey}
          className="h-control-sm w-full rounded-md border border-separator-strong bg-surface-raised px-2 text-callout text-fg placeholder:text-fg-tertiary focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent"
        />
      </div>

      <div ref={listRef} onKeyDown={onListKey} className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-2">
        {!bridged ? null : list.isPending ? (
          <DelayedLoading>
            <p className="px-inset-panel text-callout text-fg-tertiary">불러오는 중…</p>
          </DelayedLoading>
        ) : list.isError ? (
          <div className="px-inset-panel">
            <InlineError
              component="RsshError"
              message="~/.ssh/config를 읽지 못했습니다."
              detail={list.error.message}
              onRetry={() => void list.refetch()}
              retrying={list.isFetching}
            />
          </div>
        ) : total.length === 0 ? (
          <EmptyState
            component="RsshEmpty"
            icon="rssh"
            title="리버스 SSH 항목이 없습니다"
            description="~/.ssh/config에 ProxyJump와 Port를 가진 Host를 추가하면 여기에 나타납니다."
            actions={<Button onClick={openConfig}>config 열기</Button>}
          />
        ) : groups.length === 0 ? (
          <p className="px-inset-panel text-callout text-fg-tertiary">“{query}”와 일치하는 항목이 없습니다.</p>
        ) : (
          <ul aria-label="리버스 SSH 항목">
            {groups.map((group) => {
              const key = groupKeyOf(group);
              const original = config?.groups.find((item) => groupKeyOf(item) === key) ?? group;
              return (
                <HostGroup
                  key={key}
                  group={original}
                  color={colors.get(key) ?? "var(--text-tertiary)"}
                  // 검색 중에는 결과가 있는 그룹을 모두 펼침 (지우면 원래 접힘)
                  open={searching || !collapsed.has(key)}
                  online={original.hosts.filter((host) => isOnline(host, statusOf(host.jump))).length}
                  onToggle={() => toggle(key)}
                  {...(group.name === null ? {} : { onMenu: () => void groupMenu(key) })}
                  nameEditor={
                    edit?.kind === "rename" && edit.name === group.name ? (
                      <GroupNameInput
                        initial={edit.name}
                        error={(name) => groupNameError(all, name, edit.name)}
                        onSubmit={submitEdit}
                        onCancel={() => setEdit(null)}
                      />
                    ) : undefined
                  }
                  {...dropProps(group.name)}
                >
                  {group.hosts.length === 0 ? (
                    <li className="flex h-control-sm items-center pl-7 text-caption text-fg-tertiary">
                      항목을 여기로 끌어 놓으세요
                    </li>
                  ) : (
                    group.hosts.map((host) => (
                      <HostRow
                        key={host.alias}
                        host={host}
                        online={isOnline(host, statusOf(host.jump))}
                        opened={config?.open.includes(host.alias) ?? false}
                        onOpen={open}
                        onClaude={startClaude}
                        onDragStart={dragStart(host.alias)}
                        onDragEnd={endDrag}
                        onMenu={() => void hostMenu(host)}
                      />
                    ))
                  )}
                </HostGroup>
              );
            })}
            {/* 그룹 없음이 비어 있으면 끄는 동안만 놓을 곳으로 (맨 끝: 끄는 중 목록이 밀리지 않게) */}
            {dragging !== null && !all.some((group) => group.name === null) && (
              <HostGroup
                group={{ name: null, hosts: [] }}
                color="var(--text-tertiary)"
                open={false}
                online={0}
                onToggle={() => undefined}
                {...dropProps(null)}
              >
                {null}
              </HostGroup>
            )}
            {edit?.kind === "add" && (
              <li>
                <GroupNameInput
                  initial=""
                  error={(name) => groupNameError(all, name)}
                  onSubmit={submitEdit}
                  onCancel={() => setEdit(null)}
                />
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
};
