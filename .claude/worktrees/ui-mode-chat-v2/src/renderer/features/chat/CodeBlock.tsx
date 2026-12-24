import { useEffect, useRef, useState } from "react";
import { cn } from "../../lib/cn.mts";
import { hiddenCount } from "../../lib/fold.mts";
import { copyText } from "../../lib/clipboard.mts";
import { Icon } from "../../theme/icons.tsx";
import { type CodeToken, cachedHighlight, fenceLanguageOf, highlightCode } from "./code-highlight.mts";
import { type CodeWrap, nextWrap } from "./code-wrap.mts";

type CodeBlockProps = {
  readonly code: string;
  readonly language: string | null;
  // 첫 줄 번호 (첨부 미리보기: 파일의 실제 줄)
  readonly firstLine?: number;
  // 긴 코드 접기 (미리보기 시트는 자체 스크롤이라 끔)
  readonly collapsible?: boolean;
};

// 줄 번호를 보이는 최소 줄 수, 접기 전 최대 줄 수 (UX 1)
const LINE_NUMBER_MIN = 5;
const COLLAPSE_LINES = 24;
// 이보다 적게 숨기면 접지 않음 (6줄 더 보기처럼 클릭이 내용보다 비쌈)
const MIN_HIDDEN_LINES = 8;
// 복사 확인 표시 시간 (목업 05-10 "복사 후 아이콘이 1.5초간 check")
const COPIED_MS = 1500;
// 스트리밍 중 매 조각마다 다시 칠하지 않도록 잠시 기다림 (ARCH 13: 닫힌 뒤에만)
const HIGHLIGHT_DELAY_MS = 120;

// 언어 배지 문구 (typescript → TS)
const BADGE: Readonly<Record<string, string>> = {
  typescript: "TS",
  tsx: "TSX",
  javascript: "JS",
  jsx: "JSX",
  python: "PY",
  shellscript: "SH",
  markdown: "MD",
};
const badgeOf = (language: string | null): string =>
  BADGE[fenceLanguageOf(language)] ?? (language ? language.toUpperCase() : "TEXT");

// 줄 하나: 강조 토큰이 있으면 색 span, 없으면 평문
const Line: React.FC<{ readonly text: string; readonly tokens: readonly CodeToken[] | undefined }> = ({
  text,
  tokens,
}) =>
  tokens ? (
    <>
      {tokens.map((token, index) => (
        <span key={index} style={token.color ? { color: token.color } : undefined}>
          {token.content}
        </span>
      ))}
    </>
  ) : (
    <>{text}</>
  );

// 헤더 액션 버튼: 평소 흐리게, 카드 hover·포커스 시 선명하게
const actionClass =
  "flex items-center gap-1 rounded-xs px-1 text-fg-tertiary group-hover:text-fg-secondary group-focus-within:text-fg-secondary hover:bg-hover hover:text-fg";

/**
 * 코드 카드 (UX 1): 언어 배지 · 복사·줄바꿈 · Shiki 강조 · 5줄 이상 줄 번호 · 24줄 넘으면 접기
 */
