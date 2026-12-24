// preload가 없는 일반 브라우저(미리보기 패널)에서 실행 중인지 확인
export const hasAdeBridge = (): boolean => "ade" in window;
