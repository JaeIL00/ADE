import { create } from "zustand";

// 사용량 대시보드 탭 (US-05, 목업 11-08): 검토 패널의 앱 전용 탭 하나 — 파일 탭과 따로 관리 (파일 경로가 없음)
type UsageTabState = {
  readonly open: boolean;
  // 열려 있어도 파일 탭을 누르면 뒤로 (다시 누르면 앞으로)
  readonly active: boolean;
  readonly days: 7 | 30;
  // 프로젝트별 표에서 고른 프로젝트 (목업 11-08 행 클릭 필터, 머리에 칩) — 없으면 전부
  readonly project: { readonly cwd: string; readonly name: string } | null;
  readonly show: () => void;
  readonly hide: () => void;
  readonly close: () => void;
  readonly setDays: (days: 7 | 30) => void;
  readonly setProject: (project: { readonly cwd: string; readonly name: string } | null) => void;
};

export const useUsageTabStore = create<UsageTabState>()((set) => ({
  open: false,
  active: false,
  days: 7,
  project: null,
  show: () => set({ open: true, active: true }),
  hide: () => set({ active: false }),
  // 닫으면 필터도 풂 (다시 열면 전체부터)
  close: () => set({ open: false, active: false, project: null }),
  setDays: (days) => set({ days }),
  setProject: (project) => set({ project }),
}));