export const CodeBlock: React.FC<CodeBlockProps> = ({
  code,
  language,
  firstLine = 1,
  collapsible: canCollapse = true,
}) => {
  const [copied, setCopied] = useState(false);
  const [wrap, setWrap] = useState<CodeWrap>("auto");
  // auto일 때 지금 줄바꿈되어 보이는지 (대화 폭 컨테이너 쿼리 결과라 그려진 스타일을 잼)
  const [autoWrapped, setAutoWrapped] = useState(false);
  const preRef = useRef<HTMLPreElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [highlighted, setHighlighted] = useState<{
    readonly code: string;
    readonly lines: readonly CodeToken[][];
  } | null>(null);
  const lines = code.split("\n");
  const collapsible = canCollapse && hiddenCount(lines.length, COLLAPSE_LINES, MIN_HIDDEN_LINES) > 0;
  const shown = collapsible && !expanded ? lines.slice(0, COLLAPSE_LINES) : lines;
  const numbered = lines.length >= LINE_NUMBER_MIN || firstLine > 1;
  // 내용이 바뀐 뒤의 옛 강조는 쓰지 않음, 이미 강조한 코드면 첫 그리기부터 (다시 마운트될 때 깜빡이지 않게)
  const tokens =
    highlighted?.code === code ? highlighted.lines : (cachedHighlight(code, fenceLanguageOf(language)) ?? null);

  useEffect(() => {
    const cached = cachedHighlight(code, fenceLanguageOf(language)) !== undefined;
    const timer = cached
      ? undefined
      : setTimeout(
          () =>
            void highlightCode(code, fenceLanguageOf(language)).then((result) =>
              setHighlighted(result ? { code, lines: result } : null),
            ),
          HIGHLIGHT_DELAY_MS,
        );
    return () => clearTimeout(timer);
  }, [code, language]);

  // 대화 칸 폭이 바뀌면 pre 폭도 바뀜 → 그때 다시 잼
  useEffect(() => {
    const pre = preRef.current;
    const measure = (): void => setAutoWrapped(pre !== null && getComputedStyle(pre).whiteSpace !== "pre");
    const observer = new ResizeObserver(measure);
    wrap === "auto" && pre && observer.observe(pre);
    return () => observer.disconnect();
  }, [wrap]);
  const wrapped = wrap === "auto" ? autoWrapped : wrap === "on";

  const copy = async (): Promise<void> => setCopied(await copyText(code));
  // "복사됨"은 1.5초 뒤 되돌림 (목업 05-10) — 예전엔 포커스가 떠날 때까지 남아 다시 복사해도 반응이 없어 보였음
  useEffect(() => {
    const timer = copied ? setTimeout(() => setCopied(false), COPIED_MS) : undefined;
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <div
      data-component="CodeBlock"
      data-highlighted={tokens ? "" : undefined}
      // 산문 열 폭 그대로, 긴 줄은 자체 가로 스크롤
      className="group my-stack-md overflow-hidden rounded-lg bg-code-surface ring-1 ring-separator ring-inset"
    >
      <div className="flex h-bar-md items-center gap-2 px-inset-card text-caption">
        <span className="rounded-xs bg-accent-subtle px-1 font-mono text-accent">{badgeOf(language)}</span>
        <span className="flex-1" />
        <button
          type="button"
          aria-pressed={wrapped}
          onClick={() => setWrap(nextWrap(wrap, wrapped))}
          className={cn(actionClass, wrapped && "text-fg")}
        >
          줄바꿈
        </button>
        <button
          type="button"
          onClick={() => void copy()}
          onBlur={() => setCopied(false)}
          aria-label="코드 복사"
          className={actionClass}
        >
          <Icon concept={copied ? "checked" : "copy"} size={12} />
          {copied ? "복사됨" : "복사"}
        </button>
      </div>
      <div className="relative">
        <pre
          ref={preRef}
          data-wrap={wrap}
          className={cn(
            "overflow-x-auto pb-inset-card font-mono text-code text-(--shiki-foreground)",
            wrap === "on" ? "break-all whitespace-pre-wrap" : "whitespace-pre",
          )}
        >
          <code className="grid grid-cols-(--code-grid)">
            {shown.map((text, index) => (
              <span key={index} className="contents">
                <span
                  aria-hidden
                  className={cn(
                    "pr-inset-card pl-inset-card text-right text-fg-tertiary tabular-nums select-none",
                    !numbered && "pr-0",
                  )}
                >
                  {numbered ? firstLine + index : ""}
                </span>
                <span className="pr-inset-card">
                  <Line text={text} tokens={tokens?.[index]} />
                  {"\n"}
                </span>
              </span>
            ))}
          </code>
        </pre>
        {collapsible && !expanded && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-bar-lg bg-linear-to-t from-code-surface to-transparent" />
        )}
      </div>
      {collapsible && (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className="flex h-bar-sm w-full items-center justify-center gap-1 border-t border-separator text-caption text-fg-secondary hover:bg-hover hover:text-fg"
        >
          <Icon concept="expand" size={12} className={expanded ? "-rotate-90" : "rotate-90"} />
          {expanded ? "접기" : `${lines.length - COLLAPSE_LINES}줄 더 보기`}
        </button>
      )}
    </div>
  );
};
