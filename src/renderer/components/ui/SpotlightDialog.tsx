import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { useEffect, useState } from "react";
import { cn } from "../../lib/cn.mts";

/**
 * 닫힐 때 열기 전 포커스로 복귀 (WAI-ARIA 대화상자 패턴)
 * 열린 채로 마운트·닫히면 바로 언마운트돼 Base UI의 복귀가 돌지 않아 포커스가 body로 사라졌음
 * 실행한 명령이 포커스를 옮겼으면(파일 열기 → 에디터 등) 그쪽을 따름
 */
const useReturnFocus = (): void => {
  const [previous] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));
  useEffect(
    () => () => {
      requestAnimationFrame(() => {
        const lost = document.activeElement === null || document.activeElement === document.body;
        lost && previous?.isConnected && previous.focus({ preventScroll: true });
      });
    },
    [previous],
  );
};

type SpotlightDialogProps = {
  readonly onClose: () => void;
  readonly label: string;
  readonly children: React.ReactNode;
  readonly className?: string;
};

/**
 * Spotlight형 대화상자 (UX 5B): 스크림 없이 창 위쪽 불투명 표면, Esc·바깥 클릭으로 닫힘
 * 열려 있을 때만 그림 (부모가 조건부 렌더)
 */
export const SpotlightDialog: React.FC<SpotlightDialogProps> = ({ onClose, label, children, className }) => {
  useReturnFocus();
  return (
    <BaseDialog.Root open onOpenChange={(open) => !open && onClose()}>
      <BaseDialog.Portal>
        <BaseDialog.Popup
          aria-label={label}
          className={cn(
            "fixed top-(--palette-top) left-1/2 flex w-(--palette-w) max-w-11/12 -translate-x-1/2 flex-col overflow-hidden rounded-xl",
            "text-fg popover-solid outline-none",
            "transition-(--transition-enter) duration-(--duration-base) ease-spring data-ending-style:scale-98 data-ending-style:opacity-0 data-starting-style:scale-98 data-starting-style:opacity-0",
            className,
          )}
        >
          {children}
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
};
