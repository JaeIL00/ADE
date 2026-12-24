import { openSettings } from "../settings/open-settings.mts";
import { charCountText } from "#shared/domain/commit-message.mts";
import { clearCommitFocus, useCommitFocus } from "../../stores/commit-focus.mts";
import { ThinkingPulse } from "../../components/ui/ThinkingPulse.tsx";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/Button.tsx";
import { Kbd } from "../../components/ui/Kbd.tsx";
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "../../components/ui/Menu.tsx";
import { useCommitPrefs } from "../../stores/commit-prefs.mts";
import { cn } from "../../lib/cn.mts";
import { isChord } from "../../lib/keys.mts";
import { Icon } from "../../theme/icons.tsx";
import { CO_AUTHOR_TRAILER, SUBJECT_LIMIT, firstLineOverflow, withCoAuthor } from "./git-model.mts";

// AI 생성 결과
export type GenerateResult =
  // summarizedChars: diff가 커서 파일별 앞부분만 보냈으면 원래 글자 수 (목업 08-17 안내)
  | { readonly kind: "ok"; readonly text: string; readonly summarizedChars?: number }
  | { readonly kind: "noStaged" }
  | { readonly kind: "error"; readonly message: string };

type CommitComposerProps = {
  readonly canCommit: boolean;
  readonly busy: boolean;
  // 성공하면 입력을 비움
  readonly onCommit: (message: string, andPush: boolean) => Promise<boolean>;
  // AI 생성 (M4-05): 채울 텍스트, staged 없음, 또는 오류 문구. 자동 커밋하지 않음 (CM-06)
  // onPartial: 생성 중 지금까지의 텍스트 (스트리밍으로 입력창을 채움)
  readonly onGenerate?: (onPartial: (text: string) => void) => Promise<GenerateResult>;
  // staged가 없을 때 "모두 stage하고 생성" (바뀐 파일이 있을 때만)
  readonly onStageAll?: (() => Promise<void>) | undefined;
  // 원격이 없으면 "커밋 & 푸시"가 반드시 실패: 분할 메뉴 없이 커밋 버튼만
  readonly canPush?: boolean;
  // 바뀐 파일이 하나도 없음: 생성·stage 안내가 할 일이 없으므로 이유만 보여 줌
  readonly clean?: boolean;
  // 커밋 · 푸시 · PR 한 번에 (목업 16-12): 커밋·푸시는 앱이, 둘 다 성공하면 PR 시트를 엶 (없으면 메뉴 항목 없음)
  readonly prFollowUp?: {
    // "커밋 · 푸시 · PR 만들기" 또는 열린 PR이 있으면 "커밋 · 푸시 · PR 수정"
    readonly label: string;
    readonly commitPush: (message: string) => Promise<{ readonly committed: boolean; readonly pushed: boolean }>;
    readonly open: () => void;
  };
};

const CLEAN_REASON = "커밋할 변경 사항이 없습니다.";

/**
 * 커밋 메시지 입력 + 커밋 분할 버튼 (DS 11.13, GT-05·06): ⌘⏎ 커밋, 메뉴에서 커밋 & 푸시
 * AI 생성(CM-01)은 입력 아래 도구 줄 왼쪽의 라벨 있는 알약 버튼, 생성 중에는 Thinking Pulse + 스트리밍으로 채움
 */
