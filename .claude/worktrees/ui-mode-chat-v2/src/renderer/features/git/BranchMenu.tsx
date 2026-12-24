import { useState } from "react";
import { openNewWorkspaceSheet } from "../workspaces/use-workspaces.mts";
import type { GitBranch, GitBranches } from "#shared/domain/git.mts";
import { Button } from "../../components/ui/Button.tsx";
import { MatchedText } from "../../components/ui/MatchedText.tsx";
import { fuzzyMatch } from "#shared/domain/match-highlight.mts";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/Popover.tsx";
import { cn } from "../../lib/cn.mts";
import { Icon } from "../../theme/icons.tsx";
import { commitTimeLabel } from "./git-model.mts";
import type { BranchActions } from "./use-branch-actions.mts";

type Item =
  | {
      readonly kind: "local";
      readonly name: string;
      readonly current: boolean;
      readonly ahead: number;
      readonly time: number;
    }
  | { readonly kind: "remote"; readonly name: string; readonly time: number };

// 이름 검색 (대소문자 무시, 글자 순서대로 들어 있으면 일치 — "fl"이 "feat/login"에 맞음)
const fuzzy = (name: string, query: string): boolean => {
  const target = name.toLowerCase();
  return (
    [...query.toLowerCase()].reduce<number>((from, char) => {
      const found = from < 0 ? -1 : target.indexOf(char, from);
      return found < 0 ? -1 : found + 1;
    }, 0) >= 0
  );
};

const itemsOf = (branches: GitBranches, query: string): readonly Item[] => [
  ...branches.local
    .filter((branch) => fuzzy(branch.name, query))
    .map((branch): Item => ({
      kind: "local",
      name: branch.name,
      current: branch.current,
      ahead: branch.ahead,
      time: branch.time,
    })),
  ...branches.remote
    .filter((branch) => fuzzy(branch.name, query))
    .map((branch): Item => ({ kind: "remote", name: branch.name, time: branch.time })),
];

type BranchMenuProps = {
  readonly branch: GitBranch;
  readonly actions: BranchActions;
  // Claude가 작업 중이면 전환 전에 확인 (작업 중인 파일이 바뀜)
  readonly busy: boolean;
  readonly triggerClassName: string;
  readonly triggerLabel: string;
  // 트리거의 data-component (탐색기 범위 머리 "BranchCapsule")
  readonly triggerComponent: string;
  readonly children: React.ReactNode;
};

/**
 * 브랜치 메뉴 (GT-09, 목업 08): 검색 · 로컬/원격 · 현재 브랜치 체크와 앞섬 · 새 브랜치 만들기
 * 로컬은 전환, 원격은 같은 이름의 로컬 추적 브랜치를 만들어 전환. 실패는 메뉴 안에 원인 + 다음 행동
 */
