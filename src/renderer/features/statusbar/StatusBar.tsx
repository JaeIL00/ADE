import { cn } from "../../lib/cn.mts";

export type StatusItem = {
  readonly id: string;
  readonly content: React.ReactNode;
  readonly tone?: "normal" | "warning" | "danger";
  // 툴팁 대신 쓰는 짧은 설명 (예: "마지막 수신: 13:02")
  readonly title?: string;
};

type StatusBarProps = {
  readonly start: readonly StatusItem[];
  readonly end: readonly StatusItem[];
};

const toneClass = { normal: "", warning: "text-warning", danger: "text-danger" } as const;

const Item: React.FC<{ readonly item: StatusItem }> = ({ item }) => {
  const tone = toneClass[item.tone ?? "normal"];
  return (
    <span
      title={item.title}
      data-status-item={item.id}
      className={cn(
        "status-item flex min-w-0 shrink-0 items-center gap-3 rounded-xs px-4 whitespace-nowrap numeric",
        tone,
      )}
    >
      {item.content}
    </span>
  );
};

// 항목 목록: 사이 세로 구분선은 CSS(status-item)가 그림 — 내용이 빈 항목(첫 대화 전 컨텍스트 등)은 숨기고
// 앞에 보이는 항목이 있을 때만 구분선을 그려 "| |"처럼 겹치거나 맨 앞에 남지 않음 (DS 11.14)
const Items: React.FC<{ readonly items: readonly StatusItem[] }> = ({ items }) =>
  items.map((item) => <Item key={item.id} item={item} />);

// 상태 바 (DS 11.14, 목업 StatusBar): L1 24px, 숫자 고정폭. 사용량·TS 항목은 M4.5·M5에서 추가
export const StatusBar: React.FC<StatusBarProps> = ({ start, end }) => (
  <footer
    data-component="StatusBar"
    // 좁은 창에서도 페이지를 넓히지 않게 넘치는 항목은 잘라냄 (DS 16장 1024px)
    className="flex h-bar-sm min-w-0 shrink-0 items-stretch overflow-hidden px-inset-panel text-caption text-fg-secondary glass-l1"
  >
    <Items items={start} />
    <span className="flex-1" />
    <Items items={end} />
  </footer>
);
