import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { cn } from "../../lib/cn.mts";
import { useReturnFocus } from "./return-focus.mts";

type SheetProps = {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly description?: string;
  readonly children?: React.ReactNode;
  // 오른쪽 정렬 버튼 영역 (예: [열지 않기] [신뢰하고 열기])
  readonly actions: React.ReactNode;
  // 처음 포커스할 요소 (안전한 선택지. 없으면 첫 포커스 가능 요소)
  readonly initialFocus?: React.RefObject<HTMLElement | null>;
  // 닫은 뒤 포커스할 요소 (상태로 연 시트는 여는 버튼이 트리거가 아니라 돌아갈 곳이 늘 같지 않음)
  readonly finalFocus?: React.RefObject<HTMLElement | null>;
  // 미리보기처럼 내용이 넓은 시트 (720px)
  readonly wide?: boolean;
};

/**
 * 시트 (DS 11.17): 타이틀 바 아래에서 내려오는 모달, 너비 520px
 * @returns 신뢰 확인·되감기·PR 시트의 공통 틀
 */
export const Sheet: React.FC<SheetProps> = ({
  open,
  onOpenChange,
  title,
  description,
  children,
  actions,
  initialFocus,
  finalFocus,
  wide = false,
}) => {
  // 닫으면 연 직전 포커스로 (팔레트처럼 연 곳이 사라졌으면 그 전 요소로) — 지정한 곳이 있으면 그쪽
  const returnFocus = useReturnFocus();
  return (
    <BaseDialog.Root open={open} onOpenChange={onOpenChange}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="fixed inset-0 bg-scrim transition-opacity duration-(--duration-slow) data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <BaseDialog.Popup
          {...(initialFocus ? { initialFocus } : {})}
          finalFocus={finalFocus ?? returnFocus}
          className={cn(
            "fixed top-bar-lg left-1/2 flex max-h-4/5 max-w-full -translate-x-1/2 flex-col gap-stack-lg rounded-xl p-inset-dialog",
            wide ? "w-(--preview-w)" : "w-sheet",
            "text-fg modal-l4 outline-none",
            "transition-(--transition-enter) duration-(--duration-slow) ease-standard",
            "data-ending-style:-translate-y-4 data-ending-style:opacity-0 data-starting-style:-translate-y-4 data-starting-style:opacity-0",
          )}
        >
          <div className="flex flex-col gap-stack-xs">
            <BaseDialog.Title className="text-title-2">{title}</BaseDialog.Title>
            {description && (
              <BaseDialog.Description className="text-body text-fg-secondary">{description}</BaseDialog.Description>
            )}
          </div>
          {children && <div className="min-h-0 overflow-y-auto">{children}</div>}
          <div className="flex justify-end gap-stack-sm">{actions}</div>
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
};

// 시트 안에서 닫기 동작으로 쓰는 래퍼 (Base UI Close를 components/ui 밖에 노출하지 않음)
export const SheetClose = BaseDialog.Close;
