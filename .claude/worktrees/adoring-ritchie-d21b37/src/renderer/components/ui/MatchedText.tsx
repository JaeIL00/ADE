import { Fragment } from "react";
import type { MatchRange } from "#shared/domain/match-highlight.mts";
import { cn } from "../../lib/cn.mts";

type MatchedTextProps = {
  readonly text: string;
  readonly ranges: readonly MatchRange[] | undefined;
  // 강조 글자 색 (이름은 --accent, 설명·경로는 기본색 — 굵기는 공통)
  readonly className?: string;
};

/**
 * 검색 결과의 일치한 글자 강조 (목업 03-05·08-15 "일치 글자 굵게"): 왜 이 결과인지 바로 보임
 * 팔레트·브랜치 메뉴 공용
 */
export const MatchedText: React.FC<MatchedTextProps> = ({ text, ranges, className }) =>
  !ranges || ranges.length === 0 ? (
    text
  ) : (
    <>
      {ranges.map(([start, end], index) => (
        <Fragment key={start}>
          {text.slice(ranges[index - 1]?.[1] ?? 0, start)}
          <mark data-match className={cn("bg-transparent font-semibold", className)}>
            {text.slice(start, end)}
          </mark>
        </Fragment>
      ))}
      {text.slice(ranges.at(-1)?.[1] ?? 0)}
    </>
  );
