import { useEffect, useRef, useState } from "react";
import { ElsewhereFiles } from "../workspaces/ElsewhereFiles.tsx";
import { labelMatch, type MatchRange, pathMatch } from "#shared/domain/match-highlight.mts";
import { MatchedText } from "../../components/ui/MatchedText.tsx";
import type { SessionListItem } from "#shared/domain/session.mts";
import {
  EDITOR_PALETTE_COMMANDS,
  PALETTE_COMMANDS,
  filterByLabel,
  paletteScopeOf,
  lineTargetOf,
  recentFilesFor,
  touchedFilesFor,
  recentFirst,
  sectionLimit,
  type PaletteScope,
} from "#shared/domain/palette.mts";
import { useShallow } from "zustand/react/shallow";
import { useChatStore } from "../../stores/chat.mts";
import { useEditorStore } from "../../stores/editor.mts";
import { attachFileToChat } from "../../stores/selection-bridge.mts";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { SHORTCUTS, type ShortcutId } from "#shared/shortcuts.mts";
import { Kbd } from "../../components/ui/Kbd.tsx";
import { SpotlightDialog } from "../../components/ui/SpotlightDialog.tsx";
import { ResultCount } from "../../components/ui/ResultCount.tsx";
import { cn } from "../../lib/cn.mts";
import { Icon, type IconConcept } from "../../theme/icons.tsx";
import { COMMAND_ICONS } from "./command-icons.mts";
import { usePaletteRecent } from "../../stores/palette-recent.mts";

export const PALETTE_LIST_ID = "command-palette-list";
const optionId = (index: number): string => `${PALETTE_LIST_ID}-option-${index}`;

// 입력 중 파일 검색을 몰아서 보냄
const SEARCH_DELAY_MS = 60;
// ⌘P "Claude가 수정한 파일" 최대 개수 (목업 03-05b)
const MAX_TOUCHED_FILES = 5;

type PaletteItem = {
  readonly key: string;
  readonly section: string;
  readonly icon: IconConcept;
  readonly label: string;
  readonly detail?: string;
  // 검색어와 일치한 글자 (굵게, 목업 03-05)
  readonly labelRanges?: readonly MatchRange[];
  readonly detailRanges?: readonly MatchRange[];
  readonly shortcut?: ShortcutId;
  readonly run: () => void;
  // ⌥⏎·⌥클릭: 파일을 대화에 첨부 (목업 03-05 — 열지 않고 Claude에게 바로 보여 줌)
  readonly attach?: () => void;
  // 오른쪽 끝 보조 글 (":12" 줄 이동이면 "12행")
  readonly trailing?: string;
};

type CommandPaletteProps = {
  // 처음 입력값 ("@"면 파일만, ⌘P)
  readonly initialInput: string;
  readonly onClose: () => void;
  readonly searchFiles: (query: string, limit: number) => Promise<readonly string[]>;
  readonly sessions: readonly SessionListItem[];
  // line: ⌘P ":12"로 고른 줄 (없으면 null)
  readonly onOpenFile: (path: string, line: number | null) => void;
  readonly onResume: (sessionId: string) => void;
  readonly onRunCommand: (command: ShortcutId) => void;
};

// 경로 → 파일명 · 폴더
const splitPath = (path: string): { readonly name: string; readonly dir: string } => {
  const index = path.lastIndexOf("/");
  return index < 0 ? { name: path, dir: "" } : { name: path.slice(index + 1), dir: path.slice(0, index) };
};

// 결과 없음 문구: 무엇을 찾았는지 범위대로 (목업 03-05b)
const NO_RESULT: Readonly<Record<PaletteScope, string>> = {
  all: "결과가",
  file: "파일이",
  command: "명령이",
  conversation: "대화가",
};

/**
 * 통합 커맨드 팔레트 (UX 5B, ⌘K): 파일 · 명령 · 대화를 한 목록에서
 * 접두어로 범위 좁힘: @ 파일, > 명령, # 대화
 */
