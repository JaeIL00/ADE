import { useNow } from "../../lib/use-now.mts";
import { moveListFocus } from "../../lib/list-keys.mts";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ProjectPath } from "#shared/domain/brand.mts";
import {
  type CommitFile,
  type GitBranch,
  type GitLogEntry,
  RECENT_COMMITS,
  hasMoreCommits,
  nextCommitCount,
} from "#shared/domain/git.mts";
import { errorToast, useToast } from "../../components/ui/Toast.tsx";
import { copyText } from "../../lib/clipboard.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { cn } from "../../lib/cn.mts";
import { FileIcon } from "../explorer/FileIcon.tsx";
import { Disclosure } from "../../components/ui/Disclosure.tsx";
import { type WorkspaceClient, useGitLog } from "../../queries/fs.mts";
import { Icon } from "../../theme/icons.tsx";
import { commitTimeLabel } from "./git-model.mts";

/**
 * 최근 커밋 (GT-10, 목업 08 "섹션 헤더 · 최근 커밋"): 접이식 섹션, 행은 푸시 안 됨 표시 · 짧은 해시 · 제목 · 시각
 * 툴팁에 전체 제목 · 작성자 · 날짜 · 전체 해시. 누르면 변경 파일을 펼치고, 파일을 누르면 그 커밋의 diff
 * 우클릭은 해시·메시지 복사 (목업 08-16, 네이티브 메뉴 D3), 끝에서 "더 보기"로 10개씩
 */
// 변경 종류 글자·색 (파일 행 Git 배지와 같은 색)
const CHANGE_BADGE: Readonly<Record<CommitFile["change"], { readonly letter: string; readonly className: string }>> = {
  added: { letter: "A", className: "text-git-added" },
  modified: { letter: "M", className: "text-git-modified" },
  deleted: { letter: "D", className: "text-git-deleted" },
  renamed: { letter: "R", className: "text-git-renamed" },
};

