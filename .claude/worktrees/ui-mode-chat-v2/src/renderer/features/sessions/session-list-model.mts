import type { SessionListItem } from "#shared/domain/session.mts";
import { relativeTimeText } from "#shared/domain/time-text.mts";

// 검색 중에는 날짜 대신 "결과 N개" 한 묶음 (목업 10-03a)
export type SessionGroupLabel = "고정" | "오늘" | "어제" | "지난 7일" | "이전" | `결과 ${number}개`;

export type SessionGroup = { readonly label: SessionGroupLabel; readonly items: readonly SessionListItem[] };

const DAY_MS = 86_400_000;
const ORDER: readonly SessionGroupLabel[] = ["고정", "오늘", "어제", "지난 7일", "이전"];

// 로컬 자정 기준 날짜 그룹 (DS 11.15)
export const groupLabelOf = (item: SessionListItem, now: number): SessionGroupLabel => {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  return item.pinned
    ? "고정"
    : item.lastModified >= midnight
      ? "오늘"
      : item.lastModified >= midnight - DAY_MS
        ? "어제"
        : item.lastModified >= midnight - 7 * DAY_MS
          ? "지난 7일"
          : "이전";
};

// 제목·첫 프롬프트 검색 (대소문자 무시, SS-05)
export const matchesQuery = (item: SessionListItem, query: string): boolean => {
  const needle = query.trim().toLowerCase();
  return (
    needle === "" ||
    item.title.toLowerCase().includes(needle) ||
    (item.firstPrompt ?? "").toLowerCase().includes(needle)
  );
};

/**
 * 보이는 대화를 날짜 그룹으로 (보관한 대화는 showArchived일 때만)
 * @returns 빈 그룹은 뺀 목록
 */
export const groupSessions = (
  items: readonly SessionListItem[],
  options: { readonly query: string; readonly showArchived: boolean; readonly now: number },
): readonly SessionGroup[] => {
  const visible = items.filter(
    (item) => (options.showArchived ? item.archived : !item.archived) && matchesQuery(item, options.query),
  );
  // 검색 중: 날짜 묶음 대신 결과 한 묶음, 고정 대화도 섞어 최근 수정 순 (목업 10-03a)
  const searching = options.query.trim() !== "";
  return searching
    ? visible.length > 0
      ? [{ label: `결과 ${visible.length}개`, items: visible.toSorted((a, b) => b.lastModified - a.lastModified) }]
      : []
    : ORDER.map((label) => ({
        label,
        items: visible.filter((item) => groupLabelOf(item, options.now) === label),
      })).filter((group) => group.items.length > 0);
};

// 빈 목록 안내 (목업 10-03b·10-06): 무엇이 없는지 + 어디서 찾는지
export type SessionsEmpty = {
  readonly icon: "search" | "archive" | "sessions";
  readonly title: string;
  readonly description: string;
  // 다른 쪽(보관함 ↔ 대화 목록)에 같은 검색어와 맞는 대화가 있으면 그쪽으로 넘기는 버튼
  readonly elsewhere: "보관함에서 검색" | "대화 목록에서 검색" | null;
};

/**
 * 빈 목록 안내: 검색 결과 없음(다른 쪽에 맞는 대화가 있으면 넘기기) · 보관함 비었음 · 모두 보관함 · 처음
 * @param items - 보관 여부와 상관없는 전체 대화
 */
export const sessionsEmptyOf = (
  items: readonly SessionListItem[],
  query: string,
  showArchived: boolean,
): SessionsEmpty => {
  const searching = query.trim() !== "";
  const elsewhere =
    searching && items.some((item) => item.archived !== showArchived && matchesQuery(item, query))
      ? showArchived
        ? "대화 목록에서 검색"
        : "보관함에서 검색"
      : null;
  const allArchived = items.length > 0 && items.every((item) => item.archived);
  return searching
    ? {
        icon: "search",
        title: `‘${query}’에 맞는 대화가 없습니다`,
        description: `제목과 첫 프롬프트만 찾습니다. ${
          elsewhere ? `${showArchived ? "대화 목록" : "보관함"}에 맞는 대화가 있습니다.` : "다른 낱말로 찾아 보세요."
        }`,
        elsewhere,
      }
    : showArchived
      ? { icon: "archive", title: "보관함이 비었습니다", description: "보관한 대화가 여기에 모입니다.", elsewhere }
      : allArchived
        ? {
            icon: "archive",
            title: "모든 대화를 보관했습니다",
            description: "아래 보관함에서 다시 꺼낼 수 있습니다. 새 대화는 입력창에서 시작하세요.",
            elsewhere,
          }
        : {
            icon: "sessions",
            title: "아직 대화가 없습니다",
            description: "입력창에서 첫 메시지를 보내면 여기에 남습니다.",
            elsewhere,
          };
};

// 목록에 아직 없는 지금 대화 (목업 10-09): 보내기 전 새 대화 · 보냈지만 기록 파일이 목록에 오기 전
export type DraftSessionRow = { readonly kind: "new" } | { readonly kind: "unsaved"; readonly title: string };

