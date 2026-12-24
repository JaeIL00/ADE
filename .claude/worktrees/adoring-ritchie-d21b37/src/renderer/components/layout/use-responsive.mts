import { useSyncExternalStore } from "react";
import { type ResponsiveMode, responsiveMode } from "../../stores/layout.mts";

const subscribe = (onChange: () => void): (() => void) => {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
};

// 창 너비 구간 (DS 10.2)
export const useResponsiveMode = (): ResponsiveMode =>
  useSyncExternalStore(subscribe, () => responsiveMode(window.innerWidth));