// 펼친 커밋의 변경 파일 (목업 08 "커밋 변경 파일"): 누르면 그 커밋의 diff (이전 ↔ 이 커밋, 읽기 전용)
const CommitFiles: React.FC<{
  readonly client: WorkspaceClient;
  readonly hash: string;
  readonly shortHash: string;
  readonly onOpenDiff: (path: ProjectPath, hash: string, shortHash: string) => void;
}> = ({ client, hash, shortHash, onOpenDiff }) => {
  // 커밋의 파일 목록은 바뀌지 않음: 한 번 읽으면 그대로
  const files = useQuery({
    queryKey: ["git", "commitFiles", hash],
    queryFn: async () => {
      const result = await client.request("git.commitFiles", { hash });
      return result.ok ? result.value : [];
    },
    staleTime: Number.POSITIVE_INFINITY,
  });
  return files.isPending ? (
    <p className="py-1 pl-inset-content text-caption text-fg-tertiary">불러오는 중…</p>
  ) : (
    <ul aria-label={`${shortHash} 변경 파일`} data-icon-zone="pointer" className="flex flex-col">
      {(files.data ?? []).map((file) => {
        const name = file.path.split("/").at(-1) ?? file.path;
        const dir = file.path.includes("/") ? file.path.slice(0, file.path.lastIndexOf("/")) : "";
        const badge = CHANGE_BADGE[file.change];
        return (
          <li key={file.path}>
            <button
              type="button"
              data-component="CommitFileRow"
              data-list-row
              title={file.path}
              onClick={() => onOpenDiff(file.path, hash, shortHash)}
              className="flex h-tree-row w-full items-center gap-2 pr-inset-panel pl-inset-content text-left text-callout text-fg hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
            >
              <FileIcon quiet name={name} isDir={false} expanded={false} className="size-6" />
              <span className="min-w-0 shrink truncate">{name}</span>
              {dir && <span className="min-w-0 flex-1 truncate text-caption text-fg-tertiary">{dir}</span>}
              {!dir && <span className="flex-1" />}
              <span className={cn("w-6 shrink-0 text-center text-caption font-semibold", badge.className)}>
                {badge.letter}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
};

export const RecentCommits: React.FC<{
  readonly client: WorkspaceClient;
  readonly branch: GitBranch;
  readonly triggerClassName: string;
  readonly onOpenCommitDiff: (path: ProjectPath, hash: string, shortHash: string) => void;
}> = ({ client, branch, triggerClassName, onOpenCommitDiff }) => {
  const [count, setCount] = useState(RECENT_COMMITS);
  const commits = useGitLog(client, true, count);
  // 더 보기 뒤 포커스: 버튼이 사라져도(다 불러옴) 포커스가 문서로 빠지지 않게 새로 온 첫 커밋으로
  const listRef = useRef<HTMLUListElement>(null);
  const focusFrom = useRef<number | null>(null);
  useEffect(() => {
    const from = focusFrom.current;
    const row =
      from !== null && commits.length > from
        ? listRef.current?.querySelectorAll("[data-component=CommitRow]")[from]
        : null;
    const ready = row instanceof HTMLElement;
    ready && row.focus();
    ready && (focusFrom.current = null);
  }, [commits.length]);
  // 펼친 커밋 하나 (목업 08 "커밋 행 / 선택 · 펼침")
  const [expanded, setExpanded] = useState<string | null>(null);
  // 우클릭 메뉴가 열린 커밋: 행에 테두리 (목업 03-06·10-04와 같은 메뉴 대상 표시)
  const [menuTarget, setMenuTarget] = useState<string | null>(null);
  const toast = useToast();
  const openMenu = async (commit: GitLogEntry): Promise<void> => {
    setMenuTarget(commit.hash);
    const result = hasAdeBridge()
      ? await window.ade.invoke("contextMenu.popup", {
          items: [
            { type: "item", id: "hash", label: "해시 복사" },
            { type: "item", id: "message", label: "메시지 복사" },
          ],
        })
      : null;
    setMenuTarget(null);
    const id = result?.ok ? result.value.id : null;
    const copied = id ? await copyText(id === "hash" ? commit.hash : commit.subject) : null;
    copied !== null &&
      toast.add(
        copied
          ? {
              title: id === "hash" ? "커밋 해시 복사함" : "커밋 메시지 복사함",
              type: "success",
              ...(id === "hash" ? { description: commit.shortHash } : {}),
            }
          : // 실패는 오류 토스트 (닫을 때까지 유지 — 완료와 같은 모양이면 놓침)
            errorToast("복사하지 못했습니다."),
      );
  };
  // 흐르는 지금 ("N분 전"이 다시 그려질 일이 없으면 멈춰 있던 것, MM)
  const now = new Date(useNow());
  // upstream이 있으면 앞의 ahead개가 아직 푸시하지 않은 커밋 (선형 이력 기준)
  const unpushed = branch.upstream ? branch.ahead : 0;
  return commits.length === 0 ? null : (
    <Disclosure
      triggerClassName={triggerClassName}
      summary={<span className="text-caption font-semibold">최근 커밋 ({commits.length})</span>}
    >
      {/* ↑↓·Home/End: 커밋·펼친 파일·더 보기 행 사이 (앱 목록 공통 키) */}
      <ul
        ref={listRef}
        aria-label="최근 커밋"
        className="flex flex-col"
        onKeyDown={(event) => moveListFocus(event, "[data-list-row]")}
      >
        {commits.map((commit, index) => (
          <li key={commit.hash} className="flex flex-col">
            <button
              type="button"
              data-component="CommitRow"
              data-list-row
              aria-expanded={expanded === commit.hash}
              title={`${commit.subject}\n${commit.author} · ${new Date(commit.time * 1000).toLocaleString("ko-KR")}\n${commit.hash}`}
              onClick={() => setExpanded((current) => (current === commit.hash ? null : commit.hash))}
              onContextMenu={(event) => {
                event.preventDefault();
                void openMenu(commit);
              }}
              className={cn(
                "flex h-tree-row w-full items-center gap-2 pr-inset-panel pl-inset-card text-left text-callout text-fg hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
                expanded === commit.hash && "bg-selected-inactive",
                menuTarget === commit.hash && "outline-2 -outline-offset-2 outline-accent",
              )}
            >
              <span className="flex w-3 shrink-0 justify-center text-fg-tertiary">
                {index < unpushed && (
                  <span title="푸시 안 됨" className="flex">
                    <Icon concept="push" size={12} />
                    <span className="sr-only">푸시 안 됨</span>
                  </span>
                )}
              </span>
              {/* 해시는 보조 정보: 제목(12px)보다 작게 (코드 크기 13px이면 해시가 제목보다 커 보였음) */}
              <span className="shrink-0 font-mono text-caption text-fg-tertiary">{commit.shortHash}</span>
              <span className="min-w-0 flex-1 truncate">{commit.subject}</span>
              <span className="shrink-0 text-caption text-fg-tertiary numeric">
                {commitTimeLabel(commit.time, now)}
              </span>
            </button>
            {expanded === commit.hash && (
              <CommitFiles
                client={client}
                hash={commit.hash}
                shortHash={commit.shortHash}
                onOpenDiff={onOpenCommitDiff}
              />
            )}
          </li>
        ))}
        {/* 더 보기 (목업 08-16): 요청한 만큼 다 왔으면 더 있을 수 있음 — 10개씩, 상한 100 */}
        {hasMoreCommits(commits.length, count) && (
          <li>
            <button
              type="button"
              data-component="MoreCommits"
              data-list-row
              onClick={() => {
                focusFrom.current = commits.length;
                setCount(nextCommitCount(count));
              }}
              className="flex h-tree-row w-full items-center pr-inset-panel pl-inset-card text-left text-callout text-fg-secondary hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
            >
              <span className="w-3 shrink-0" />
              <span className="pl-2">더 보기</span>
            </button>
          </li>
        )}
      </ul>
    </Disclosure>
  );
};
