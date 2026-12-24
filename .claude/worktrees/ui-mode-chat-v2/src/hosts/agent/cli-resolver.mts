// claude 실행 파일 경로 탐지기: 설정의 수동 경로 → 탐지 결과
export type CliDetect = (manualPath: string | null) => Promise<string | null>;

export type CliResolver = {
  readonly path: () => Promise<string | null>;
  // 설정이 바뀌거나 CLI를 업데이트한 뒤: 캐시를 비우고 다음 요청 때 다시 탐지
  readonly configure: (manualPath: string | null) => void;
};

/**
 * 찾은 경로는 Host가 살아 있는 동안 재사용 (세션 전 모델 확인·chat.start가 --version을 각각 띄우지 않게, UX 3)
 * @param detect - 수동 경로를 받아 실행 파일 경로를 찾음 (못 찾으면 null)
 * @param options.disabled - 가짜 Agent Host(E2E): claude를 실행하지 않으므로 탐지하지 않음
 */
export const createCliResolver = (detect: CliDetect, options: { readonly disabled?: boolean } = {}): CliResolver => {
  const state: { manual: string | null; found: string | null } = { manual: null, found: null };
  return {
    path: async () => (options.disabled ? null : (state.found ??= await detect(state.manual))),
    configure: (manualPath) => {
      state.manual = manualPath;
      state.found = null;
    },
  };
};
