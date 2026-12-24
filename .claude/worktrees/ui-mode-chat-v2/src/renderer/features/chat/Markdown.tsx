import { memo, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { inlinePathOf, localFileLink, localHtmlHref, projectPathOf } from "#shared/domain/html-preview.mts";
import { PLAN_STEP_FENCE } from "#shared/domain/plan.mts";
import { CodeBlock } from "./CodeBlock.tsx";
import { cn } from "../../lib/cn.mts";
import { useOverflow } from "../../lib/use-overflow.mts";
import { useTurnActions } from "./turn-actions.mts";
import { blockStartLines, splitMarkdownBlocks } from "./markdown-blocks.mts";

// 링크: 로컬 HTML은 기본 브라우저로 (백로그 7), 프로젝트 파일은 편집기에서 그 줄로, https·localhost는 Main이 기본 브라우저로
// 파일 링크("src/a.ts:27")는 창 열기 처리기가 거부해 눌러도 아무 일도 없었음
const Anchor: React.FC<{ readonly href?: string | undefined; readonly children?: React.ReactNode }> = ({
  href,
  children,
}) => {
  const actions = useTurnActions();
  const html = href ? localHtmlHref(href) : null;
  const link = !html && href ? localFileLink(href) : null;
  const file = link && actions ? projectPathOf(link.path, actions.root) : null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      title={html ? "브라우저에서 열기" : file ? "편집기에서 열기" : undefined}
      onClick={(event) => {
        (html || file) && event.preventDefault();
        html && actions?.openInBrowser(html);
        file && link && actions?.openAt?.(file, link.line);
      }}
      className="text-accent hover:underline"
    >
      {children}
    </a>
  );
};

// 넓은 표 틀: 오른쪽이 가려져 있으면 끝을 흐림 (탭 바와 같은 넘침 신호, V2 3.6)
const TableFrame: React.FC<{ readonly children?: React.ReactNode }> = ({ children }) => {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const { hiddenRight } = useOverflow(frame, 0);
  return (
    // 테두리는 표 폭만큼 (작은 표가 패널 끝까지 늘어나면 열 사이가 멀어 줄을 따라 읽기 어려웠음)
    <div
      ref={setFrame}
      className={cn(
        "my-stack-sm w-fit max-w-full overflow-x-auto rounded-md border border-separator",
        hiddenRight && "mask-fade-end",
      )}
    >
      <table className="border-collapse text-callout">{children}</table>
    </div>
  );
};

const INLINE_CODE = "rounded-xs bg-inline-code px-1 font-mono text-code";

// 인라인 코드: 프로젝트 파일 경로("src/a.ts:27")면 눌러서 편집기에서 그 줄로 (Claude가 링크보다 자주 쓰는 표기)
const InlineCode: React.FC<{ readonly text: string; readonly children?: React.ReactNode }> = ({ text, children }) => {
  const actions = useTurnActions();
  const found = inlinePathOf(text);
  const file = found && actions?.openAt ? projectPathOf(found.path, actions.root) : null;
  return file && found ? (
    <button
      type="button"
      title="편집기에서 열기"
      onClick={() => actions?.openAt?.(file, found.line)}
      className="cursor-pointer align-baseline hover:underline"
    >
      {/* 누를 수 있음을 hover 전에도: DS --text-link "파일 경로 링크" */}
      <code className={`${INLINE_CODE} text-link`}>{children}</code>
    </button>
  ) : (
    <code className={INLINE_CODE}>{children}</code>
  );
};

// 채팅 답·카드 / 마크다운 파일 미리보기
export type MarkdownVariant = "chat" | "document";

// 제목 크기 (목업 05-10, 위계는 한 방향으로만): 채팅은 h1~h3을 한 단계로 낮춤 — 답 안의 "# 제목"이 대화보다 커 보이지 않게,
// h4 이하는 본문 크기 굵게 (예전엔 h3이 본문보다 작고 h4는 스타일이 없어 본문과 같았음). 문서 미리보기는 h1 > h2 > h3 > 본문
// 위는 넓게·아래는 좁게: 제목이 앞 문단이 아니라 자기 문단에 붙어 보이게 (가까움의 원리 — 위아래가 같으면 묶음이 안 보였음)
const CHAT_HEADING = "mt-stack-md mb-stack-xs text-chat-heading";
const MINOR_HEADING = "mt-stack-md mb-stack-xs text-chat font-semibold";
const HEADINGS: Readonly<Record<MarkdownVariant, Components>> = {
  chat: {
    h1: ({ children }) => <h1 className={CHAT_HEADING}>{children}</h1>,
    h2: ({ children }) => <h2 className={CHAT_HEADING}>{children}</h2>,
    h3: ({ children }) => <h3 className={CHAT_HEADING}>{children}</h3>,
  },
  document: {
    h1: ({ children }) => <h1 className="mt-stack-md mb-stack-xs text-title-1">{children}</h1>,
    h2: ({ children }) => <h2 className="mt-stack-md mb-stack-xs text-doc-h2">{children}</h2>,
    h3: ({ children }) => <h3 className={CHAT_HEADING}>{children}</h3>,
  },
};

