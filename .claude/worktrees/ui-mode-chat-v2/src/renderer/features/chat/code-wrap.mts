// 코드 블록 줄바꿈: auto는 대화 폭이 정함(theme.css chat-area < 560px면 켬), 누르면 그 블록만 고정
export type CodeWrap = "auto" | "on" | "off";

/**
 * 줄바꿈 버튼을 누른 뒤 상태
 * @param wrappedNow - 지금 화면에 줄바꿈되어 보이는지 (auto일 때 기준)
 */
export const nextWrap = (current: CodeWrap, wrappedNow: boolean): "on" | "off" =>
  (current === "auto" ? wrappedNow : current === "on") ? "off" : "on";
