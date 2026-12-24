import { AlertDialog as BaseAlertDialog } from "@base-ui/react/alert-dialog";
import { useRef } from "react";
import { cn } from "../../lib/cn.mts";
import { Button } from "./Button.tsx";
import { useReturnFocus } from "./return-focus.mts";

type AlertDialogProps = {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  // 원인 + 결과 (되돌릴 수 없는지 명시, DS 13장)
  readonly description: string;
  // 동사로 시작하는 실행 라벨 ("휴지통으로 이동", "모두 허용")
  readonly confirmLabel: string;
  readonly onConfirm: () => void;
  readonly cancelLabel?: string;
  // 파괴 동작이면 Destructive 버튼 (DS 11.1)
  readonly destructive?: boolean;
  // 왼쪽에 떨어뜨려 두는 세 번째 동작 (예: "저장 안 함", macOS 규칙)
  readonly extraAction?: { readonly label: string; readonly onClick: () => void };
  // 기본 포커스: R3 확인은 취소(기본값), 저장 확인처럼 안전한 실행이면 confirm
  readonly defaultFocus?: "cancel" | "confirm";
};

/**
 * R3 확인 대화상자 (DS 11.17): 기본 포커스는 "취소"
 * @returns 모달 경고 대화상자
 */
export const AlertDialog: React.FC<AlertDialogProps> = ({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
  cancelLabel = "취소",
  destructive = false,
  extraAction,
  defaultFocus = "cancel",
}) => {
  // Enter 한 번으로 파괴 동작이 실행되지 않도록 기본은 취소에 포커스
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  // Return을 받는 기본 버튼이 가장 강하게 보임 (HIG 경고창: 기본은 강조 채움, 파괴 동작은 빨간 글자).
  // 기본이 취소인데 실행을 빨간 채움으로 그리면 시선과 키보드가 다른 버튼을 가리킴 (P5)
  const cancelDefault = defaultFocus === "cancel";
  // 닫으면 연 직전 포커스로 (연 곳이 사라졌으면 그 전 요소로)
  const returnFocus = useReturnFocus();
  return (
    <BaseAlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <BaseAlertDialog.Portal>
        <BaseAlertDialog.Backdrop className="fixed inset-0 bg-scrim transition-opacity duration-(--duration-slow) data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <BaseAlertDialog.Popup
          initialFocus={defaultFocus === "confirm" ? confirmRef : cancelRef}
          finalFocus={returnFocus}
          className={cn(
            "fixed top-1/2 left-1/2 flex w-alert -translate-1/2 flex-col gap-stack-md rounded-xl p-inset-dialog",
            "text-fg modal-l4 outline-none",
            "transition-opacity duration-(--duration-slow) data-ending-style:opacity-0 data-starting-style:opacity-0",
          )}
        >
          <BaseAlertDialog.Title className="text-title-2">{title}</BaseAlertDialog.Title>
          <BaseAlertDialog.Description className="text-body text-fg-secondary">
            {description}
          </BaseAlertDialog.Description>
          <div className="flex justify-end gap-stack-sm pt-stack-sm">
            {extraAction && (
              <Button
                className="mr-auto"
                onClick={() => {
                  extraAction.onClick();
                  onOpenChange(false);
                }}
              >
                {extraAction.label}
              </Button>
            )}
            <BaseAlertDialog.Close
              render={<Button ref={cancelRef} variant={cancelDefault ? "primary" : "secondary"} />}
            >
              {cancelLabel}
            </BaseAlertDialog.Close>
            <Button
              ref={confirmRef}
              variant={cancelDefault ? "secondary" : destructive ? "destructive" : "primary"}
              className={cn(cancelDefault && destructive && "text-danger")}
              onClick={() => {
                onConfirm();
                onOpenChange(false);
              }}
            >
              {confirmLabel}
            </Button>
          </div>
        </BaseAlertDialog.Popup>
      </BaseAlertDialog.Portal>
    </BaseAlertDialog.Root>
  );
};
