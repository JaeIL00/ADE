import { createContext, useContext } from "react";

// 하단 패널 머리 줄 오른쪽 자리: 터미널 세션 탭이 여기로 들어가 탭 바가 한 줄이 됨 (없으면 터미널 패널 안에 그림)
export const BottomBarSlotContext = createContext<HTMLElement | null>(null);

export const useBottomBarSlot = (): HTMLElement | null => useContext(BottomBarSlotContext);
