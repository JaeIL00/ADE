import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../components/ui/Button.tsx";
import { EmptyState } from "../../components/ui/EmptyState.tsx";
import { InlineError } from "../../components/ui/InlineError.tsx";
import { Sheet } from "../../components/ui/Sheet.tsx";
import { copyText } from "../../lib/clipboard.mts";
import type { WorkspaceClient } from "../../queries/fs.mts";
import { useDiagnosticsStore } from "../../stores/diagnostics.mts";
import { Icon } from "../../theme/icons.tsx";
import { tsLogViewOf } from "./ts-model.mts";

type TsLogSheetProps = {
  readonly client: WorkspaceClient;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
};

const TS_LOG_KEY = ["ts", "log"] as const;

// "복사됨"을 되돌리는 시간 (코드 블록과 같음)
const COPIED_MS = 1500;

/**
 * TS 로그 시트 (목업 15-03 "TS 로그 보기"): Host가 보관한 진단 서버 기록을 읽기 전용으로 — 복사해 이슈에 붙이기
 * 서버가 멈춘 뒤에도 직전 기록이 남아 있어 왜 멈췄는지 볼 수 있음
 */
export const TsLogSheet: React.FC<TsLogSheetProps> = ({ client, open, onOpenChange }) => {
  const status = useDiagnosticsStore((state) => state.status);
  // 열 때마다 다시 읽음 (그 사이 서버가 더 기록했을 수 있음)
  const log = useQuery({
    queryKey: TS_LOG_KEY,
    queryFn: async () => {
      const result = await client.request("ts.log", {});
      return result.ok ? result.value : Promise.reject(new Error(result.error.message));
    },
    enabled: open,
    refetchOnMount: "always",
  });
  const view = log.data ? tsLogViewOf(status, log.data) : null;
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const timer = copied ? setTimeout(() => setCopied(false), COPIED_MS) : undefined;
    return () => clearTimeout(timer);
  }, [copied]);
  const text = view?.text ?? "";
  // 최근 줄이 끝에 있으므로 맨 아래부터 보여 줌 — 다시 열 때(본문 그대로)·새 줄이 올 때 모두 (콜백 ref는 본문이 바뀌면 다시 불림)
  const stickToEnd = useCallback(
    (node: HTMLPreElement | null): void => void (node && text !== "" && (node.scrollTop = node.scrollHeight)),
    [text],
  );

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      wide
      title="TypeScript 서버 로그"
      description="진단 서버의 stderr·언어 서버 메시지와 시작·종료 기록입니다. 최근 2,000줄을 보관합니다."
      actions={
        <>
          <Button variant="plain" className="mr-auto" disabled={log.isFetching} onClick={() => void log.refetch()}>
            <Icon concept="restart" size={12} />
            새로 고침
          </Button>
          <Button variant="secondary" disabled={text === ""} onClick={() => void copyText(text).then(setCopied)}>
            <Icon concept={copied ? "checked" : "copy"} size={12} />
            {copied ? "복사됨" : "복사"}
          </Button>
          <Button variant="primary" onClick={() => onOpenChange(false)}>
            닫기
          </Button>
        </>
      }
    >
      <div data-component="TsLogSheet" className="flex flex-col gap-stack-sm">
        {log.error && (
          <InlineError
            component="TsLogError"
            message="로그를 읽지 못했습니다."
            detail={log.error.message}
            onRetry={() => void log.refetch()}
            retrying={log.isFetching}
          />
        )}
        {view?.note && <p className="text-caption text-fg-tertiary">{view.note}</p>}
        {view?.empty ? (
          <EmptyState component="TsLogEmpty" icon="fileText" title={view.empty.title} description={view.empty.detail} />
        ) : (
          view && (
            <pre
              ref={stickToEnd}
              data-component="TsLogText"
              aria-label="TypeScript 서버 로그"
              tabIndex={0}
              className="max-h-(--preview-body-max-h) overflow-auto rounded-md bg-surface-sunken p-inset-card font-mono text-code whitespace-pre text-fg-secondary select-text"
            >
              {view.text}
            </pre>
          )
        )}
      </div>
    </Sheet>
  );
};
