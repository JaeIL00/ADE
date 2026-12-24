import type { PrRequestSummary } from "#shared/domain/pr-request.mts";
import { Badge } from "../../components/ui/Badge.tsx";
import { Disclosure } from "../../components/ui/Disclosure.tsx";
import { cn } from "../../lib/cn.mts";
import { Icon } from "../../theme/icons.tsx";
import { prRequestFields, prRequestSource } from "./auto-request.mts";

/**
 * 자동 생성 요청 (목업 16-04): 앱이 대신 쓴 사용자 메시지는 말풍선 대신 출처 + 요약 7줄
 * 템플릿·커밋·규칙까지 담긴 긴 글이 말풍선을 화면 몇 개 높이로 늘리던 것 — 보낸 그대로의 글은 "요청 원문 보기"에
 */
export const AutoRequestBlock: React.FC<{
  readonly summary: PrRequestSummary;
  readonly text: string;
}> = ({ summary, text }) => (
  <section
    data-component="AutoRequestBlock"
    aria-label="자동 생성 요청"
    className="flex w-full max-w-(--user-bubble-max) flex-col gap-stack-xs rounded-lg bg-surface-sunken px-inset-card py-4"
  >
    <p className="flex min-w-0 items-center gap-2 text-caption">
      <Badge tone="accent">
        <Icon concept="aiGenerate" size={12} />
        자동 생성 요청
      </Badge>
      <span className="truncate text-fg-tertiary">{prRequestSource(summary)}</span>
    </p>
    <p className="text-chat wrap-anywhere text-fg">{summary.title}</p>
    <dl className="grid grid-cols-(--request-field-grid) gap-x-stack-md gap-y-1 text-caption">
      {prRequestFields(summary).map((field) => (
        <div key={field.label} className="contents">
          <dt className="text-fg-tertiary">{field.label}</dt>
          <dd className={cn("truncate text-fg-secondary", field.code && "font-mono numeric")} title={field.value}>
            {field.value}
          </dd>
        </div>
      ))}
    </dl>
    <Disclosure summary="요청 원문 보기" className="-mx-1">
      <pre className="max-h-(--output-max-h) overflow-auto rounded-md bg-surface px-inset-card py-2 font-mono text-code wrap-anywhere whitespace-pre-wrap text-fg-secondary">
        {text}
      </pre>
    </Disclosure>
  </section>
);
