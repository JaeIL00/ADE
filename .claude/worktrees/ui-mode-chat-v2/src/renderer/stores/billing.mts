import { create } from "zustand";
import type { BillingMode } from "#shared/domain/cli.mts";

// 지금 로그인의 요금 방식 (작업 공간이 사전 점검 결과로 채움): 비용 표시를 구독·API 키에 맞춤
export const useBillingStore = create<{ readonly mode: BillingMode }>(() => ({ mode: "unknown" }));

export const setBillingMode = (mode: BillingMode): void => useBillingStore.setState({ mode });

// 비용 이름: 구독은 청구되지 않는 API 환산값, API 키는 실제 비용, 모르면 추정
export const COST_LABEL: Readonly<Record<BillingMode, string>> = {
  subscription: "API 환산 비용",
  api: "비용",
  unknown: "추정 비용",
};
