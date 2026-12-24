import { searchedLabel } from "#shared/domain/cli.mts";
import { cn } from "../../lib/cn.mts";
import { shortenHome } from "./start-model.mts";

/**
 * claude를 찾지 못했을 때 확인한 곳 (목업 01-05·12-03: 어디를 봤는지 숨기지 않음, P5)
 * 설정의 설명 칸(인라인) 안에도 들어가므로 span + 목록 역할
 */
export const CliSearchedList: React.FC<{ readonly searched: readonly string[]; readonly className?: string }> = ({
  searched,
  className,
}) =>
  searched.length > 0 ? (
    <span data-component="CliSearched" className={cn("flex flex-col", className)}>
      <span className="text-fg-tertiary">확인한 곳</span>
      <span role="list" aria-label="확인한 곳" className="flex flex-col">
        {searched.map((place) => (
          // 경로만 고정폭 (한글 설명을 고정폭으로 쓰면 어절 사이가 벌어짐, DS 4.1)
          <span role="listitem" key={place} className={place === "$PATH" ? undefined : "font-mono"}>
            {place === "$PATH" ? searchedLabel(place) : shortenHome(place)}
          </span>
        ))}
      </span>
    </span>
  ) : null;
