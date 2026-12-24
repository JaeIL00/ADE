import type { Attachment } from "#shared/domain/attachment.mts";
import type { RsshHost } from "#shared/domain/rssh.mts";
import { createChatScoped } from "./scope.mts";

// 공유 연결 상태: 확인 중 · 연결됨 · 로그인 필요(인증 실패) · 오류(기기 오프라인·시간 초과 — 비밀번호로 해결 안 됨)
export type RsshLink = "checking" | "connected" | "login" | "error";

// 리버스 SSH 대화 (목업 19): 이 대화 탭이 다루는 서버 (없으면 일반 대화)
// pending: 로그인 때문에 보내지 못한 메시지 — 연결되면 그대로 보냄
export type RsshTarget = {
  readonly host: RsshHost | null;
  // 이 대화의 작업 폴더 (Main이 정함, 프로젝트와 분리). 연결을 확인하기 전에는 null
  readonly cwd: string | null;
  readonly link: RsshLink;
  readonly error: string | null;
  readonly pending: { readonly text: string; readonly attachments: readonly Attachment[] } | null;
};

export const useRsshTarget = createChatScoped<RsshTarget>(() => ({
  host: null,
  cwd: null,
  link: "checking",
  error: null,
  pending: null,
}));
