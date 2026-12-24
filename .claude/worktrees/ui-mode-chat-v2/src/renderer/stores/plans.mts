import { useMemo } from "react";
import { create } from "zustand";
import { type Plan, dropUnstarted, parsePlan, withoutUnstartedLinks } from "#shared/domain/plan.mts";
import { errorToast, toastManager } from "../components/ui/Toast.tsx";

// 저장 키: 작업 공간 폴더 + 브랜치 (작업 공간 안에서 브랜치를 바꾸면 그 브랜치의 계획)
// shortcut: 앱 로컬 저장소(작업·리뷰 기록과 같은 곳) — 창 간 실시간 공유가 필요해지면 main 저장 + 이벤트로
export const planKeyOf = (root: string, branch: string): string => `ade.plan:${root}#${branch}`;

const load = (key: string): Plan | null => {
  try {
    const plan = parsePlan(JSON.parse(window.localStorage.getItem(key) ?? "null"));
    // 탭은 복원하지 않으므로 지난 실행의 시작 전 링크는 버림
    return plan && withoutUnstartedLinks(plan);
  } catch {
    return null;
  }
};

const save = (key: string, plan: Plan): void => {
  try {
    window.localStorage.setItem(key, JSON.stringify(plan));
  } catch {
    // 저장할 수 없으면 이번 실행 동안만
  }
};

type PlansStore = {
  readonly plans: Readonly<Record<string, Plan | null>>;
  // change가 null을 돌려주거나 같은 값이면 그대로, 형식에 맞지 않으면 그대로 두고 false
  readonly update: (key: string, change: (plan: Plan | null) => Plan | null) => boolean;
};

/**
 * 작업 공간별 작업 계획 (목업 24): 목표·단계·확정 사항·붙은 채팅
 */
export const usePlans = create<PlansStore>()((set) => ({
  plans: {},
  update: (key, change) => {
    const current = readPlan(key);
    const next = change(current);
    const changed = next !== null && next !== current;
    // 한 칸이라도 상한을 넘으면 다음 실행에 parsePlan이 계획 전체를 버리므로 저장 전에 검사
    const valid = !changed || parsePlan(next) !== null;
    changed && !valid && console.error("작업 계획 저장 거부: 형식에 맞지 않음", key);
    changed && !valid && toastManager.add(errorToast("저장하지 못했어요 · 내용이 너무 길어요"));
    changed && valid && save(key, next);
    changed && valid && set((state) => ({ plans: { ...state.plans, [key]: next } }));
    return valid;
  },
}));

export const readPlan = (key: string): Plan | null => {
  const known = usePlans.getState().plans[key];
  return known === undefined ? load(key) : known;
};

export const updatePlan = (key: string, change: (plan: Plan | null) => Plan | null): boolean =>
  usePlans.getState().update(key, change);

// 대화 탭을 닫으면 불러온 계획들에서 그 탭의 시작 전 링크를 뗌 (탭 id는 작업 공간 id를 품어 다른 작업 공간과 겹치지 않음)
export const dropUnstartedLinks = (tab: string): void =>
  Object.keys(usePlans.getState().plans).forEach((key) => updatePlan(key, (plan) => plan && dropUnstarted(plan, tab)));

// 화면에서 구독 (키가 없으면 null)
export const usePlan = (key: string | null): Plan | null => {
  const known = usePlans((state) => (key === null ? null : state.plans[key]));
  // 스토어에 없는 키는 저장소에서 한 번 읽음 (선택자에서 읽으면 매번 새 값)
  const loaded = useMemo(() => (key === null || known !== undefined ? null : load(key)), [key, known]);
  return known === undefined ? loaded : known;
};

// 계획 줄 (작업 공간 id별): 출시 보고에 실어 개요·레일이 씀
export type PlanReport = { readonly goal: string; readonly where: string; readonly suggestions: number };
export const usePlanReports = create<Readonly<Record<string, PlanReport | null>>>()(() => ({}));
