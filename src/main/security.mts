import { type Session, type WebContents, shell } from "electron";
import { originOf } from "./origin.mts";

// 알림을 제외한 모든 권한 요청 거부 (4.1)
export const hardenSession = (session: Session): void => {
  session.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === "notifications"));
  session.setPermissionCheckHandler((_wc, permission) => permission === "notifications");
};

/**
 * 기본 브라우저로 열어도 되는 주소: https 전부 + 이 컴퓨터의 http (개발 서버 localhost:5173 등)
 * 루프백 http를 막으면 작업 탭·대화의 개발 서버 링크가 눌러도 아무 일도 없었음
 */
export const isOpenableExternal = (url: string): boolean => {
  const parsed = URL.canParse(url) ? new URL(url) : null;
  return (
    parsed !== null &&
    (parsed.protocol === "https:" ||
      (parsed.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname)))
  );
};

// 새 창 차단, https·루프백 http만 기본 브라우저로 열기, 외부 origin 탐색 차단 (4.3)
export const hardenWebContents = (contents: WebContents, appOrigin: string): void => {
  contents.setWindowOpenHandler(({ url }) => {
    isOpenableExternal(url) && void shell.openExternal(url);
    return { action: "deny" };
  });
  contents.on("will-navigate", (event, url) => {
    originOf(url) !== appOrigin && event.preventDefault();
  });
};
