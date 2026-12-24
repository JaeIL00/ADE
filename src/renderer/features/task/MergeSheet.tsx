import { useState } from "react";
import { type MergeGate, canBypass, canMerge } from "#shared/domain/merge-gate.mts";
import { Button } from "../../components/ui/Button.tsx";
import { Disclosure } from "../../components/ui/Disclosure.tsx";
import { InlineBanner } from "../../components/ui/InlineBanner.tsx";
import { Sheet } from "../../components/ui/Sheet.tsx";
import { Icon } from "../../theme/icons.tsx";

type MergeSheetProps = {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  // "PR #42 병합" / "작업 공간 병합"
  readonly title: string;
  // "feat/login-form → main"
  readonly target: string;
  readonly gate: MergeGate;
  readonly onOpenDiff: (path: string) => void;
  // reason: 막힌 병합을 우회할 때만 (Q-1)
  readonly onMerge: (reason: string | null) => Promise<boolean>;
};

/**
 * 병합 시트 (목업 23-G-09·09b): 막힌 사실을 맨 위에, 통과는 한 줄로. 사유를 쓰면 막힌 병합도 진행 (Q-1)
 */
export const MergeSheet: React.FC<MergeSheetProps> = ({
  open,
  onOpenChange,
  title,
  target,
  gate,
  onOpenDiff,
  onMerge,
}) => {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const blocked = gate.blocks.length > 0;
  const ready = blocked ? canBypass(gate, reason) : canMerge(gate);
  const why =
    gate.mustView.length > 0
      ? "위험 파일 변경을 열어 보면 병합할 수 있어요"
      : blocked
        ? "사유는 PR 댓글과 병합 기록에 남아요"
        : null;
  const merge = async (): Promise<void> => {
    setBusy(true);
    const done = await onMerge(blocked ? reason.trim() : null);
    setBusy(false);
    done && setReason("");
    done && onOpenChange(false);
  };
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={target}
      actions={
        <>
          {why && <span className="mr-auto text-caption text-fg-tertiary">{why}</span>}
          <Button onClick={() => onOpenChange(false)}>취소</Button>
          <Button
            variant={blocked ? "destructive" : "primary"}
            // 도는 중 두 번 눌러 댓글·병합이 두 번 가지 않게 (loading은 막지 않음)
            disabled={!ready || busy}
            loading={busy}
            onClick={() => void merge()}
          >
            {blocked ? "사유 쓰고 병합" : "병합"}
          </Button>
        </>
      }
    >
      <div data-component="MergeSheet" className="flex flex-col gap-stack-sm">
        {gate.blocks.map((text) => (
          <InlineBanner key={text} tone="danger" icon="blocked" className="rounded-md">
            {text}
          </InlineBanner>
        ))}
        {gate.mustView.map((path) => (
          <InlineBanner key={path} tone="warning" icon="warning" className="rounded-md">
            <span className="min-w-0 flex-1 truncate">
              <span className="font-mono">{path}</span> 변경을 아직 열어 보지 않았어요.
            </span>
            <Button size="sm" onClick={() => onOpenDiff(path)}>
              <Icon concept="diff" size={12} />
              변경 보기
            </Button>
          </InlineBanner>
        ))}
        {gate.warnings.map((text) => (
          <InlineBanner key={text} tone="warning" icon="warning" className="rounded-md">
            {text}
          </InlineBanner>
        ))}
        {/* 통과는 접어 한 줄 (목업 24-12) */}
        {gate.passed.length > 0 && (
          <Disclosure summary={`통과 ${gate.passed.length}개`} className="rounded-md bg-surface-sunken px-4 py-1">
            <span className="block pb-1 pl-5 text-caption text-fg-secondary">{gate.passed.join(" · ")}</span>
          </Disclosure>
        )}
        {blocked && (
          <label className="flex flex-col gap-1 text-caption text-fg-secondary">
            그래도 병합하려면 사유를 쓰세요
            <textarea
              value={reason}
              rows={3}
              maxLength={1000}
              onChange={(event) => setReason(event.target.value)}
              className="resize-none rounded-md border border-separator-strong bg-surface px-4 py-2 text-body text-fg focus-visible:outline-2 focus-visible:outline-accent"
            />
          </label>
        )}
      </div>
    </Sheet>
  );
};