// 본문 요소 스타일 (토큰 클래스만)
const COMPONENTS: Components = {
  p: ({ children }) => <p className="my-stack-sm">{children}</p>,
  h4: ({ children }) => <h4 className={MINOR_HEADING}>{children}</h4>,
  h5: ({ children }) => <h5 className={MINOR_HEADING}>{children}</h5>,
  h6: ({ children }) => <h6 className={MINOR_HEADING}>{children}</h6>,
  ul: ({ children }) => <ul className="my-stack-xs list-disc pl-inset-content">{children}</ul>,
  ol: ({ children }) => <ol className="my-stack-xs list-decimal pl-inset-content">{children}</ol>,
  li: ({ children }) => <li className="my-px">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-stack-xs border-l-2 border-separator-strong pl-inset-card text-fg-secondary">
      {children}
    </blockquote>
  ),
  a: ({ children, href }) => <Anchor href={href}>{children}</Anchor>,
  // 넓은 표는 산문 열 안에서 가로 스크롤 (대화 전체가 넘치지 않게)
  // 목업 05-10 표: 머리 --bg-surface-sunken · 행 사이 1px 선만 (칸마다 테두리를 두르면 격자가 내용보다 무거웠음), 숫자 고정폭
  table: ({ children }) => <TableFrame>{children}</TableFrame>,
  // GFM 칸 정렬(| --: |)은 style.textAlign으로 옴 — 그대로 넘겨야 숫자 열이 오른쪽에 맞음 (예전엔 버려져 늘 왼쪽)
  th: ({ children, style }) => (
    <th style={style} className="bg-surface-sunken px-4 py-2 text-left font-semibold">
      {children}
    </th>
  ),
  td: ({ children, style }) => (
    <td style={style} className="border-t border-separator px-4 py-2 numeric">
      {children}
    </td>
  ),
  pre: ({ children }) => <>{children}</>,
  code: ({ className, children }) => {
    const language = /language-(\S+)/.exec(className ?? "")?.[1] ?? null;
    const code = String(children).replace(/\n$/, "");
    // ade-step 블록은 계획표가 제안으로 읽으니 원문 JSON 대신 한 줄만
    return language === PLAN_STEP_FENCE ? (
      <p data-component="PlanStepNote" className="my-stack-sm text-caption text-fg-tertiary">
        계획표에 제안을 남겼어요
      </p>
    ) : language || code.includes("\n") ? (
      <CodeBlock code={code} language={language} />
    ) : (
      <InlineCode text={code}>{children}</InlineCode>
    );
  },
};

const VARIANT_COMPONENTS: Readonly<Record<MarkdownVariant, Components>> = {
  chat: { ...COMPONENTS, ...HEADINGS.chat },
  document: { ...COMPONENTS, ...HEADINGS.document },
};

// 블록 하나: 내용이 같으면 다시 파싱하지 않음
const MarkdownBlock = memo<{ readonly source: string; readonly variant: MarkdownVariant }>(({ source, variant }) => (
  <ReactMarkdown remarkPlugins={[remarkGfm]} components={VARIANT_COMPONENTS[variant]}>
    {source}
  </ReactMarkdown>
));
MarkdownBlock.displayName = "MarkdownBlock";

/**
 * 스트리밍 마크다운 (ARCH 13): 완료된 블록은 캐시, 마지막 블록만 다시 파싱
 */
export const Markdown = memo<{
  readonly text: string;
  // 블록마다 원문 시작 줄을 표시 (파일 미리보기: 두 번 누르면 그 소스 줄로)
  readonly sourceLines?: boolean;
  // text가 원문의 몇 번째 줄부터인지 (블록 편집 중 뒷부분만 그릴 때)
  readonly firstLine?: number;
  // 제목 위계 (기본 채팅)
  readonly variant?: MarkdownVariant;
}>(({ text, sourceLines = false, firstLine = 1, variant = "chat" }) => {
  const blocks = splitMarkdownBlocks(text);
  const starts = sourceLines ? blockStartLines(text, blocks).map((line) => line + firstLine - 1) : [];
  return (
    // 채팅 본문 14/22 (UX 1): 도구 줄(12px)·코드(13px)와 크기로 층을 나눔
    // 긴 URL·경로는 대화 폭 안에서 줄바꿈 (코드 블록은 자체 가로 스크롤)
    <div data-component="Markdown" className="min-w-0 text-chat wrap-break-word text-fg">
      {blocks.map((block, index) =>
        sourceLines ? (
          <div key={index} data-source-line={starts[index]}>
            <MarkdownBlock source={block} variant={variant} />
          </div>
        ) : (
          <MarkdownBlock key={index} source={block} variant={variant} />
        ),
      )}
    </div>
  );
});
Markdown.displayName = "Markdown";
