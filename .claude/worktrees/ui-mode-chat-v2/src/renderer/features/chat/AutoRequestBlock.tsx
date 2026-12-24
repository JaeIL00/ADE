import { Badge } from "../../components/ui/Badge.tsx";
import { Disclosure } from "../../components/ui/Disclosure.tsx";
import { cn } from "../../lib/cn.mts";
import { Icon } from "../../theme/icons.tsx";
import type { AutoRequestView } from "./auto-request.mts";

/**
 * 자동 생성 요청 (목업 16-04): 앱이 대신 쓴 사용자 메시지는 말풍선 대신 출처 + 요약 7줄
 * 템플릿·커밋·규칙까지 담긴 긴 글이 말풍선을 화면 몇 개 높이로 늘리던 것 — 보낸 그대로의 글은 "요청 원문 보기"에
 * collapsed: 출처 줄만 보이고 눌러 펼침 (작업 맥락, 목업 24-08)
 */
export const AutoRequestBlock: React.FC<{
  readonly view: AutoRequestView;
  readonly text: string;
  readonly label?: string;
  readonly collapsed?: boolean;
}> = ({ view, text, label = "자동 생성 요청", collapsed = false }) => {
  // 접으면 펼침 버튼 안에 들어가므로 span
  const head = (
    <span className="flex min-w-0 items-center gap-2 text-caption">
      <Badge tone="accent">
        <Icon concept="aiGenerate" size={12} />
        {label}
      </Badge>
      <span className="truncate text-fg-tertiary">{view.source}</span>
    </span>
  );
  const body = (
    <>
      <p className="text-chat wrap-anywhere text-fg">{view.title}</p>
      <dl className="grid grid-cols-(--request-field-grid) gap-x-stack-md gap-y-1 text-caption">
        {view.fields.map((field) => (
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
    </>
  );
  return (
    <section
      data-component="AutoRequestBlock"
      aria-label={label}
      className="flex w-full max-w-(--user-bubble-max) flex-col gap-stack-xs rounded-lg bg-surface-sunken px-inset-card py-4"
    >
      {collapsed ? (
        <Disclosure summary={head} className="-mx-1">
          <div className="flex flex-col gap-stack-xs px-1 pt-2">{body}</div>
        </Disclosure>
      ) : (
        <>
          {head}
          {body}
        </>
      )}
    </section>
  );
};
