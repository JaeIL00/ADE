import { create } from "zustand";

// 편집기 Tab 키로 포커스 이동 (Monaco tabFocusMode): 켜면 Tab이 들여쓰기 대신 다음 요소로 — 키보드만으로 편집기를 빠져나올 길
// 앱 전체에 하나 (VS Code처럼 편집기마다가 아니라 전역 상태)
export const useTabFocusStore = create<{ readonly on: boolean }>(() => ({ on: false }));

export const toggleTabFocus = (): void => useTabFocusStore.setState((state) => ({ on: !state.on }));
export const setTabFocus = (on: boolean): void => useTabFocusStore.setState({ on });
