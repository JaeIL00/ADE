import { setTabFocus, useTabFocusStore } from "../../stores/tab-focus.mts";

/**
 * Tab 키로 포커스 이동 표시 (VS Code 상태 바 관례): 켜져 있을 때만 보이고 누르면 끔
 * 꺼져 있으면 아무것도 그리지 않음 (빈 상태 바 항목은 구분선까지 숨겨짐)
 */
export const TabFocusStatusItem: React.FC = () => {
  const on = useTabFocusStore((state) => state.on);
  return on ? (
    <button
      type="button"
      data-component="TabFocusStatusItem"
      title="편집기에서 Tab이 들여쓰기 대신 다음 요소로 이동합니다. 눌러서 끄기 (⌃⇧M)"
      onClick={() => setTabFocus(false)}
      className="rounded-xs px-1 hover:bg-hover"
    >
      Tab 키로 포커스 이동
    </button>
  ) : null;
};

// 켜고 끌 때 읽기 프로그램에 알림: 늘 그려 둔 live 영역의 글자만 바꿈 (상태 바 밖 — 상태 바 항목이 비지 않으면 빈 칸이 남음)
export const TabFocusAnnouncer: React.FC = () => {
  const on = useTabFocusStore((state) => state.on);
  return (
    <span role="status" className="sr-only">
      {on ? "Tab 키로 포커스 이동 켬. ⌃⇧M으로 끕니다" : "Tab 키로 들여쓰기"}
    </span>
  );
};
