import { hasAdeBridge } from "./runtime.mts";

/**
 * 텍스트 복사: 앱에서는 권한 핸들러가 navigator.clipboard를 막으므로 Main 클립보드 사용
 * @returns 복사했는지
 */
export const copyText = async (text: string): Promise<boolean> =>
  hasAdeBridge()
    ? (await window.ade.invoke("clipboard.writeText", { text })).ok
    : navigator.clipboard.writeText(text).then(
        () => true,
        () => false,
      );
