// 지금 포커스가 대화 영역(입력창·카드)에 있거나 아무 데도 없는지
// 승인·질문 카드는 이때만 기본 버튼으로 포커스를 가져감: 편집기·터미널에서 입력 중이면 ⏎가 "이번만 허용"이 되던 문제
export const focusIsInChat = (): boolean => {
  const here = document.activeElement;
  return here === null || here === document.body || here.closest("[data-component=ChatPanel]") !== null;
};

// 질문 카드 첫 선택지 → 승인 카드 기본 버튼 순으로 포커스 (알림 클릭·에디터 배너 "채팅에서 보기")
export const focusPendingDecision = (): void => {
  const button =
    document.querySelector<HTMLElement>(
      "[data-component=QuestionDock] [role=radio], [data-component=QuestionDock] [role=checkbox]",
    ) ?? document.querySelector<HTMLElement>("[data-component=ApprovalDock] [data-default-action]");
  button?.scrollIntoView({ block: "nearest" });
  button?.focus();
};
