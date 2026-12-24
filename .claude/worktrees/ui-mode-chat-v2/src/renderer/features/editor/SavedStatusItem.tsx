import { useEffect, useState } from "react";
import { clockText } from "#shared/domain/time-text.mts";
import { useEditorStore } from "../../stores/editor.mts";
import { Icon } from "../../theme/icons.tsx";

// "저장됨"을 보이는 시간 (목업 04-15 ③: 2초 뒤 --duration-base 페이드, theme.css saved-notice와 같은 길이)
export const SAVED_NOTICE_MS = 2000;
// 페이드(--duration-base 240ms)까지 끝난 뒤 지움
const SAVED_NOTICE_TOTAL_MS = SAVED_NOTICE_MS + 240;

/**
 * 상태 바 "저장됨 · 14:32" (목업 04-15 ③): ⌘S가 디스크에 닿았음을 조용히 확인 — 토스트는 일상 동작에 시끄러움(P3)
 * 탭 점이 사라지는 것만으로는 저장됐는지, Claude가 다시 바꿨는지 구분하기 어려웠음
 */
export const SavedStatusItem: React.FC = () => {
  const lastSaved = useEditorStore((state) => state.lastSaved);
  // 다 보인 저장 (작업 화면을 다시 그려도 오래전 저장이 다시 뜨지 않게, 처음부터 지난 것은 다 본 것으로)
  const [seenToken, setSeenToken] = useState(() =>
    lastSaved && Date.now() - lastSaved.at >= SAVED_NOTICE_TOTAL_MS ? lastSaved.token : 0,
  );
  useEffect(() => {
    const timer = lastSaved
      ? setTimeout(() => setSeenToken(lastSaved.token), Math.max(0, lastSaved.at + SAVED_NOTICE_TOTAL_MS - Date.now()))
      : undefined;
    return () => clearTimeout(timer);
  }, [lastSaved]);
  return lastSaved && lastSaved.token !== seenToken ? (
    <span
      // 다시 저장하면 페이드를 처음부터
      key={lastSaved.token}
      role="status"
      data-component="SavedNotice"
      title={lastSaved.path}
      // 2초 뒤 페이드는 theme.css [data-component="SavedNotice"]
      className="flex items-center gap-2"
    >
      <Icon concept="resultSuccess" size={12} className="text-success" />
      저장됨 · {clockText(lastSaved.at)}
    </span>
  ) : null;
};