export const CommandPalette: React.FC<CommandPaletteProps> = ({
  initialInput,
  onClose,
  searchFiles,
  sessions,
  onOpenFile,
  onResume,
  onRunCommand,
}) => {
  const [input, setInput] = useState(initialInput);
  const [activeIndex, setActiveIndex] = useState(0);
  const [files, setFiles] = useState<{ readonly query: string; readonly paths: readonly string[] }>({
    query: "",
    paths: [],
  });
  const listRef = useRef<HTMLUListElement>(null);
  const { scope, query } = paletteScopeOf(input);
  const fileLimit = sectionLimit(scope, "file");
  // ⌘P ":12" 줄 이동 (목업 03-05): 파일 범위에서 끝의 ":숫자"는 줄 번호, 나머지가 파일 검색어
  const { query: fileQuery, line } = scope === "file" ? lineTargetOf(query) : { query, line: null };
  // ":12"만 치면 지금 파일 안에서 줄 이동 (파일 검색 없이)
  const lineOnly = line !== null && fileQuery === "";

  // 전체 범위는 검색어가 있을 때만 파일 검색
  const wantsFiles = fileLimit > 0 && !lineOnly && (scope === "file" || query !== "");
  useEffect(() => {
    const timer = wantsFiles
      ? setTimeout(
          () => void searchFiles(fileQuery, fileLimit).then((paths) => setFiles({ query: fileQuery, paths })),
          SEARCH_DELAY_MS,
        )
      : undefined;
    return () => clearTimeout(timer);
  }, [wantsFiles, fileQuery, fileLimit, searchFiles]);

  // 실행하면 닫고 대상 동작 (닫힌 뒤 포커스가 원래 자리로 돌아감)
  const runAndClose = (run: () => void) => (): void => {
    onClose();
    run();
  };
  // 빈 검색은 최근 실행한 명령부터 (등록 순서 맨 앞 "새 창"보다 다시 쓸 명령이 먼저, VS Code·Raycast 관례)
  const recentCommands = usePaletteRecent((state) => state.recentCommands);
  const touchRecent = usePaletteRecent((state) => state.touch);
  // 편집기 명령은 텍스트 편집기가 열려 있을 때만 (없으면 실행해도 아무 일도 없음)
  const editorOpen = useEditorStore((state) => state.tabs.find((tab) => tab.key === state.active)?.kind === "text");
  const commands = editorOpen
    ? PALETTE_COMMANDS
    : PALETTE_COMMANDS.filter((id) => !EDITOR_PALETTE_COMMANDS.includes(id));
  const ordered = query === "" ? recentFirst(commands, recentCommands) : { recent: [], rest: commands };
  const commandItem =
    (section: string) =>
    (id: ShortcutId): PaletteItem => ({
      key: `command:${id}`,
      section,
      icon: COMMAND_ICONS[id],
      label: SHORTCUTS[id].label,
      labelRanges: labelMatch(SHORTCUTS[id].label, query),
      shortcut: id,
      run: runAndClose(() => {
        touchRecent(id);
        onRunCommand(id);
      }),
    });
  // ⌘P 최근 연 파일 (목업 03-05): 빈 검색이면 먼저, 검색어가 있으면 맞는 것 3개까지 결과 앞에
  const recentFiles = useEditorStore((state) => state.recent);
  const currentFile = useEditorStore((state) => state.tabs.find((tab) => tab.key === state.active && !tab.diff)?.path);
  const recent =
    scope === "file" && !lineOnly ? recentFilesFor(recentFiles, currentFile ?? null, fileQuery, fileLimit) : [];
  // 빈 검색이면 이 대화에서 Claude가 바꾼 파일도 (리뷰할 파일로 바로, 목업 03-05b)
  const touchedTurns = useChatStore(
    useShallow((state) => state.turns.flatMap((turn) => (turn.end ? [turn.end.touchedPaths] : []))),
  );
  const touched =
    scope === "file" && query === ""
      ? touchedFilesFor(touchedTurns, [...recent, ...(currentFile ? [currentFile] : [])], MAX_TOUCHED_FILES)
      : [];
  const fileItem =
    (section: string) =>
    (path: string): PaletteItem => {
      const { name, dir } = splitPath(path);
      const match = pathMatch(path, fileQuery);
      return {
        key: `file:${path}`,
        section,
        icon: "fileCode",
        label: name,
        detail: dir || "프로젝트 루트",
        labelRanges: match.name,
        ...(dir ? { detailRanges: match.dir } : {}),
        ...(line !== null ? { trailing: `${line}행` } : {}),
        run: runAndClose(() => onOpenFile(path, line)),
        attach: runAndClose(() => attachFileToChat(path as ProjectPath)),
      };
    };
  // ":12": 지금 보고 있는 파일 안에서
  const lineInCurrent: readonly PaletteItem[] =
    lineOnly && currentFile && editorOpen
      ? [
          {
            key: `line:${line}`,
            section: "줄 이동",
            icon: "fileCode",
            label: `${line}행으로 이동`,
            detail: splitPath(currentFile).name,
            run: runAndClose(() => onOpenFile(currentFile, line)),
          },
        ]
      : [];
  const items: readonly PaletteItem[] = [
    ...lineInCurrent,
    ...recent.map(fileItem("최근 연 파일")),
    ...touched.map(fileItem("Claude가 수정한 파일")),
    ...(wantsFiles && files.query === fileQuery ? files.paths.slice(0, fileLimit) : [])
      .filter((path) => !recent.includes(path) && !touched.includes(path))
      .map(fileItem(recent.length > 0 && fileQuery !== "" ? "일치 결과" : "파일")),
    ...[
      ...ordered.recent.map(commandItem("최근 사용")),
      ...filterByLabel(ordered.rest, (id) => SHORTCUTS[id].label, query).map(commandItem("명령")),
    ].slice(0, sectionLimit(scope, "command")),
    ...filterByLabel(
      sessions.filter((session) => !session.archived),
      (session) => `${session.title} ${session.firstPrompt ?? ""}`,
      query,
    )
      .slice(0, sectionLimit(scope, "conversation"))
      .map((session): PaletteItem => ({
        key: `session:${session.sessionId}`,
        section: "대화",
        icon: "sessions",
        label: session.title,
        labelRanges: labelMatch(session.title, query),
        ...(session.firstPrompt && session.firstPrompt !== session.title
          ? { detail: session.firstPrompt, detailRanges: labelMatch(session.firstPrompt, query) }
          : {}),
        run: runAndClose(() => onResume(session.sessionId)),
      })),
  ];
  // 파일 검색이 이 검색어로 아직 안 돌아왔으면 "없음"이라 말하지 않음 (입력할 때마다 빈 상태가 깜빡이지 않게)
  const filesPending = wantsFiles && files.query !== fileQuery;
  const active = Math.min(activeIndex, items.length - 1);

  // 키보드로 옮긴 항목이 보이도록
  useEffect(() => {
    listRef.current?.querySelector(`#${CSS.escape(optionId(active))}`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const onKeyDown = (event: React.KeyboardEvent): void => {
    const move = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    const choose = event.key === "Enter" && !event.nativeEvent.isComposing;
    (move !== 0 || choose) && event.preventDefault();
    move !== 0 && items.length > 0 && setActiveIndex((active + move + items.length) % items.length);
    // ⌥⏎: 첨부할 수 있는 항목(파일)이면 첨부, 아니면 평소처럼 실행
    const item = items[active];
    choose && (event.altKey && item?.attach ? item.attach() : item?.run());
  };

  return (
    <SpotlightDialog onClose={onClose} label="명령 팔레트">
      <div data-component="CommandPalette" className="flex flex-col">
        <div className="flex h-bar-lg items-center gap-2 px-inset-card">
          <Icon concept="toolGrep" size={16} className="text-fg-tertiary" />
          <input
            autoFocus
            aria-label="팔레트 검색"
            role="combobox"
            aria-expanded
            aria-controls={PALETTE_LIST_ID}
            aria-activedescendant={items.length > 0 ? optionId(active) : undefined}
            placeholder="파일, 명령, 대화 검색"
            value={input}
            onChange={(event) => {
              setInput(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={onKeyDown}
            className="min-w-0 flex-1 bg-transparent text-title-2 font-regular outline-none placeholder:text-fg-tertiary"
          />
        </div>
        <div className="h-px bg-separator" />
        <ResultCount count={items.length} query={query} />
        <ul
          ref={listRef}
          id={PALETTE_LIST_ID}
          role="listbox"
          aria-label="검색 결과"
          className="flex max-h-(--palette-list-max-h) flex-col overflow-y-auto p-2"
        >
          {items.length === 0 &&
            !filesPending &&
            (query ? (
              // 결과 없음 (목업 03-05b): 무엇이 없는지 + 왜 (파일은 생성 폴더를 건너뜀)
              <li data-component="PaletteEmpty" className="flex flex-col items-center gap-1 px-4 py-6 text-center">
                <Icon concept="toolGrep" size={20} className="text-fg-tertiary" />
                <span className="text-headline text-fg">
                  {lineOnly
                    ? "줄로 이동할 파일이 열려 있지 않습니다"
                    : `‘${query}’와 일치하는 ${NO_RESULT[scope]} 없습니다`}
                </span>
                {(scope === "file" || scope === "all") && !lineOnly && (
                  <span className="text-callout text-fg-secondary">
                    node_modules·dist·build 같은 생성 폴더는 검색하지 않습니다.
                  </span>
                )}
                {(scope === "file" || scope === "all") && !lineOnly && (
                  <ElsewhereFiles query={fileQuery} onDone={onClose} />
                )}
              </li>
            ) : (
              <li className="px-4 py-4 text-center text-callout text-fg-tertiary">검색어를 입력하세요</li>
            ))}
          {items.map((item, index) => (
            <li key={item.key} role="presentation" className="flex flex-col">
              {item.section !== items[index - 1]?.section && (
                <span aria-hidden className="px-4 pt-2 pb-1 text-caption text-fg-tertiary">
                  {item.section}
                </span>
              )}
              <div
                id={optionId(index)}
                role="option"
                aria-selected={index === active}
                onMouseMove={() => index !== active && setActiveIndex(index)}
                onClick={(event) => (event.altKey && item.attach ? item.attach() : item.run())}
                className={cn(
                  "flex min-h-control-lg cursor-default items-center gap-2 rounded-md px-4 py-1",
                  index === active && "bg-accent-subtle",
                )}
              >
                <Icon concept={item.icon} size={16} className="shrink-0 text-fg-secondary" />
                <span className="min-w-0 truncate text-body text-fg">
                  <MatchedText text={item.label} ranges={item.labelRanges} className="text-accent" />
                </span>
                {item.detail && (
                  <span className="min-w-0 flex-1 truncate text-caption text-fg-tertiary">
                    <MatchedText text={item.detail} ranges={item.detailRanges} className="text-fg" />
                  </span>
                )}
                <span className="flex-1" />
                {item.trailing && (
                  <span className="shrink-0 text-caption text-fg-tertiary numeric">{item.trailing}</span>
                )}
                {item.shortcut && <Kbd shortcut={item.shortcut} className="shrink-0 bg-transparent" />}
              </div>
            </li>
          ))}
        </ul>
        <div className="flex h-bar-sm items-center gap-stack-md border-t border-separator px-inset-card text-caption text-fg-tertiary">
          <span>↑↓ 이동</span>
          <span>⏎ 열기</span>
          {/* 고른 항목이 파일일 때만 (명령·대화엔 첨부가 없음) */}
          {items[active]?.attach && <span data-component="PaletteAttachHint">⌥⏎ 채팅에 첨부</span>}
          {scope === "file" && <span>:12 줄 이동</span>}
          <span>@ 파일 · &gt; 명령 · # 대화</span>
          <span className="flex-1" />
          <span>Esc 닫기</span>
        </div>
      </div>
    </SpotlightDialog>
  );
};
