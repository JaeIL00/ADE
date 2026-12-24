type Disposable = { readonly dispose: () => void };

/**
 * GPU(WebGL) 렌더러 켜고 끄기: 보이는 터미널만 컨텍스트를 가짐
 * Chromium은 렌더러당 활성 WebGL 컨텍스트가 16개라, 숨긴 탭·작업 공간까지 붙이면 오래된 것부터 잃음
 * @param attach - 렌더러를 붙이고 해제 핸들을 돌려줌 (실패하면 null), onLost는 컨텍스트를 잃을 때
 * @param onLost - 컨텍스트 손실 알림 (로그)
 */
export const createGpuToggle = (attach: (onLost: () => void) => Disposable | null, onLost?: () => void) => {
  const state: { current: Disposable | null } = { current: null };
  const release = (): void => {
    state.current?.dispose();
    state.current = null;
  };
  // 잃은 렌더러는 버림 (다시 보일 때 새로 붙임)
  const lost = (): void => {
    release();
    onLost?.();
  };
  return {
    set: (on: boolean): void => {
      on && state.current === null && (state.current = attach(lost));
      !on && release();
    },
    dispose: release,
  };
};
