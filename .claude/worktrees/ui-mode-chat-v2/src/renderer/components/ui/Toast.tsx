import { Toast as BaseToast } from "@base-ui/react/toast";
import { noticeParts } from "../../lib/error-text.mts";
import { cn } from "../../lib/cn.mts";
import { Icon } from "../../theme/icons.tsx";

// 표시 시간 4초, hover 중에는 유지 (DS 11.17)
const TOAST_TIMEOUT_MS = 4000;

/**
 * 오류 토스트: 닫을 때까지 유지 + 경고 아이콘 (읽기 프로그램에는 기본처럼 차분히 알림 —
 * priority "high"는 알림용 숨은 사본을 하나 더 그려 같은 글이 화면 구조에 두 번 생김)
 * 오류 문구는 원인 + 다음 행동이라 4초 안에 다 읽기 어렵고, 놓치면 무엇이 실패했는지 알 수 없음 (WCAG 2.2.1, VS Code 오류 알림)
 * 쌓이면 Provider 한도(3개)를 넘는 오래된 것부터 숨김
 */
// 오류 토스트: 무엇이 실패했는지가 제목, 원인·할 일은 설명 (MH — 제목이 늘 "오류"라 소식이 작은 줄에 묻혔음). 닫을 때까지 유지
export const errorToast = (message: string) => {
  const parts = noticeParts(message);
  return {
    title: parts.title,
    ...(parts.description ? { description: parts.description } : {}),
    type: "error",
    timeout: 0,
  } as const;
};

// 앱에 하나인 토스트 관리자: Provider 밖에서도 같은 참조
export const toastManager = BaseToast.createToastManager();

/**
 * 토스트 추가·닫기. 목록을 구독하지 않으므로 토스트가 뜨고 사라져도 쓰는 쪽이 다시 그려지지 않음
 * (목록까지 돌려주면 이 값에 의존하는 콜백이 토스트마다 새로 만들어짐)
 */
export const useToast = (): typeof toastManager => toastManager;

// 쌓인 토스트 목록
const ToastList: React.FC = () => {
  const { toasts } = BaseToast.useToastManager();
  return toasts.map((toast) => (
    <BaseToast.Root
      key={toast.id}
      toast={toast}
      data-component="Toast"
      className={cn(
        "flex w-max max-w-sheet items-start gap-stack-sm rounded-lg p-inset-card text-fg glass-l3",
        "transition duration-(--duration-base) ease-standard data-ending-style:-translate-y-2 data-ending-style:opacity-0",
        "data-limited:hidden data-starting-style:-translate-y-2 data-starting-style:opacity-0",
      )}
    >
      {/* 오류는 octagon-alert (경고 삼각형에 빨간색만 칠하면 경고·오류 모양이 섞임, DS 9.4 의미 계열) */}
      {toast.type === "error" && <Icon concept="blocked" size={16} className="mt-px shrink-0 text-danger" />}
      {/* 결과 알림 (목업 15-05·06): 끝남은 circle-check, 남은 일이 있으면 경고 삼각형 — 색과 모양을 함께 */}
      {toast.type === "success" && <Icon concept="resultSuccess" size={16} className="mt-px shrink-0 text-success" />}
      {toast.type === "warning" && <Icon concept="warning" size={16} className="mt-px shrink-0 text-warning" />}
      <BaseToast.Content className="flex flex-1 flex-col gap-stack-xs">
        <BaseToast.Title data-component="ToastTitle" className="text-callout font-medium" />
        <BaseToast.Description data-component="ToastDescription" className="text-caption text-fg-secondary" />
      </BaseToast.Content>
      {/* 되돌리기 등 동작 (actionProps가 있을 때만 그려짐) */}
      <BaseToast.Action className="hit-area relative h-control-sm shrink-0 rounded-md px-2 text-callout font-medium text-accent hover:bg-hover" />
      <BaseToast.Close
        aria-label="닫기"
        className="hit-area relative flex size-control-sm items-center justify-center rounded-md text-fg-secondary hover:bg-hover"
      >
        <Icon concept="close" size={12} />
      </BaseToast.Close>
    </BaseToast.Root>
  ));
};

/**
 * 토스트 영역: 타이틀 바 바로 아래 가운데 (DS 11.17 v0.8). 오른쪽 아래는 입력창의 전송·중단 버튼을 가려서 옮김. 앱 루트에 한 번 둠
 * @returns Provider + Viewport
 */
export const ToastProvider: React.FC<{ readonly children: React.ReactNode }> = ({ children }) => (
  <BaseToast.Provider timeout={TOAST_TIMEOUT_MS} toastManager={toastManager}>
    {children}
    <BaseToast.Portal>
      {/* 영역 이름 기본값은 영어 "Notifications" — 읽기 프로그램이 한국어 화면에서 영어로 읽음 */}
      <BaseToast.Viewport
        aria-label="알림"
        className="fixed top-(--toast-top) left-1/2 flex -translate-x-1/2 flex-col items-center gap-stack-sm outline-none"
      >
        <ToastList />
      </BaseToast.Viewport>
    </BaseToast.Portal>
  </BaseToast.Provider>
);
