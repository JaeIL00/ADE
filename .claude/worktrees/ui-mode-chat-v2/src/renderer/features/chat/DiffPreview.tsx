import { memo, useState } from "react";
import { cn } from "../../lib/cn.mts";
import { type DiffLine, diffStat } from "./line-diff.mts";

// 목업: diff 최대 12줄, 넘으면 전체 보기
const PREVIEW_LINES = 12;
// 펼쳐도 이만큼만 그림 (수만 줄 파일을 통째로 DOM에 올리지 않음)
const EXPANDED_LINES = 2_000;

const MARK: Readonly<Record<DiffLine["type"], string>> = { add: "+", del: "−", ctx: " " };
const TONE: Readonly<Record<DiffLine["type"], string>> = {
  add: "bg-diff-add text-fg",
  del: "bg-diff-del text-fg",
  ctx: "text-fg-secondary",
};

// 바뀐 줄 수 (+N −M): 카드 머리 줄의 파일 경로 옆 (GitHub·Xcode 변경 목록처럼). diff 아래 홀로 남은 "+1"이 떠 보였음
// removedUnknown: 지운 줄 수를 모름 (Write 덮어쓰기 — 지금 내용은 비교에 없어 "−0"이 거짓이 됨)
export const DiffStat: React.FC<{ readonly lines: readonly DiffLine[]; readonly removedUnknown?: boolean }> = ({
  lines,
  removedUnknown = false,
}) => {
  const stat = diffStat(lines);
  const removed = !removedUnknown && stat.removed > 0;
  return stat.added > 0 || removed ? (
    <span data-component="DiffStat" className="flex shrink-0 gap-1 text-caption numeric">
      {/* 0인 쪽은 생략 (git --shortstat처럼): 빨간 "−0"은 지운 게 없는데 삭제 신호로 읽힘 */}
      {stat.added > 0 && <span className="text-success">+{stat.added}</span>}
      {removed && <span className="text-danger">−{stat.removed}</span>}
    </span>
  ) : null;
};

// 줄 diff 미리보기 (R1 카드, DS 11.8)
// onOpenReview: 좁은 대화(< 560px)에서 긴 diff를 검토 열로 넘기는 버튼 (theme.css chat-area)
export const DiffPreview = memo<{
  readonly lines: readonly DiffLine[];
  readonly onOpenReview?: (() => void) | undefined;
}>(({ lines, onOpenReview }) => {
  const [expanded, setExpanded] = useState(false);
  const shown = lines.slice(0, expanded ? EXPANDED_LINES : PREVIEW_LINES);
  const omitted = expanded ? lines.length - shown.length : 0;
  return (
    <div data-component="DiffPreview" className="flex flex-col">
      <pre className="overflow-x-auto font-mono text-code">
        {shown.map((line, index) => (
          <div key={index} className={cn("flex gap-2 px-inset-card", TONE[line.type])}>
            <span aria-hidden className="w-(--diff-sign-w) shrink-0 select-none">
              {MARK[line.type]}
            </span>
            <span data-diff-text className="whitespace-pre">
              {line.text || " "}
            </span>
          </div>
        ))}
      </pre>
      {/* 바뀐 줄 수는 머리 줄(파일 경로 옆)의 DiffStat — 여기는 펼치기·생략 안내가 있을 때만 */}
      {(lines.length > PREVIEW_LINES || omitted > 0) && (
        <div className="flex items-center gap-2 px-inset-card pt-1 text-caption text-fg-tertiary numeric">
          {lines.length > PREVIEW_LINES && (
            <button
              type="button"
              onClick={() => setExpanded((value) => !value)}
              className="text-accent hover:underline"
            >
              {expanded ? "접기" : `전체 보기 (${lines.length}줄)`}
            </button>
          )}
          {lines.length > PREVIEW_LINES && onOpenReview && (
            <button type="button" data-diff-review onClick={onOpenReview} className="text-accent hover:underline">
              검토 열에서 보기
            </button>
          )}
          {omitted > 0 && (
            <span>
              앞 {EXPANDED_LINES.toLocaleString()}줄만 표시 · {omitted.toLocaleString()}줄 생략
            </span>
          )}
        </div>
      )}
    </div>
  );
});
DiffPreview.displayName = "DiffPreview";
