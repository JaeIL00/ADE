import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useChatScope } from "../../stores/scope.mts";
import { onChatEvent } from "../../ipc/main-events.mts";
import { useComposerDraft } from "../../stores/composer-draft.mts";
import { ComposerTargetChip } from "../workspaces/ScopeHead.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Tooltip } from "../../components/ui/Tooltip.tsx";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { type InterruptTrigger, useChatStore } from "../../stores/chat.mts";
import { useRewindStore } from "../../stores/rewind.mts";
import {
  clearComposerFocus,
  insertedText,
  restoredText,
  returnedText,
  useComposerFocus,
} from "../../stores/composer-focus.mts";
import { type ChatSettings, nextPermissionMode, useChatConfigStore } from "../../stores/chat-config.mts";
import type { Attachment } from "#shared/domain/attachment.mts";
import { activeFileCoverage, hasSendable, isLargePaste, terminalAttachment } from "#shared/domain/attachment.mts";
import {
  type AppCommand,
  type SkillEntry,
  appCommandOf,
  applyInlineSkill,
  blocksUnknownCommand,
  commandNameOf,
  filterSkills,
  inlineSkillQueryOf,
  skillQueryOf,
} from "#shared/domain/skill.mts";
import { applyMention, mentionQueryOf } from "#shared/domain/file-search.mts";
import { triggerOptionId } from "../../components/ui/TriggerMenu.tsx";
import { AttachmentTray } from "./AttachmentTray.tsx";
import { entersChips } from "./chip-keys.mts";
import type { ActiveFile } from "./use-active-file.mts";
import {
  addAttachmentToChat,
  addSelectionToChat,
  readFocusedSelection,
  readFocusedTerminalSelection,
} from "../../stores/selection-bridge.mts";
import { SKILL_MENU_ID, SKILL_MENU_LIMIT, SkillArgHint, SkillPalette, SkillPaletteEmpty } from "./SkillPalette.tsx";
import { FILE_MENU_ID, FILE_MENU_LIMIT, FileMentionMenu } from "./FileMentionMenu.tsx";
import { ConfigBar } from "./ConfigBar.tsx";
import { PERMISSION_LABEL } from "../settings/settings-model.mts";
import { Icon } from "../../theme/icons.tsx";
import { queuedSummary } from "./queued-lines.mts";
import { formatDuration } from "#shared/domain/jobs.mts";
import { MemoryModeBar } from "./MemoryModeBar.tsx";
import { cn } from "../../lib/cn.mts";
import type { MemoryScope } from "#shared/domain/memory.mts";
import { useLimitState } from "../usage/use-limit.mts";
import { parallelSubagentProgress } from "../chat/tool-groups.mts";
import { progressLabel } from "../chat/tool-summary.mts";
import { COMPACTING_STATUS } from "#shared/domain/agent.mts";
import { useTurnActions } from "../chat/turn-actions.mts";
import { approvalWaitLabel } from "../chat/approval-queue.mts";

// ⇧Tab 권한 모드 표시 시간 (목업 07-12 "1.2초")
const MODE_FLASH_MS = 1200;

type ComposerProps = {
  readonly onSend: (text: string) => void;
  // 누른 곳 (목업 05-09: 중단 구분선 "사용자가 중단함 · ⌘.")
  readonly onInterrupt: (trigger: InterruptTrigger) => void;
  readonly onConfigChange: (patch: Partial<ChatSettings>) => void;
  readonly disabled?: boolean;
  // 막힌 이유 (입력창 안내, 없으면 연결 중)
  readonly disabledText?: string;
  // 첨부 (M3-04): 목록은 채팅 패널 드롭 영역과 공유
  readonly attachments?: readonly Attachment[];
  readonly onAttachFiles?: (files: readonly File[]) => void;
  readonly onPickFiles?: () => void;
  readonly onRemoveAttachment?: (id: string) => void;
  // 큰 텍스트 붙여넣기 → 텍스트 첨부 (4.5)
  readonly onAttachText?: (text: string) => void;
  // 보고 있는 파일 자동 첨부: 칩을 눌러 켜고 끔
  readonly activeFile?: ActiveFile | null;
  readonly onToggleActiveFile?: () => void;
  // 스킬 팔레트 목록 (M3-05)
  readonly skills?: readonly SkillEntry[];
  // 앱 명령 실행 (/permissions·/clear·/resume — Claude에게 보내지 않고 앱 화면으로)
  readonly onAppCommand?: (command: AppCommand) => void;
  // # 메모리 (목업 14-11): CLAUDE.md 끝에 규칙 한 줄 저장, 성공하면 true (없으면 # 모드 없음)
  readonly onSaveMemory?: (scope: MemoryScope, text: string) => Promise<boolean>;
  // 메모리 모드를 열 때 프로젝트 CLAUDE.md가 Git에 추적되는지 (목업 14-11 "Git에 포함")
  readonly checkMemoryTracked?: () => Promise<boolean>;
  // @ 파일 멘션 검색 (UX 4): 없으면 멘션 메뉴를 열지 않음
  readonly searchFiles?: (query: string, limit: number) => Promise<readonly string[]>;
};

