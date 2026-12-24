// 알림 종류: 승인 대기(PM-03), 사용량 경고·한도(US-02·04)
// done: 창이 비활성일 때 턴이 끝남 (긴 작업을 맡기고 다른 앱에서 일하는 흐름)
export type NotifyKind = "approval" | "usage" | "done";

export type NotifierDeps = {
  // 앱 창 중 하나라도 포커스가 있는지
  readonly isFocused: () => boolean;
  // 띄운 알림을 닫는 함수를 돌려줌 (승인 알림은 새 알림·결정 시 닫음)
  readonly show: (title: string, body: string, onClick: () => void) => () => void;
  readonly setBadge: (text: string) => void;
  // 알림 클릭: 알림을 보낸 창을 앞으로 + Renderer에 대상 전달
  readonly onClick: (kind: NotifyKind, source: string) => void;
};

// 창이 비활성일 때만 시스템 알림 (활성이면 앱 안 토스트·카드로 충분)
export const shouldNotify = (focused: boolean): boolean => !focused;

// Dock 배지: 대기 승인 수, 0이면 지움
export const badgeText = (count: number): string => (count > 0 ? String(Math.min(count, 99)) : "");

// 창별 대기 수 합계
const totalOf = (pending: ReadonlyMap<string, number>): number =>
  [...pending.values()].reduce((sum, count) => sum + count, 0);

/**
 * 시스템 알림·Dock 배지 (M5-03). source: 보낸 작업 공간 ("창id:작업공간id", 여러 창·작업 공간의 대기 수를 합산)
 */
export const createNotifier = (deps: NotifierDeps) => {
  const state = {
    pending: new Map<string, number>() as ReadonlyMap<string, number>,
    // 창별 지금 떠 있는 승인 알림 닫기 (목업 06-07: 여러 건이면 쌓지 않고 갱신)
    approvalNotice: new Map<string, () => void>() as ReadonlyMap<string, () => void>,
  };
  const closeApproval = (source: string): void => {
    state.approvalNotice.get(source)?.();
    state.approvalNotice = new Map([...state.approvalNotice].filter(([id]) => id !== source));
  };
  const update = (next: ReadonlyMap<string, number>): void => {
    state.pending = next;
    deps.setBadge(badgeText(totalOf(next)));
  };
  return {
    notify: (kind: NotifyKind, title: string, body: string, source: string): boolean => {
      const show = shouldNotify(deps.isFocused());
      // 같은 창의 이전 승인 알림은 새 알림으로 바꿈 (알림 센터에 지난 승인이 쌓이지 않게)
      show && kind === "approval" && closeApproval(source);
      const close = show ? deps.show(title, body, () => deps.onClick(kind, source)) : null;
      close && kind === "approval" && (state.approvalNotice = new Map([...state.approvalNotice, [source, close]]));
      return show;
    },
    // 대기가 없어지면(앱에서 결정·중단) 지난 승인 알림도 닫음: 이미 끝난 일을 알림 센터에서 묻지 않게
    setPending: (count: number, source: string): void => {
      count === 0 && closeApproval(source);
      update(new Map([...state.pending, [source, count]]));
    },
    // 작업 공간을 닫으면 그 대기 수 제외
    forget: (source: string): void => {
      closeApproval(source);
      update(new Map([...state.pending].filter(([id]) => id !== source)));
    },
    // 창이 닫히면 그 창의 모든 작업 공간 대기 수 제외
    forgetWindow: (windowId: number): void =>
      [...new Set([...state.pending.keys(), ...state.approvalNotice.keys()])]
        .filter((source) => source.startsWith(`${windowId}:`))
        .forEach((source) => {
          closeApproval(source);
          update(new Map([...state.pending].filter(([id]) => id !== source)));
        }),
  };
};

export type Notifier = ReturnType<typeof createNotifier>;

// 알림 출처 열쇠 (창 + 작업 공간)
export const notifySourceKey = (windowId: number, workspaceId: string): string => `${windowId}:${workspaceId}`;

// 열쇠 → 창·작업 공간 (알림 클릭)
export const parseNotifySource = (source: string): { readonly windowId: number; readonly workspaceId: string } => {
  const at = source.indexOf(":");
  return { windowId: Number(source.slice(0, at)), workspaceId: source.slice(at + 1) };
};
