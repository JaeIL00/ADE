import type { StoreApi } from "zustand";
import type { Attachment } from "#shared/domain/attachment.mts";
import type { RsshHost } from "#shared/domain/rssh.mts";
import type { RsshTarget } from "../../stores/rssh-target.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";

/**
 * 리버스 SSH 대화의 공유 연결 확인·열기 (목업 19): 열려 있거나 키 로그인이 되면 연결됨,
 * 인증 실패면 로그인 카드(비밀번호), 그 밖(기기 오프라인·시간 초과)은 오류 카드(다시 시도)
 * @param chatId - 이 연결을 쓰는 대화 탭 (마지막 대화가 떠나면 Main이 연결을 닫음)
 * @param password - 로그인 카드에서 받은 비밀번호 (ssh에만 넘기고 대화·기록에는 넣지 않음)
 * @returns 연결됐는지
 */
export const linkRssh = async (
  api: StoreApi<RsshTarget>,
  host: RsshHost,
  chatId: string,
  password?: string,
): Promise<boolean> => {
  const result = await window.ade.invoke(
    "rssh.connect",
    password === undefined ? { alias: host.alias, chatId } : { alias: host.alias, chatId, password },
  );
  const connected = result.ok && result.value.state === "connected";
  api.setState(
    !result.ok
      ? { link: "error", error: result.error.message }
      : { link: connected ? "connected" : "login", error: result.value.message ?? null, cwd: result.value.cwd },
  );
  return connected;
};

/**
 * 대화가 끝남 (탭 닫기·새 대화·다른 대화 열기): 서버 지정을 풀고, 그 서버를 쓰는 대화가 없으면 Main이 연결을 닫음
 */
export const releaseRssh = (api: StoreApi<RsshTarget>, chatId: string): void => {
  const host = api.getState().host;
  host && hasAdeBridge() && void window.ade.invoke("rssh.disconnect", { alias: host.alias, chatId });
  host && api.setState({ host: null, cwd: null, link: "checking", error: null, pending: null });
};

/**
 * 연결 전에 보낸 메시지를 들고 있음: 앞서 들고 있던 것 뒤에 이어 붙임 (덮어쓰면 앞 요청이 사라짐)
 */
export const holdMessage = (api: StoreApi<RsshTarget>, text: string, attachments: readonly Attachment[]): void => {
  const previous = api.getState().pending;
  api.setState({
    pending: previous
      ? { text: `${previous.text}\n${text}`, attachments: [...previous.attachments, ...attachments] }
      : { text, attachments },
  });
};

/**
 * 연결되면 들고 있던 메시지를 한 번 보냄
 * @returns 구독 해제
 */
export const resendOnConnect = (
  api: StoreApi<RsshTarget>,
  send: (text: string, attachments: readonly Attachment[]) => void,
): (() => void) =>
  api.subscribe((state, previous) => {
    const pending = state.link === "connected" && previous.link !== "connected" ? state.pending : null;
    pending && api.setState({ pending: null });
    pending && send(pending.text, pending.attachments);
  });
