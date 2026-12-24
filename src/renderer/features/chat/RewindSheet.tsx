import { useState } from "react";
import { Button } from "../../components/ui/Button.tsx";
import { Sheet } from "../../components/ui/Sheet.tsx";
import { useChatStore } from "../../stores/chat.mts";
import { useRewindStore } from "../../stores/rewind.mts";
import { requestComposerRestore } from "../../stores/composer-focus.mts";
import { useTurnActions } from "./turn-actions.mts";
import { REWIND_PATHS_SHOWN, rewindImpactOf, rewindImpactText } from "./rewind-impact.mts";

/**
 * 되감기 시트 (M4-08, DS 11.21, CH-13): 대상 메시지 확인 후 대화만 그 메시지 전으로 (파일은 유지)
 */
export const RewindSheet: React.FC = () => {
  const actions = useTurnActions();
  const targetId = useRewindStore((state) => state.target);
  const close = useRewindStore((state) => state.close);
  const turn = useChatStore((state) => state.turns.find((item) => item.id === targetId) ?? null);
  const turns = useChatStore((state) => state.turns);
  // 되돌릴 수 없는 결정이라 무엇을 잃고 무엇이 남는지 숫자로 (목업 14-06 영향 요약)
  const impact = rewindImpactOf(turns, targetId);
  const impactText = impact ? rewindImpactText(impact) : null;
  const [busy, setBusy] = useState(false);

  const confirm = async (): Promise<void> => {
    setBusy(true);
    const done = turn?.userMessageId ? await actions?.rewind(turn.id, turn.userMessageId) : false;
    setBusy(false);
    done && close();
    // 되감은 메시지는 입력창으로 (목업 14-07): 고쳐서 다시 보내는 흐름
    done && turn?.userText && requestComposerRestore(turn.userText);
  };

  return (
    <Sheet
      open={turn !== null}
      onOpenChange={(open) => open || close()}
      title="여기로 되감을까요?"
      description="대화만 이 메시지를 보내기 전으로 되돌립니다. 이후의 대화는 다시 불러올 수 없고, 이 메시지는 입력창으로 돌아옵니다."
      actions={
        <>
          <Button onClick={close}>취소</Button>
          <Button variant="destructive" loading={busy} onClick={() => void confirm()}>
            되감기
          </Button>
        </>
      }
    >
      <div data-component="RewindSheet" className="flex flex-col gap-stack-sm">
        <p className="line-clamp-3 rounded-lg bg-surface-sunken px-inset-card py-2 text-body whitespace-pre-wrap text-fg">
          {turn?.userText}
        </p>
        {impact && impactText && (
          <div data-component="RewindImpact" className="flex flex-col gap-stack-xs text-callout">
            <p className="text-fg">{impactText.chat}</p>
            {/* 파일은 되돌리지 않음 — 직접 되돌려야 할 수 있는 파일을 이름으로 (Git 패널·편집기에서) */}
            <p className="text-fg-secondary">{impactText.files}</p>
            {impact.paths.length > 0 && (
              <ul data-component="RewindKeptFiles" className="flex flex-col font-mono text-caption text-fg-secondary">
                {impact.paths.slice(0, REWIND_PATHS_SHOWN).map((path) => (
                  <li key={path} className="truncate">
                    {path}
                  </li>
                ))}
                {impact.paths.length > REWIND_PATHS_SHOWN && (
                  <li className="font-ui text-fg-tertiary">외 {impact.paths.length - REWIND_PATHS_SHOWN}개</li>
                )}
              </ul>
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
};
