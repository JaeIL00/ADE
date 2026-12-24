import { create } from "zustand";
import type { AppSettings } from "#shared/domain/config.mts";
import type { PonytailLevel, PonytailStatus } from "#shared/domain/ponytail.mts";
import { hasAdeBridge } from "../lib/runtime.mts";

type PonytailPrefsStore = AppSettings["ponytail"] & {
  // ponytail 플러그인 상태 (PT-01, 불러오기 전 null)
  readonly status: PonytailStatus | null;
  readonly refresh: () => Promise<void>;
  // 터미널에서 설치·켜기·끄기를 실행한 뒤: 상태가 바뀔 때까지 다시 읽음 (앱 안 터미널이라 창 포커스가 바뀌지 않음)
  readonly refreshUntilChanged: (left?: number) => void;
  readonly setDefault: (level: PonytailLevel) => Promise<boolean>;
  readonly setBandHidden: (hidden: boolean) => Promise<boolean>;
  // 앱 설정 ponytail에 저장 (다른 창은 settings.changed로 맞춤)
  readonly set: (patch: Partial<AppSettings["ponytail"]>) => void;
};

/**
 * ponytail 상태·선호 (전역): 설정 바 캡슐·작업 띠·설정 섹션이 함께 씀
 */
export const usePonytailPrefs = create<PonytailPrefsStore>()((set, get) => ({
  ledger: true,
  expanded: false,
  hintDismissed: false,
  status: null,
  refresh: async () => {
    const result = hasAdeBridge() ? await window.ade.invoke("ponytail.status", {}) : null;
    result?.ok && set({ status: result.value });
  },
  // shortcut: 3초 간격 최대 1분 — 설치가 더 걸리면 설정의 [다시 확인]이나 창 재활성화로 읽음
  refreshUntilChanged: (left = 20) => {
    const before = get().status?.state;
    setTimeout(() => {
      void get()
        .refresh()
        .then(() => get().status?.state === before && left > 1 && get().refreshUntilChanged(left - 1));
    }, 3_000);
  },
  setDefault: async (level) => {
    const result = hasAdeBridge() ? await window.ade.invoke("ponytail.setDefault", { level }) : null;
    result?.ok && set({ status: result.value });
    return result?.ok ?? false;
  },
  setBandHidden: async (hidden) => {
    const result = hasAdeBridge() ? await window.ade.invoke("ponytail.setBandHidden", { hidden }) : null;
    result?.ok && set({ status: result.value });
    return result?.ok ?? false;
  },
  set: (patch) => {
    const { ledger, expanded, hintDismissed } = get();
    const next = { ledger, expanded, hintDismissed, ...patch };
    set(next);
    hasAdeBridge() && void window.ade.invoke("settings.update", { patch: { ponytail: next } });
  },
}));

/**
 * 상태·설정 불러오기, 창이 다시 활성화되면 상태를 다시 읽음 (CLI에서 설치·`/ponytail band`를 했을 수 있음)
 * @returns 정리 함수
 */
export const startPonytailSync = (): (() => void) => {
  const { refresh } = usePonytailPrefs.getState();
  const load = (prefs: AppSettings["ponytail"]): void => usePonytailPrefs.setState(prefs);
  void refresh();
  hasAdeBridge() &&
    void window.ade.invoke("settings.get", {}).then((result) => result.ok && load(result.value.ponytail));
  const onFocus = (): void => void usePonytailPrefs.getState().refresh();
  window.addEventListener("focus", onFocus);
  const unsubscribe = hasAdeBridge()
    ? window.ade.onMainEvent((event) => event.type === "settings.changed" && load(event.config.ponytail))
    : () => undefined;
  return () => (window.removeEventListener("focus", onFocus), unsubscribe());
};