// 입력 중 검색 요청을 몰아서 보냄
const SEARCH_DELAY_MS = 60;

// 보내기·중단 원형 버튼 (DS 11.10 28px 원형)
const ROUND_BUTTON = "size-control-md rounded-full px-0";

// 진행 표시: 경과 시간 (1초마다)
const RUNNING_PLACEHOLDER = "이어서 보낼 메시지 · 응답이 끝나면 보냅니다";

const useElapsed = (running: boolean): number => {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = running ? setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000) : undefined;
    return () => {
      clearInterval(timer);
      setElapsed(0);
    };
  }, [running]);
  return elapsed;
};

/**
 * 입력창 (목업 Composer, M2-11에서 설정 바·권한 모드 추가): ⏎ 전송 · ⇧⏎ 줄바꿈
 */
export const Composer: React.FC<ComposerProps> = ({
  onSend,
  onInterrupt,
  onConfigChange,
  disabled = false,
  disabledText = "Claude 연결 중…",
  attachments = [],
  onAttachFiles,
  onPickFiles,
  onRemoveAttachment,
  onAttachText,
  activeFile = null,
  onToggleActiveFile,
  skills = [],
  onAppCommand,
  onSaveMemory,
  checkMemoryTracked,
  searchFiles,
}) => {
  const [text, setText] = useState("");
  // # 메모리 모드: 빈 입력에 #을 치면 접두어가 칩이 됨 (CLI와 같은 접두어·같은 뜻), 저장 위치 기본은 프로젝트
  const [memory, setMemory] = useState<{ readonly scope: MemoryScope } | null>(null);
  // 프로젝트 CLAUDE.md가 Git에 추적되는지 (모드를 열 때마다 다시 확인)
  const [memoryTracked, setMemoryTracked] = useState(false);
  // 커서 위치 (@ 멘션은 커서 앞 글자로 판단), 선택 후 옮길 위치
  const [caret, setCaret] = useState(0);
  // ⇧Tab으로 권한 모드를 바꾸면 화면 읽기 프로그램에 알림 (편집·명령을 묻지 않는 모드로 모르게 바뀌지 않게)
  const [modeAnnouncement, setModeAnnouncement] = useState("");
  // 화면에도 잠깐 (목업 07-12): 같은 모드로 두 번 바꿔도 다시 뜨게 번호를 함께
  const [modeFlash, setModeFlash] = useState<{ readonly label: string; readonly key: number } | null>(null);
  useEffect(() => {
    const timer = modeFlash ? setTimeout(() => setModeFlash(null), MODE_FLASH_MS) : null;
    return () => {
      timer !== null && clearTimeout(timer);
    };
  }, [modeFlash]);
  const pendingCaret = useRef<number | null>(null);
  const [fileResults, setFileResults] = useState<{ readonly query: string; readonly paths: readonly string[] }>({
    query: "",
    paths: [],
  });
  // 팔레트: 강조 항목, Esc로 닫은 입력값 (같은 입력에서는 다시 열지 않음)
  const [activeIndex, setActiveIndex] = useState(0);
  const [dismissedAt, setDismissedAt] = useState<string | null>(null);
  const running = useChatStore((state) => state.running);
  const chatApi = useChatStore.useApi();
  const rewindApi = useRewindStore.useApi();
  const composerDraftApi = useComposerDraft.useApi();
  // 지난 대화를 열고 아직 보내기 전 (목업 10-07b): 다음 메시지가 새 대화가 아니라 이 대화를 이어감을 미리 알림
  const resumedUnsent = useChatStore((state) => state.resumed !== null && state.session === null);
  const queued = useChatStore((state) => state.queued);
  // 세션 시작 전(응답 중이 아님)이면 대기가 아니라 준비 중: 새 대화면 대화에 이미 보이므로 숨기고, 이어 가는 대화면 "세션 준비 중"
  const firstStart = useChatStore((state) => !state.running && state.turns.length === 0 && state.session === null);
  // 세션이 아직 한 번도 시작하지 않음 (턴 사이 잠깐 응답 중이 아닌 때와 구분 — 대기 줄이 "준비 중"으로 깜빡이지 않게)
  const preparing = useChatStore((state) => !state.running && state.session === null);
  const queuedView = queued.length > 0 && !firstStart ? queuedSummary(queued, preparing) : null;
  // 진행 중인 도구 한 줄 (PRD 6.3: 현재 도구 + 대상), 경로는 프로젝트 기준
  const root = useTurnActions()?.root;
  const current = useChatStore((state) => {
    const turn = state.turns.at(-1);
    const tool =
      turn && !turn.end
        ? Object.values(turn.tools)
            .filter((entry) => entry.result === null)
            .at(-1)?.tool
        : undefined;
    // 승인을 기다리면 작업 중이 아니라 사용자를 기다리는 중 (질문의 "답변 대기"와 같은 문법, K·AH)
    // 여러 건이면 몇 건인지 (목업 06-06 "승인 대기 중 2건")
    const waiting = approvalWaitLabel(state.approvals.filter((approval) => approval.status === "pending").length);
    // 서브에이전트 여럿이 함께 돌면 마지막 하나가 아니라 묶음 진행 (목업 14-16)
    const parallel = turn && !turn.end ? parallelSubagentProgress(turn.tools) : null;
    // API 재시도 중이면 생각 중이 아니라 기다리는 중 (목업 05-08 "재시도 대기 2/10")
    const retrying = state.retry
      ? `재시도 대기 ${state.retry.attempt}${state.retry.maxRetries > 0 ? `/${state.retry.maxRetries}` : "회째"}`
      : null;
    // 대화를 요약하는 중 (/compact·자동 압축, 목업 05-13): 생각 중이 아니라 무엇을 하는지
    const compacting = state.status === COMPACTING_STATUS ? COMPACTING_STATUS : null;
    return waiting ?? retrying ?? compacting ?? parallel ?? (tool ? progressLabel(tool, root) : null);
  });

  const permissionMode = useChatConfigStore((state) => state.settings.permissionMode);
  const elapsed = useElapsed(running);
  const ref = useRef<HTMLTextAreaElement>(null);
  // Esc Esc: 마지막으로 되감을 수 있는 턴의 되감기 시트 (CLI와 동일, DS 11.21)
  const lastEscape = useRef(0);
  const openRewind = (): void => {
    const target = chatApi.getState().turns.findLast((turn) => turn.userMessageId !== null && turn.end !== null);
    target && rewindApi.getState().open(target.id);
  };

  // 메뉴 명령은 보이는 대화 탭의 입력창만
  const chatScope = useChatScope();
  // 끝난 승인·질문 카드 등 다른 곳에서 온 포커스 요청
  const focusRequested = useComposerFocus((state) => state.pending);
  const restoreRequested = useComposerFocus((state) => state.restore);
  const insertRequested = useComposerFocus((state) => state.insert);
  const returned = useComposerFocus((state) => state.returned);
  // 입력창 커서가 아직 유효한지 (다른 입력칸으로 옮겨 가면 끝에 붙임)
  const caretLive = useRef(false);
  useEffect(() => {
    const field = ref.current;
    const value = field?.value ?? "";
    const restore = !focusRequested
      ? null
      : returned
        ? returnedText(restoredText(value, restoreRequested) ?? value, returned)
        : restoredText(value, restoreRequested);
    const inserted =
      focusRequested && insertRequested
        ? insertedText(
            value,
            field && caretLive.current ? field.selectionStart : value.length,
            field && caretLive.current ? field.selectionEnd : value.length,
            insertRequested,
          )
        : null;
    inserted && setText(inserted.text);
    inserted && setCaret(inserted.caret);
    inserted && (pendingCaret.current = inserted.caret);
    restore !== null && setText(restore);
    // 되돌린 글은 끝에 커서 (CLI /rewind처럼 고쳐서 다시 보내는 흐름)
    restore !== null && requestAnimationFrame(() => ref.current?.setSelectionRange(restore.length, restore.length));
    focusRequested && ref.current?.focus();
    focusRequested && clearComposerFocus(chatScope);
  }, [focusRequested, restoreRequested, insertRequested, returned, chatScope]);
  // ⌘L 포커스(에디터·터미널에 선택이 있으면 먼저 첨부), ⌘. 중단 (앱 메뉴 명령, CH-05·TM-06)
  const focusComposer = (): void => {
    const selection = readFocusedSelection();
    selection && addSelectionToChat(selection);
    const output = readFocusedTerminalSelection();
    output && addAttachmentToChat(terminalAttachment(output, crypto.randomUUID()));
    ref.current?.focus();
  };
  // 팔레트 "CLAUDE.md에 규칙 추가": # 메모리 모드로 열고 입력창에 포커스 (쓰던 글은 그대로)
  // 메뉴 이벤트 구독은 한 번만 — 최신 콜백은 ref로 (부모가 매번 새 함수를 넘겨도 다시 구독하지 않게)
  const memoryProps = useRef({ onSaveMemory, checkMemoryTracked });
  useEffect(() => {
    memoryProps.current = { onSaveMemory, checkMemoryTracked };
  }, [onSaveMemory, checkMemoryTracked]);
  const openMemoryMode = (): void => {
    const { onSaveMemory: save, checkMemoryTracked: check } = memoryProps.current;
    save && setMemory((current) => current ?? { scope: "project" });
    save && void check?.().then(setMemoryTracked);
    ref.current?.focus();
  };
  useEffect(
    () =>
      hasAdeBridge()
        ? onChatEvent(chatScope, (event) => {
            event.type === "menu.command" && event.command === "chat.focusComposer" && focusComposer();
            event.type === "menu.command" && event.command === "chat.addMemory" && openMemoryMode();
            event.type === "menu.command" && event.command === "chat.interrupt" && running && onInterrupt("shortcut");
          })
        : undefined,
    [running, onInterrupt, chatScope],
  );
  // 맨 앞 "/명령" (보내면 SDK가 명령으로 실행) · 글 중간 공백 뒤 "/스킬" (@ 멘션처럼 커서 앞, Claude가 스킬로 실행)
  const leading = skillQueryOf(text);
  const inline = leading === null ? inlineSkillQueryOf(text, caret) : null;
  const query = leading ?? inline?.query ?? null;
  // 앱 명령(/clear 등)은 맨 앞에서만 실행되므로 글 중간 목록에서는 뺌
  const pool = inline ? skills.filter((skill) => skill.source !== "app") : skills;
  const matches = query === null ? [] : filterSkills(pool, query).slice(0, SKILL_MENU_LIMIT);
  const paletteOpen = matches.length > 0 && dismissedAt !== text && !disabled;
  // / 를 쳤는데 맞는 명령이 없으면 왜 없는지 (예전엔 아무것도 안 떠 명령이 없는 줄 알았음)
  // 글 중간은 경로·분수 등 / 가 흔해 안내하지 않음
  const sessionStarted = useChatStore((state) => state.session !== null);
  const paletteEmpty = leading !== null && matches.length === 0 && dismissedAt !== text && !disabled;
  // 맞는 명령이 없다고 알리는 중의 ⏎는 보내지 않음 (목업 07-06b): 오타 명령이 Claude에게 글로 가지 않게 — Esc로 닫으면 글로 보냄
  const unknownBlocked = paletteEmpty && leading !== null && blocksUnknownCommand(leading, sessionStarted);
  // @ 멘션: 스킬 팔레트가 아닐 때만, 검색 결과가 현재 검색어의 것일 때만
  const mention = query === null && searchFiles ? mentionQueryOf(text, caret) : null;
  const files = mention && fileResults.query === mention.query ? fileResults.paths : [];
  const fileOpen = !paletteOpen && files.length > 0 && dismissedAt !== text && !disabled;
  const menuCount = paletteOpen ? matches.length : fileOpen ? files.length : 0;
  const menuId = paletteOpen ? SKILL_MENU_ID : fileOpen ? FILE_MENU_ID : undefined;
  const active = Math.min(activeIndex, menuCount - 1);
  const mentionQuery = mention?.query ?? null;
  useEffect(() => {
    const timer =
      mentionQuery !== null && searchFiles
        ? setTimeout(
            () =>
              void searchFiles(mentionQuery, FILE_MENU_LIMIT).then((paths) =>
                setFileResults({ query: mentionQuery, paths }),
              ),
            SEARCH_DELAY_MS,
          )
        : undefined;
    return () => clearTimeout(timer);
  }, [mentionQuery, searchFiles]);
  // 멘션 삽입 뒤 커서를 경로 뒤로
  useLayoutEffect(() => {
    const target = pendingCaret.current;
    target !== null && ref.current?.setSelectionRange(target, target);
    pendingCaret.current = null;
  }, [text]);
  // "/명령 " 뒤 인자를 아직 안 썼을 때 안내 (SK-02)
  const argCommand = commandNameOf(text);
  const argHint =
    argCommand && text === `/${argCommand} `
      ? skills.find((skill) => skill.name === argCommand)?.argumentHint || null
      : null;
  // 쓰는 중인 글을 밖에서 읽을 수 있게 (새 작업 공간 시트 채우기, 설계 6.2)
  useEffect(() => composerDraftApi.setState({ text }), [text, composerDraftApi]);
  const changeText = (value: string): void => {
    setText(value);
    setActiveIndex(0);
  };
  // 스킬 선택: "/이름 " 삽입 후 인자 입력 (SK-02)
  // 앱 명령은 인자가 없어 고르는 즉시 실행 (입력창은 비움)
  // 글 중간이면 "/검색어" 자리만 "/이름 "으로 (앞뒤 글은 그대로, 커서는 이름 뒤)
  const chooseSkill = (skill: SkillEntry): void => {
    const app = !inline && skill.source === "app" ? appCommandOf(`/${skill.name}`) : null;
    const placed = inline ? applyInlineSkill(text, inline, caret, skill.name) : null;
    changeText(app ? "" : (placed?.text ?? `/${skill.name} `));
    placed && setCaret(placed.caret);
    placed && (pendingCaret.current = placed.caret);
    app && onAppCommand?.(app);
    ref.current?.focus();
  };
  // 파일 선택: "@검색어"를 "@경로 "로 (Claude Code CLI와 같은 표기)
  const chooseFile = (path: string): void => {
    const next = mention ? applyMention(text, mention, caret, path) : null;
    next && changeText(next.text);
    next && setCaret(next.caret);
    next && (pendingCaret.current = next.caret);
    ref.current?.focus();
  };
  // 팔레트가 열려 있을 때의 키 (처리했으면 true)
  const paletteKey = (event: React.KeyboardEvent): boolean => {
    const key = event.key;
    const move = key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : 0;
    const choose = (key === "Enter" || key === "Tab") && !event.shiftKey && !event.nativeEvent.isComposing;
    const close = key === "Escape";
    // 맞는 명령이 없다는 안내도 Esc로 닫음 (고를 것은 없으니 닫기만), 막는 경우 ⏎·Tab은 아무것도 하지 않음
    const handled =
      (menuCount > 0 && (move !== 0 || choose || close)) || (paletteEmpty && close) || (unknownBlocked && choose);
    handled && event.preventDefault();
    handled && move !== 0 && setActiveIndex((active + move + menuCount) % menuCount);
    const chosenSkill = handled && choose && paletteOpen ? matches[active] : undefined;
    chosenSkill && chooseSkill(chosenSkill);
    const chosenFile = handled && choose && fileOpen ? files[active] : undefined;
    chosenFile && chooseFile(chosenFile);
    handled && close && setDismissedAt(text);
    return handled;
  };
  // 첨부만 있어도 보낼 수 있음 (거부된 첨부만 있으면 불가)
  const sendable = text.trim() !== "" || hasSendable(attachments);
  // 한도에 걸리면 보내기만 막음: 입력은 그대로 받아 초안을 적어 둘 수 있게 (목업 11-07)
  const limit = useLimitState();
  // 메모리 모드의 ⏎: Claude에게 보내지 않고 CLAUDE.md에 저장, 성공하면 일반 모드로
  const saveMemory = async (scope: MemoryScope): Promise<void> => {
    const saved = text.trim() !== "" && onSaveMemory ? await onSaveMemory(scope, text.trim()) : false;
    saved && setText("");
    saved && setMemory(null);
  };
  const submit = (): void => {
    memory ? void saveMemory(memory.scope) : submitMessage();
  };
  const submitMessage = (): void => {
    // "/permissions"처럼 앱 명령만 쓰고 ⏎하면 보내지 않고 실행 (첨부는 그대로)
    const app = onAppCommand ? appCommandOf(text) : null;
    app && onAppCommand?.(app);
    app && setText("");
    const send = !app && sendable && limit === null;
    send && onSend(text.trim());
    send && setText("");
  };
  return (
    <div
      data-component="Composer"
      // 캡슐 (DS 11.10): 반경 20 − 여백 8 = 12 ≈ 안쪽 22~28px 캡슐·원형 버튼. 뒤로 흐르는 내용이 없어 유리 대신 불투명 표면
      data-mode={memory ? "memory" : "chat"}
      className={cn(
        "relative flex flex-col gap-stack-xs rounded-composer border border-separator-strong bg-surface-raised p-4 elevation-sm transition focus-within:border-separator-focus focus-within:composer-focus",
        // 메모리 모드는 --info 테두리 (보내는 것이 아니라 저장한다는 표시)
        memory && "border-info focus-within:border-info",
      )}
    >
      <p data-component="ModeAnnouncer" role="status" className="sr-only">
        {modeAnnouncement}
      </p>
      {paletteOpen && (
        <SkillPalette
          skills={matches}
          query={query ?? ""}
          activeIndex={active}
          onSelect={chooseSkill}
          onHover={setActiveIndex}
          sessionStarted={sessionStarted}
        />
      )}
      {paletteEmpty && (
        <SkillPaletteEmpty query={query ?? ""} sessionStarted={sessionStarted} blocked={unknownBlocked} />
      )}
      {fileOpen && mention && (
        <FileMentionMenu
          paths={files}
          query={mention.query}
          activeIndex={active}
          onSelect={chooseFile}
          onHover={setActiveIndex}
        />
      )}
      {/* 대기 메시지: 마지막 하나만 보이면 앞의 것이 사라진 듯해 보낸 순서대로 모두 (3개까지) */}
      {queuedView && (
        <div data-component="QueuedMessage" className="flex gap-1 px-2 text-caption text-fg-secondary">
          <span className="shrink-0 text-fg-tertiary">{queuedView.label} ·</span>
          <ol aria-label={queuedView.label} className="min-w-0 flex-1">
            {queuedView.lines.map((line, index) => (
              <li key={index} className="truncate">
                {line}
              </li>
            ))}
            {queuedView.hidden > 0 && <li className="text-fg-tertiary">+{queuedView.hidden}개 더</li>}
          </ol>
        </div>
      )}
      <AttachmentTray
        mode="draft"
        attachments={attachments}
        onRemove={(id) => onRemoveAttachment?.(id)}
        activeFile={activeFile}
        // 보내기(withActiveFile)와 같은 판단: 이미 다른 길로 가면 카드가 "함께 보냄"이라 말하지 않게
        activeCoverage={
          activeFile ? activeFileCoverage(text, attachments, activeFile.path, activeFile.kind, activeFile.sent) : "none"
        }
        {...(onToggleActiveFile ? { onToggleActiveFile } : {})}
        // 붙여넣은 텍스트 첨부를 입력창으로 되돌림
        onExpandPasted={(id, pasted) => {
          onRemoveAttachment?.(id);
          changeText(text ? `${text}\n${pasted}` : pasted);
          ref.current?.focus();
        }}
      />
      {/* 트레이와 입력 사이 구분선 (첨부가 있을 때만) */}
      {(attachments.length > 0 || activeFile) && <div aria-hidden className="h-px bg-separator" />}
      {/* 입력 받는 쪽 (설계 4.8 신호 5): 보내는 메시지가 어느 작업 공간의 Claude에게 가는지, 작업 공간이 하나면 없음 */}
      <ComposerTargetChip />
      {memory && (
        <MemoryModeBar
          scope={memory.scope}
          onScopeChange={(scope) => setMemory({ scope })}
          projectTracked={memoryTracked}
        />
      )}
      <textarea
        ref={ref}
        aria-label="메시지 입력"
        // / 스킬 팔레트: 포커스는 입력창, 강조 항목은 aria-activedescendant (SK-01)
        aria-autocomplete="list"
        aria-controls={menuId}
        aria-activedescendant={menuId ? triggerOptionId(menuId, active) : undefined}
        // 줄이 늘면 내용만큼 자라고 --composer-max-h를 넘으면 스크롤 (field-sizing, JS 측정 없음)
        rows={2}
        value={text}
        disabled={disabled}
        // 응답 중에는 ⏎가 중단이 아니라 이어서 보내기임을 누르기 전에 알림
        placeholder={
          disabled
            ? disabledText
            : limit
              ? `${limit.reset ? `${limit.reset} 이후` : "한도가 풀리면"} 보낼 수 있습니다 · 미리 적어 둘 수 있습니다`
              : memory
                ? "CLAUDE.md에 남길 규칙 (예: API 응답은 Result 타입으로 감싼다) · ⏎ 저장"
                : running
                  ? RUNNING_PLACEHOLDER
                  : resumedUnsent
                    ? `이어서 입력하면 이 대화를 이어갑니다 · / 명령 · @ 파일${onSaveMemory ? " · # 메모리" : ""}`
                    : onSaveMemory
                      ? "메시지를 입력하세요. / 명령 · @ 파일 · # 메모리"
                      : "메시지를 입력하세요. / 명령 · @ 파일"
        }
        onChange={(event) => {
          // 빈 입력의 첫 글자 #: 메모리 모드로 (접두어는 칩이 되고 입력에는 남기지 않음)
          const enterMemory = !memory && onSaveMemory !== undefined && text === "" && event.target.value === "#";
          enterMemory && setMemory({ scope: "project" });
          enterMemory && void checkMemoryTracked?.().then(setMemoryTracked);
          changeText(enterMemory ? "" : event.target.value);
          setCaret(event.target.selectionStart);
        }}
        // 방향키·클릭으로 커서만 옮겨도 멘션 판단을 다시 함
        onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
        onFocus={() => (caretLive.current = true)}
        // 메뉴 버튼 등으로 옮겨도 커서는 유효, 에디터·터미널 같은 다른 입력칸이면 놓은 것
        onBlur={(event) => {
          const next = event.relatedTarget;
          caretLive.current = !(
            next instanceof HTMLElement &&
            (next.matches("input, textarea") || next.isContentEditable)
          );
        }}
        // ⌘V: 파일·이미지가 있으면 첨부로 (UP-01), 큰 텍스트는 입력창을 덮지 않게 텍스트 첨부로 (4.5)
        onPaste={(event) => {
          const files = Array.from(event.clipboardData.files);
          const pasted = files.length === 0 && onAttachText ? event.clipboardData.getData("text/plain") : "";
          const large = isLargePaste(pasted);
          (files.length > 0 || large) && event.preventDefault();
          files.length > 0 && onAttachFiles?.(files);
          large && onAttachText?.(pasted);
          // 붙여넣은 이미지는 읽기 프로그램에도 알림 (목업 07-04, 칩은 눈으로 보이는 곳에 바로 생김)
          const images = files.filter((file) => file.type.startsWith("image/")).length;
          images > 0 && setModeAnnouncement(`이미지 ${images}개를 붙여넣었습니다`);
        }}
        onKeyDown={(event) => {
          // 맨 앞에서 ← → 마지막 첨부 칩 (목업 07-02, 칩 사이는 ←→·⌫로 지움)
          const chips = [
            ...(event.currentTarget
              .closest("[data-component=Composer]")
              ?.querySelectorAll<HTMLButtonElement>(
                "[data-component=AttachmentTray][data-mode=draft] button[data-attachment-open]:not(:disabled)",
              ) ?? []),
          ];
          const toChips = entersChips(
            event.key,
            event.currentTarget.selectionStart,
            event.currentTarget.selectionEnd,
            event.shiftKey || event.metaKey || event.altKey || event.ctrlKey || event.nativeEvent.isComposing,
            chips.length,
          );
          toChips && event.preventDefault();
          toChips && chips.at(-1)?.focus();
          // 메모리 모드 나가기: Esc, 또는 빈 입력에서 ⌫ (칩을 지우는 느낌)
          const leaveMemory = memory !== null && (event.key === "Escape" || (event.key === "Backspace" && text === ""));
          leaveMemory && event.preventDefault();
          leaveMemory && setMemory(null);
          const free = !leaveMemory && !paletteKey(event);
          const send = free && event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing;
          // ⇧Tab: 권한 모드 순환 (전체 허용 제외, CF-05)
          const cycle = free && event.key === "Tab" && event.shiftKey;
          const escape = free && event.key === "Escape" && !running;
          const doubleEscape = escape && event.timeStamp - lastEscape.current < 600;
          escape && (lastEscape.current = doubleEscape ? 0 : event.timeStamp);
          // 같은 Esc가 document까지 올라가 방금 연 시트를 닫지 않게 이벤트가 끝난 뒤 엶
          doubleEscape && setTimeout(openRewind, 0);
          (send || cycle) && event.preventDefault();
          send && submit();
          const nextMode = cycle ? nextPermissionMode(permissionMode) : null;
          nextMode && onConfigChange({ permissionMode: nextMode });
          nextMode && setModeAnnouncement(`권한 모드: ${PERMISSION_LABEL[nextMode]}`);
          nextMode && setModeFlash({ label: PERMISSION_LABEL[nextMode], key: event.timeStamp });
        }}
        className="field-sizing-content max-h-(--composer-max-h) min-h-(--composer-min-h) w-full resize-none overflow-y-auto bg-transparent px-2 text-body text-fg outline-none placeholder:text-fg-tertiary"
      />
      {argHint && <SkillArgHint hint={argHint} />}
      {/* 줄 폭으로 설정 캡슐 글을 줄임 (대화가 최소 420px일 때 두 줄로 깨지지 않게) */}
      <div className="@container/composer flex items-center gap-2">
        {onPickFiles && (
          <button
            type="button"
            aria-label="파일 첨부"
            disabled={disabled}
            onClick={onPickFiles}
            className="hit-area relative flex size-control-sm items-center justify-center rounded-full text-fg-secondary hover:bg-hover disabled:opacity-40"
          >
            <Icon concept="attach" size={16} />
          </button>
        )}
        <ConfigBar onChange={onConfigChange} modeFlash={modeFlash?.label ?? null} />
        {/* 진행 글은 남는 자리만 (basis 0): 글 길이만큼 자리를 다투면 대화 설정 캡슐이 두 줄로 접혔음
            자리가 모자라면 단계 글 → 전부 순으로 숨김 (theme.css turn-progress). 경과 초는 자르지 않음 */}
        <div className="@container/turn-progress min-w-0 flex-1 basis-0 overflow-hidden">
          {running && (
            <span
              data-component="TurnProgress"
              title={`${current ? `${current} · ` : ""}${formatDuration(elapsed * 1000)}`}
              className="flex justify-end text-caption whitespace-nowrap text-fg-tertiary numeric"
            >
              {current && (
                <span data-turn-progress-step className="flex min-w-0">
                  <span className="truncate">{current}</span>
                  <span className="shrink-0 whitespace-pre"> · </span>
                </span>
              )}
              {/* 1분이 넘으면 "3분 4초" (작업 탭·대화 개요와 같은 표기 — "184초"는 읽기 어려움) */}
              <span className="shrink-0">{formatDuration(elapsed * 1000)}</span>
            </span>
          )}
        </div>
        {/* 28px 원형 (DS 11.10): 실행 중에는 같은 자리가 중단으로 바뀜 */}
        {running ? (
          <Tooltip label="중단" shortcut="chat.interrupt">
            <Button
              variant="secondary"
              onClick={() => onInterrupt("button")}
              aria-label="중단"
              className={ROUND_BUTTON}
            >
              <Icon concept="stop" size={12} className="fill-current" />
            </Button>
          </Tooltip>
        ) : (
          <Tooltip
            label={
              memory
                ? "메모리에 저장 ⏎"
                : limit
                  ? `${limit.reset ? `${limit.reset} 이후` : "한도가 풀리면"} 보낼 수 있습니다`
                  : "보내기 ⏎"
            }
          >
            <Button
              variant="primary"
              onClick={submit}
              // 메모리 저장은 로컬 파일이라 한도와 상관없이, 글이 있으면 됨
              disabled={disabled || (memory ? text.trim() === "" : !sendable || limit !== null)}
              aria-label={memory ? "메모리에 저장" : "보내기"}
              className={ROUND_BUTTON}
            >
              <Icon concept="send" size={16} />
            </Button>
          </Tooltip>
        )}
      </div>
    </div>
  );
};
