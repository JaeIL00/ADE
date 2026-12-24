import type { UserMessageInput } from "#shared/domain/agent.mts";

/** 보낸 메시지의 행방: 어느 턴이 가져갔는지는 여기서만 정함 */
export type SentMessages = {
  // 아직 턴이 가져가지 않은 메시지 (보낸 순서). CLI가 죽으면 다시 보낼 것
  readonly waiting: readonly { readonly id: string; readonly message: UserMessageInput }[];
  // CLI가 시작했다고 알렸지만 그 턴이 아직 열리지 않은 메시지
  readonly started: readonly string[];
  // 결과가 오지 않은 턴이 있음: 이때 시작한 메시지는 그 턴에 끼어든 것
  readonly open: boolean;
  // CLI가 메시지 id로 알려 줌: 순서로 짐작하지 않음
  readonly identified: boolean;
};

export const noSentMessages: SentMessages = { waiting: [], started: [], open: false, identified: false };

export const recordSent = (sent: SentMessages, id: string, message: UserMessageInput): SentMessages => ({
  ...sent,
  waiting: [...sent.waiting, { id, message }],
});

type Named = {
  readonly type?: unknown;
  readonly subtype?: unknown;
  readonly state?: unknown;
  readonly command_uuid?: unknown;
  readonly user_message_uuid?: unknown;
  readonly user_message_uuids?: unknown;
};

/**
 * SDK 메시지 하나로 지금 턴이 가져간 메시지를 정함 (init이면 새로 열리는 턴)
 * 기준: 시작 알림(command_lifecycle, SDK 타입에는 없음) → 턴에 붙은 id → 둘 다 없는 CLI면 보낸 순서
 * @returns ids - 가져간 순서
 */
export const claimMessages = (
  sent: SentMessages,
  m: Named,
): { readonly sent: SentMessages; readonly ids: readonly string[] } => {
  const opening = m.type === "system" && m.subtype === "init";
  const lifecycle = m.type === "command_lifecycle";
  const attached = Array.isArray(m.user_message_uuids) ? m.user_message_uuids : [m.user_message_uuid];
  const named = new Set<unknown>([
    ...sent.started,
    ...(lifecycle && m.state === "started" ? [m.command_uuid] : []),
    ...attached,
  ]);
  const known = [...named].flatMap((id) => sent.waiting.find((message) => message.id === id)?.id ?? []);
  const identified = sent.identified || lifecycle || (opening && attached.some((id) => typeof id === "string"));
  const guessed = opening && !identified ? sent.waiting.slice(0, 1).map((message) => message.id) : [];
  const ids = !opening && !sent.open ? [] : known.length > 0 ? known : guessed;
  return {
    ids,
    sent: {
      waiting: ids.length > 0 ? sent.waiting.filter((message) => !ids.includes(message.id)) : sent.waiting,
      started: known.filter((id) => !ids.includes(id)),
      open: opening || (sent.open && m.type !== "result"),
      identified,
    },
  };
};