export const CommitComposer: React.FC<CommitComposerProps> = ({
  canCommit,
  busy,
  onCommit,
  onGenerate,
  onStageAll,
  canPush = true,
  clean = false,
  prFollowUp,
}) => {
  const [message, setMessage] = useState("");
  const [generating, setGenerating] = useState(false);
  const [hint, setHint] = useState<{
    readonly kind: "noStaged" | "error" | "summarized";
    readonly text: string;
  } | null>(null);
  // AI가 채운 메시지의 이전 내용 (되돌리기용). 직접 고치거나 커밋하면 없음
  const [aiDraft, setAiDraft] = useState<{ readonly before: string } | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // 72자 초과 밑줄 사본: 입력 높이·스크롤을 따라감
  const mirrorRef = useRef<HTMLDivElement>(null);
  const [inputHeight, setInputHeight] = useState<number | undefined>(undefined);
  useEffect(() => {
    const input = inputRef.current;
    const observer = new ResizeObserver(() => setInputHeight(input?.clientHeight));
    input && observer.observe(input);
    return () => observer.disconnect();
  }, []);
  const generate = async (): Promise<void> => {
    // 실패하면 스트리밍으로 채우던 조각을 버리고 쓰던 메시지로 되돌림
    const before = message;
    setGenerating(true);
    setHint(null);
    const result = await onGenerate?.(setMessage);
    setGenerating(false);
    setMessage(result?.kind === "ok" ? result.text : before);
    // 다시 생성해도 되돌리기는 처음 쓰던 메시지로
    result?.kind === "ok" && setAiDraft((current) => current ?? { before });
    // 확인 후 바로 ⌘⏎로 커밋할 수 있게
    result?.kind === "ok" && inputRef.current?.focus();
    result?.kind === "noStaged" &&
      setHint({ kind: "noStaged", text: "stage된 파일이 없습니다. 커밋할 파일을 먼저 stage하세요." });
    result?.kind === "error" && setHint({ kind: "error", text: result.message });
    // 일부만 보고 썼음을 숨기지 않음 (P5): 빠진 변경이 없는지 확인하도록
    result?.kind === "ok" &&
      result.summarizedChars !== undefined &&
      setHint({
        kind: "summarized",
        text: `diff가 커서(${charCountText(result.summarizedChars)}) 파일별 앞부분만 보고 썼습니다. 빠진 변경이 없는지 확인하세요.`,
      });
  };
  // 효과에서 부를 최신 generate (매 렌더 새 함수라 효과 의존성에 넣지 않음)
  const generateRef = useRef(generate);
  useEffect(() => {
    generateRef.current = generate;
  });
  // 턴 변경 요약의 "커밋…"·팔레트에서 온 포커스 요청 (패널이 막 열렸어도 한 번 처리), 팔레트 "AI로 커밋 메시지 생성"이면 생성까지
  const focusRequested = useCommitFocus((state) => state.pending);
  useEffect(() => {
    const wantsGenerate = focusRequested && useCommitFocus.getState().generate;
    focusRequested && inputRef.current?.focus();
    focusRequested && clearCommitFocus();
    // 생성은 다음 틱에 (효과 본문에서 바로 상태를 바꾸지 않게) — 바뀐 파일이 없으면 생성할 것도 없음
    wantsGenerate && onGenerate && !clean && queueMicrotask(() => void generateRef.current());
  }, [focusRequested, onGenerate, clean]);
  const overflow = firstLineOverflow(message);
  const coAuthor = useCommitPrefs((state) => state.coAuthor);
  const setCoAuthor = useCommitPrefs((state) => state.setCoAuthor);
  // 분할 버튼 기본 동작: 메뉴에서 고른 방식을 기억 (원격이 없으면 늘 커밋만) — ⌘⏎는 늘 커밋만
  const defaultAction = useCommitPrefs((state) => state.defaultAction);
  const setDefaultAction = useCommitPrefs((state) => state.setDefaultAction);
  const pushByDefault = canPush && defaultAction === "commitPush";
  const ready = canCommit && message.trim().length > 0 && !busy;
  // 커밋할 수 없는 이유 (없으면 null). 변경이 없으면 stage할 것도 없으니 그 이유가 먼저
  const blocked = busy
    ? null
    : clean
      ? CLEAN_REASON
      : message.trim().length === 0
        ? "커밋 메시지를 입력하세요."
        : !canCommit
          ? "커밋할 파일을 먼저 stage하세요."
          : null;
  const submit = async (andPush: boolean): Promise<void> => {
    const committed = ready && (await onCommit(withCoAuthor(message.trim(), coAuthor), andPush));
    committed && setMessage("");
    committed && setAiDraft(null);
    committed && setHint(null);
  };
  // 커밋 → 푸시(실패하면 거기서 멈춤, 안내는 커밋·푸시와 같음) → PR 시트
  const submitWithPr = async (): Promise<void> => {
    const steps =
      ready && prFollowUp
        ? await prFollowUp.commitPush(withCoAuthor(message.trim(), coAuthor))
        : { committed: false, pushed: false };
    steps.committed && setMessage("");
    steps.committed && setAiDraft(null);
    steps.committed && setHint(null);
    steps.pushed && prFollowUp?.open();
  };
  return (
    <div data-component="CommitComposer" className="flex flex-col gap-stack-sm px-inset-panel pb-stack-md">
      <div className="flex flex-col gap-stack-xs">
        {/* 입력 + 아래 도구 줄을 한 필드로 (테두리·포커스 링은 감싼 상자가 그림) */}
        <div className="relative flex flex-col rounded-md border border-separator-strong bg-surface-raised">
          {/* 첫 줄 72자를 넘은 부분만 물결 밑줄 (목업 08-04): 입력 뒤에 같은 글자 배치의 투명 사본 — 입력과 함께 스크롤 */}
          {overflow !== null && (
            <div
              aria-hidden
              ref={mirrorRef}
              data-component="SubjectOverflowMirror"
              className={cn(
                "pointer-events-none absolute inset-x-0 top-0 overflow-hidden px-4 pt-2 text-body wrap-break-word whitespace-pre-wrap text-transparent",
                onGenerate ? "pb-1" : "pb-2",
              )}
              style={{ height: inputHeight }}
            >
              {message.slice(0, overflow)}
              <span data-subject-over className="underline decoration-warning decoration-wavy">
                {message.split("\n")[0]?.slice(overflow)}
              </span>
              {message.slice((message.split("\n")[0] ?? "").length)}
            </div>
          )}
          <textarea
            data-component="CommitMessageInput"
            onScroll={(event) => mirrorRef.current && (mirrorRef.current.scrollTop = event.currentTarget.scrollTop)}
            aria-label="커밋 메시지"
            value={message}
            ref={inputRef}
            onChange={(event) => {
              setMessage(event.target.value);
              setAiDraft(null);
            }}
            onKeyDown={(event) => {
              const commitKey = isChord(event, "CmdOrCtrl+Enter");
              commitKey && event.preventDefault();
              commitKey && void submit(false);
            }}
            rows={3}
            readOnly={generating}
            aria-busy={generating}
            placeholder={generating ? "커밋 메시지를 만드는 중…" : "커밋 메시지 (⌘⏎로 커밋)"}
            className={cn(
              "peer resize-none rounded-md bg-transparent px-4 pt-2 text-body text-fg outline-none placeholder:text-fg-tertiary",
              onGenerate ? "pb-1" : "pb-2",
            )}
          />
          {/* 입력에 포커스가 있을 때만 필드 전체에 링 (도구 버튼 포커스와 구분) */}
          <span
            aria-hidden
            className="pointer-events-none absolute -inset-px rounded-md outline-offset-0 outline-accent peer-focus-visible:outline-2"
          />
          {/* Co-Authored-By 켜짐 (CM-07): 커밋 때 붙을 줄을 흐리게 미리 — 메시지에는 넣지 않음(목업 08-04) */}
          {coAuthor && (
            <p
              data-component="CoAuthorPreview"
              title="커밋할 때 메시지 끝에 붙습니다 (커밋 방식 메뉴에서 끄기)"
              className="truncate px-4 pb-1 font-mono text-caption-2 text-fg-tertiary"
            >
              {CO_AUTHOR_TRAILER}
            </p>
          )}
          {/* AI 생성은 글과 겹치지 않게 필드 아래 도구 줄에: 왼쪽 생성 칩, 오른쪽 되돌리기 */}
          {onGenerate && (
            // 비활성 칩은 hover를 받지 못해 이유를 감싼 줄의 title로 (커밋 버튼과 같은 방식)
            <div
              data-component="CommitInputTools"
              title={clean ? CLEAN_REASON : undefined}
              className="flex items-center gap-2 px-2 pb-2"
            >
              {/* 자주 쓰는 동작이라 라벨이 있는 칩으로. 색은 아이콘에만 (글자까지 액센트면 오류 문구처럼 읽힘) */}
              <button
                type="button"
                aria-label={aiDraft ? "AI로 메시지 다시 생성" : "AI로 메시지 생성"}
                aria-busy={generating || undefined}
                disabled={generating || busy || clean}
                onClick={() => void generate()}
                className={cn(
                  // 보이는 높이 22px, 클릭 영역은 ::after로 24px (DS 5.4)
                  "relative flex h-control-sm items-center gap-2 rounded-full bg-surface-sunken pr-5 pl-4 text-callout text-fg",
                  "hit-area transition-colors",
                  "hover:bg-pressed focus-visible:outline-2 focus-visible:outline-accent active:bg-pressed",
                  // 커밋 중·변경 없음에만 흐리게 (생성 중에는 펄스가 그대로 보이게)
                  (busy || clean) && "opacity-40",
                  clean && "hover:bg-surface-sunken",
                )}
              >
                {generating ? <ThinkingPulse /> : <Icon concept="aiGenerate" size={12} className="text-accent" />}
                {generating ? "생성 중…" : aiDraft ? "다시 생성" : "메시지 생성"}
              </button>
              {aiDraft && !generating && (
                <button
                  type="button"
                  aria-label="생성 전 메시지로 되돌리기"
                  onClick={() => {
                    setMessage(aiDraft.before);
                    setAiDraft(null);
                    inputRef.current?.focus();
                  }}
                  className={cn(
                    "relative ml-auto flex h-control-sm items-center gap-2 rounded-full px-4 text-callout text-fg-secondary",
                    "hit-area transition-colors",
                    "hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-accent active:bg-pressed",
                  )}
                >
                  <Icon concept="discard" size={12} />
                  되돌리기
                </button>
              )}
            </div>
          )}
        </div>
        {overflow !== null && (
          <span data-component="SubjectLength" className="text-caption text-warning">
            첫 줄{" "}
            <span className="numeric">
              {(message.split("\n")[0] ?? "").length}/{SUBJECT_LIMIT}
            </span>
            자 · 제목은 짧게, 설명은 본문에 쓰세요.
          </span>
        )}
        {!canCommit && !clean && !generating && message.trim().length > 0 && (
          <span className="flex items-center gap-2 text-caption text-fg-secondary">
            <span className="flex-1">커밋할 파일을 먼저 stage하세요.</span>
            {onStageAll && (
              <Button size="sm" variant="plain" className="px-2 text-caption" onClick={() => void onStageAll()}>
                모두 stage
              </Button>
            )}
          </span>
        )}
      </div>
      {hint && (
        <div
          data-component="StageFirstPopover"
          data-hint={hint.kind}
          role={hint.kind === "error" ? "alert" : "status"}
          className={cn(
            "flex flex-col gap-1 rounded-lg px-4 py-2 text-caption",
            hint.kind === "error"
              ? "bg-danger-subtle text-fg"
              : hint.kind === "summarized"
                ? "bg-info-subtle text-fg"
                : "bg-surface-sunken text-fg-secondary",
          )}
        >
          <span>{hint.text}</span>
          {hint.kind === "noStaged" && onStageAll && (
            <Button size="sm" variant="plain" onClick={() => void onStageAll().then(() => generate())}>
              모두 stage하고 생성
            </Button>
          )}
        </div>
      )}
      {/* 비활성 이유는 툴팁으로 (DS 11.0). 비활성 버튼은 hover를 받지 못해 감싼 요소의 title로 */}
      <div data-component="CommitSplitButton" className="flex" title={blocked ?? undefined}>
        <Button
          variant="primary"
          size="sm"
          className={cn("flex-1", canPush && "rounded-r-none")}
          disabled={!ready}
          loading={busy}
          onClick={() => void submit(pushByDefault)}
        >
          {pushByDefault ? "커밋 & 푸시" : "커밋"}
          {/* ⌘⏎는 늘 커밋만: 기본이 커밋 & 푸시면 단축키 표시를 빼 버튼과 키가 다른 일을 한다고 오해하지 않게 */}
          {!pushByDefault && <Kbd shortcut="git.commit" className="bg-transparent text-current" />}
        </Button>
        {canPush && (
          <Menu>
            <MenuTrigger
              aria-label="커밋 방식 선택"
              disabled={!ready}
              // 왼쪽 커밋 버튼과 같은 색·같은 비활성 모양 (한 버튼으로 읽히게)
              className={cn(
                "flex h-control-sm items-center rounded-r-md border-l border-on-accent/30 bg-accent-fill px-2 text-on-accent",
                "hover:bg-accent-fill-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent data-popup-open:bg-accent-fill-hover",
                "disabled:border-separator disabled:bg-surface-sunken disabled:text-fg-tertiary",
              )}
            >
              <Icon concept="dropdown" size={12} />
            </MenuTrigger>
            <MenuContent align="end">
              {/* 고른 방식이 분할 버튼의 기본 동작이 됨 (목업 08-06) */}
              <MenuItem
                inset
                onClick={() => {
                  setDefaultAction("commitPush");
                  void submit(true);
                }}
              >
                커밋 & 푸시
              </MenuItem>
              <MenuItem
                inset
                onClick={() => {
                  setDefaultAction("commit");
                  void submit(false);
                }}
                shortcut="git.commit"
              >
                커밋만
              </MenuItem>
              {/* 기본 동작으로 기억하지 않음: PR은 매번 고르는 일 (⌘⏎·분할 버튼이 PR을 만들지 않게) */}
              {prFollowUp && (
                <MenuItem inset onClick={() => void submitWithPr()}>
                  {prFollowUp.label}
                </MenuItem>
              )}
              <MenuSeparator />
              {/* 옵션 (목업 08-06, CM-07): 커밋 끝에 Claude 공동 작성자 줄 — 입력창에 흐린 미리보기 */}
              <MenuCheckboxItem checked={coAuthor} onCheckedChange={setCoAuthor}>
                Co-Authored-By 줄 추가
              </MenuCheckboxItem>
              {/* 생성 모델·제목 규칙은 설정 › 커밋 메시지 (목업 08-06 "메시지 생성 설정…") */}
              <MenuItem inset onClick={() => openSettings("commit")}>
                메시지 생성 설정…
              </MenuItem>
            </MenuContent>
          </Menu>
        )}
      </div>
    </div>
  );
};