export const BranchMenu: React.FC<BranchMenuProps> = ({
  branch,
  actions,
  busy,
  triggerClassName,
  triggerLabel,
  triggerComponent,
  children,
}) => {
  const [open, setOpen] = useState(false);
  const [branches, setBranches] = useState<GitBranches | null>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState<string | null>(null);
  const [pending, setPending] = useState<Item | null>(null);
  const items = branches ? itemsOf(branches, query) : [];
  const current = Math.min(active, Math.max(0, items.length - 1));

  const onOpenChange = (next: boolean): void => {
    setOpen(next);
    // 열 때마다 새로 읽음: 지난 목록(예: 그때의 "현재" 표시)을 잠깐이라도 보이면 ⏎가 옛 상태로 동작함
    next && setBranches(null);
    next && void actions.load().then(setBranches);
    next && setQuery("");
    next && setActive(0);
    next && setError(null);
    next && setCreating(null);
    next && setPending(null);
  };
  const run = async (task: Promise<string | null>): Promise<void> => {
    const failed = await task;
    setError(failed);
    failed === null && setOpen(false);
  };
  const choose = (item: Item | undefined): void => {
    const switching = item && !(item.kind === "local" && item.current);
    switching && busy && pending !== item && setPending(item);
    switching && (!busy || pending === item) && void run(actions.switchTo(item.name, item.kind === "remote"));
  };
  const onKeyDown = (event: React.KeyboardEvent): void => {
    const move = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    const enter = event.key === "Enter" && !event.nativeEvent.isComposing;
    (move !== 0 || enter) && event.preventDefault();
    move !== 0 && items.length > 0 && setActive((current + move + items.length) % items.length);
    enter && choose(items[current]);
  };
  const now = new Date();
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        aria-label={triggerLabel}
        title="브랜치 전환"
        data-component={triggerComponent}
        className={triggerClassName}
      >
        {children}
      </PopoverTrigger>
      <PopoverContent side="bottom" material="solid" className="w-(--branch-menu-w) gap-stack-sm" aria-label="브랜치">
        {creating !== null ? (
          // 새 브랜치: 메뉴 자리가 이름 입력으로 (기준은 지금 브랜치, ⏎ 만들고 전환)
          <form
            className="flex flex-col gap-1"
            onSubmit={(event) => {
              event.preventDefault();
              creating.trim() && void run(actions.create(creating.trim()));
            }}
          >
            <input
              autoFocus
              aria-label="새 브랜치 이름"
              placeholder="새 브랜치 이름"
              value={creating}
              onChange={(event) => setCreating(event.target.value)}
              onKeyDown={(event) => {
                // Esc는 팝오버를 닫지 않고 목록으로 돌아감
                const back = event.key === "Escape";
                back && event.preventDefault();
                back && event.stopPropagation();
                back && setCreating(null);
              }}
              className="h-control-sm rounded-md border border-separator-strong bg-surface-raised px-2 text-callout text-fg placeholder:text-fg-tertiary focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent"
            />
            <span className="text-caption text-fg-tertiary">{branch.head}에서 · ⏎ 만들고 전환 · Esc 목록으로</span>
          </form>
        ) : (
          <>
            <input
              autoFocus
              type="search"
              aria-label="브랜치 검색"
              placeholder="브랜치 검색"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
              className="h-control-sm rounded-md border border-separator-strong bg-surface-raised px-2 text-callout text-fg placeholder:text-fg-tertiary focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent"
            />
            <ul
              role="listbox"
              aria-label="브랜치 목록"
              className="flex max-h-(--palette-list-max-h) flex-col overflow-y-auto"
            >
              {branches === null && <li className="px-2 py-1 text-caption text-fg-tertiary">불러오는 중…</li>}
              {branches !== null && items.length === 0 && (
                <li className="px-2 py-1 text-caption text-fg-tertiary">맞는 브랜치가 없습니다</li>
              )}
              {items.map((item, index) => (
                <li key={`${item.kind}:${item.name}`} role="presentation" className="flex flex-col">
                  {item.kind !== items[index - 1]?.kind && (
                    <span aria-hidden className="px-2 pt-1 pb-px text-caption text-fg-tertiary">
                      {item.kind === "local" ? "로컬" : "원격"}
                    </span>
                  )}
                  <div
                    role="option"
                    aria-selected={index === current}
                    aria-current={item.kind === "local" && item.current ? "true" : undefined}
                    onMouseMove={() => index !== current && setActive(index)}
                    onClick={() => choose(item)}
                    className={cn(
                      "flex h-control-sm cursor-default items-center gap-2 rounded-md px-2 text-callout",
                      index === current && "bg-accent-subtle",
                    )}
                  >
                    <span className="flex w-3 shrink-0 justify-center text-accent">
                      {item.kind === "local" && item.current && <Icon concept="checked" size={12} />}
                    </span>
                    {/* 왜 맞았는지 (목업 08-15 "일치 글자 굵게" — "fl"이 feat/login의 어느 글자인지) */}
                    <span className="min-w-0 flex-1 truncate">
                      <MatchedText text={item.name} ranges={fuzzyMatch(item.name, query)} className="text-fg" />
                    </span>
                    {item.kind === "local" && item.ahead > 0 && (
                      <span className="shrink-0 text-caption text-fg-tertiary numeric">↑{item.ahead}</span>
                    )}
                    <span className="shrink-0 text-caption text-fg-tertiary numeric">
                      {item.kind === "local" && item.current ? "현재" : commitTimeLabel(item.time, now)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
            {pending && (
              // Claude 작업 중 확인 (목업 08): 전환하면 Claude가 다루던 파일이 바뀜
              <div
                role="alert"
                className="flex flex-col gap-1 rounded-md bg-warning-subtle px-2 py-1 text-caption text-fg"
              >
                <span>Claude가 작업 중입니다. {pending.name} 브랜치로 전환하면 작업 중인 파일이 바뀝니다.</span>
                <span className="flex justify-end gap-1">
                  <Button size="sm" variant="plain" onClick={() => setPending(null)}>
                    취소
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => choose(pending)}>
                    그래도 전환
                  </Button>
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => setCreating("")}
              className="flex h-control-sm items-center gap-2 rounded-md px-2 text-left text-callout text-fg hover:bg-hover"
            >
              <Icon concept="branchNew" size={12} className="text-fg-secondary" />새 브랜치 만들기…
            </button>
            {/* 지금 대화를 멈추지 않고 다른 브랜치에서 동시에 (설계 PARALLEL-WORKTREE-UX 6.1) */}
            <button
              type="button"
              data-component="BranchMenuNewWorkspace"
              onClick={() => {
                setOpen(false);
                openNewWorkspaceSheet("");
              }}
              className="flex h-control-sm items-center gap-2 rounded-md px-2 text-left text-callout text-fg hover:bg-hover"
            >
              <Icon concept="workspaceNew" size={12} className="text-fg-secondary" />새 작업 공간에서 동시에 작업…
            </button>
          </>
        )}
        {error && (
          <p role="alert" className="text-caption text-danger">
            {error}
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
};