/**
 * 지금 대화 임시 행: 진행 중인 대화가 목록에 없는데 "아직 대화가 없습니다"·다른 대화만 보이면 지금 어디에 있는지 알 수 없음
 * @param liveId - 지금 대화 id (보내기 전 새 대화면 null)
 * @param firstPrompt - 지금 대화의 첫 메시지 (제목 대신)
 * @param loading - 다른 대화를 불러오는 중 (선택이 그쪽으로 옮겨 감)
 * @returns 검색·보관함·불러오는 중이거나 이미 목록에 있으면 null. 대화가 하나도 없는 새 대화는 빈 상태(목업 10-10)가 맡음
 */
export const draftSessionRowOf = (options: {
  readonly items: readonly SessionListItem[];
  readonly liveId: string | null;
  readonly firstPrompt: string | null;
  readonly query: string;
  readonly showArchived: boolean;
  readonly loading: boolean;
}): DraftSessionRow | null => {
  const hidden = options.showArchived || options.query.trim() !== "" || options.loading;
  const listed = options.liveId !== null && options.items.some((item) => item.sessionId === options.liveId);
  const title = options.firstPrompt?.split("\n")[0]?.trim() || "새 대화";
  return hidden || listed
    ? null
    : options.liveId !== null
      ? { kind: "unsaved", title }
      : options.items.some((item) => !item.archived)
        ? { kind: "new" }
        : null;
};

// 상대 시각 (행 2줄): 앱 공통 (DS 13.3) — 예전엔 끝없이 "214일 전". 날짜별 묶음이라 어제는 시각으로
export const relativeTime = (at: number, now: number): string => relativeTimeText(at, now, { grouped: true });

/**
 * 행 2줄 글자: 첫 프롬프트 · 상대 시각. 제목이 첫 프롬프트 첫 줄에서 왔으면 같은 글을 두 번 쓰지 않게 프롬프트는 뺌
 * @returns "첫 프롬프트 · 3시간 전" 또는 "3시간 전"
 */
export const sessionMeta = (item: SessionListItem, now: number, query = ""): string => {
  const promptLine = item.firstPrompt?.split("\n")[0]?.trim() ?? "";
  const prompt = promptLine && promptLine !== item.title ? item.firstPrompt : null;
  return [prompt && excerptAround(prompt, query), relativeTime(item.lastModified, now)].filter(Boolean).join(" · ");
};

// 일치 앞에 남길 글자 수 (앞 맥락이 조금 보이게 — 사이드 패널 한 줄은 한글 16자 안팎)
const EXCERPT_LEAD = 8;

/**
 * 검색어가 글 뒤쪽에 있으면 앞을 "…"로 줄여 일치가 한 줄 안에 보이게 (목업 10-03a — 행은 한 줄 말줄임이라 뒤쪽 일치는 잘려 안 보임)
 * @returns 일치가 앞쪽이거나 없으면 그대로
 */
export const excerptAround = (text: string, query: string): string => {
  const needle = query.trim().toLowerCase();
  const at = needle === "" ? -1 : text.toLowerCase().indexOf(needle);
  return at > EXCERPT_LEAD * 2 ? `…${text.slice(at - EXCERPT_LEAD)}` : text;
};

// 가상 스크롤 한 행: 그룹 제목 또는 대화
export type SessionListRow =
  | { readonly kind: "header"; readonly key: string; readonly label: SessionGroupLabel }
  | { readonly kind: "item"; readonly key: string; readonly item: SessionListItem };

// 그룹 목록 → 제목·대화가 섞인 한 줄 목록 (대화가 수백 개여도 보이는 행만 그림)
export const flattenGroups = (groups: readonly SessionGroup[]): readonly SessionListRow[] =>
  groups.flatMap((group): readonly SessionListRow[] => [
    { kind: "header", key: `group:${group.label}`, label: group.label },
    ...group.items.map((item): SessionListRow => ({ kind: "item", key: item.sessionId, item })),
  ]);

/**
 * 행에 보일 브랜치: 지금 브랜치와 같으면 숨김 (모든 행의 같은 "main"은 소음, 다를 때만 맥락이 다름을 알림)
 * @param current - 지금 브랜치 (저장소가 아니거나 모르면 null → 항상 보임)
 */
export const branchBadgeOf = (branch: string | null | undefined, current: string | null): string | null =>
  branch && branch !== current ? branch : null;

/**
 * 다른 브랜치에서 시작한 대화 안내 (목업 10-02): 연 대화의 시작 브랜치가 지금 체크아웃과 다를 때만
 * 자동으로 체크아웃하지 않음 — Claude가 기억하는 파일 내용과 지금 파일이 다를 수 있다는 사실만
 * @returns 안내 문장, 같거나 모르면 null
 */
export const branchMismatchNotice = (start: string | null | undefined, current: string | null): string | null =>
  start && current && start !== current
    ? `이 대화는 ${start} 브랜치에서 시작했습니다 · 지금은 ${current}입니다. 그때와 파일 내용이 다를 수 있습니다.`
    : null;

type RowKey = {
  readonly key: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
};

/**
 * 대화 행 키 (목업 10-05·10-06, 탐색기와 같은 키): F2 이름 변경 · 지금 대화 행에서 ⏎ 이름 변경(Finder) · ⌘⌫ 보관
 * @param active - 지금 대화 행 (다른 행의 ⏎는 여는 동작 그대로)
 */
export const sessionRowKeyAction = (event: RowKey, active: boolean): "rename" | "archive" | null => {
  const plain = !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
  return (event.key === "F2" && plain) || (event.key === "Enter" && plain && active)
    ? "rename"
    : event.key === "Backspace" && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey
      ? "archive"
      : null;
};
