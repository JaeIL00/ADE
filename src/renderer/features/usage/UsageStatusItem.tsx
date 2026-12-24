import type { RateLimitWindow } from "#shared/domain/agent.mts";
import {
  type UsageLevel,
  levelOf,
  overageLabel,
  percentOf,
  receivedLabel,
  remainingText,
  resetLabel,
} from "#shared/domain/usage.mts";
import { openSettings } from "../settings/open-settings.mts";
import { useLimitState } from "./use-limit.mts";
import { useState } from "react";
import { Button } from "../../components/ui/Button.tsx";
import { Meter } from "../../components/ui/Meter.tsx";
import { useLayoutStore } from "../../stores/layout.mts";
import { useUsageTabStore } from "../../stores/usage-tab.mts";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/Popover.tsx";
import { cn } from "../../lib/cn.mts";
import { useNow } from "../../lib/use-now.mts";
import { useChatStore } from "../../stores/chat.mts";
import { Icon } from "../../theme/icons.tsx";

const TEXT: Readonly<Record<UsageLevel, string>> = {
  normal: "text-fg-secondary",
  warning: "text-warning",
  danger: "text-danger",
  unknown: "text-fg-tertiary",
};

// 창 하나 (5시간·주간): 막대 + %. 초기화 시각은 경고 구간에서만 (평소엔 상세 팝오버, DS 11.14 점진적 공개)
const WindowMeter: React.FC<{
  readonly name: string;
  readonly window: RateLimitWindow | null;
  readonly thresholds: readonly number[];
  readonly now: number;
}> = ({ name, window, thresholds, now }) => {
  const percent = percentOf(window);
  const level = levelOf(percent, thresholds);
  const reset = resetLabel(window?.resetsAt ?? null, now);
  return percent === null ? null : (
    <span className={cn("flex items-center gap-1", TEXT[level])}>
      {name}
      <Meter percent={percent} level={level} label={`${name} 한도 사용률`} />
      {percent}%{level === "danger" && <Icon concept="warning" size={12} />}
      {(level === "warning" || level === "danger") && reset && (
        <span className="text-fg-tertiary">· {reset} 초기화</span>
      )}
    </span>
  );
};

// 상세 한 줄
const DetailRow: React.FC<{
  readonly name: string;
  readonly window: RateLimitWindow | null;
  readonly now: number;
  readonly thresholds: readonly number[];
}> = ({ name, window, now, thresholds }) => {
  const percent = percentOf(window);
  const reset = resetLabel(window?.resetsAt ?? null, now);
  return (
    // 사용률 한 줄 + 아래 초기화·남은 시간 (목업 11-02): 한 줄에 몰면 좁은 팝오버에서 "6일 / 3시간 남음"처럼 구절 중간에서 끊김
    <div data-component="UsageDetailRow" className="flex flex-col">
      <p className="flex justify-between gap-4">
        <span className="text-fg-secondary">{name}</span>
        {/* "사용"을 밝힘: 남은 %로 읽히지 않게 (Codex 상태 표시와 반대 방향이라 혼동 쉬움) */}
        <span className="numeric">{percent === null ? "정보 없음" : `${percent}% 사용`}</span>
      </p>
      {/* 넓은 막대 + 경고 기준 눈금 (목업 11-02): 다음 경고·한도까지 얼마나 남았는지 한눈에 */}
      {percent !== null && (
        <Meter
          percent={percent}
          level={levelOf(percent, thresholds)}
          label={`${name} 한도 사용률`}
          ticks={thresholds}
          className="my-1 h-3 w-full"
        />
      )}
      {/* 초기화 시각은 절대 시각, 남은 시간은 보조로 (DS 13.3) */}
      {reset && (
        <p className="text-right text-caption text-fg-tertiary numeric">
          {reset} 초기화
          {window?.resetsAt && window.resetsAt * 1000 > now ? ` · ${remainingText(window.resetsAt, now)}` : ""}
        </p>
      )}
    </div>
  );
};

/**
 * 상태 바 사용량 (M5-01, DS 11.14, US-01·02·04): 5시간·주간 막대, 값 없음이면 "여유 있음"
 * 아직 한 번도 받지 않았으면 "사용량 —" (모르는 것을 "여유 있음"으로 단정하지 않음, P5)
 * rate_limit_event는 세션 첫 턴에 한 번만 오므로 마지막 수신 시각을 함께 보여줌 (M0-S2)
 */
export const UsageStatusItem: React.FC<{ readonly thresholds: readonly number[] }> = ({ thresholds }) => {
  const layoutApi = useLayoutStore.useApi();
  const [open, setOpen] = useState(false);
  const now = useNow();
  const rateLimit = useChatStore((state) => state.rateLimit);
  const info = rateLimit?.info ?? null;
  // 재개 시각이 지나면 풀린 것으로 (다음 소식이 올 때까지 "한도 도달"로 남지 않게)
  const limited = useLimitState() !== null;
  const overage = overageLabel(info);
  const hasValues = percentOf(info?.fiveHour ?? null) !== null || percentOf(info?.sevenDay ?? null) !== null;
  const limitedReset = resetLabel(
    (info?.limitType === "seven_day" ? info.sevenDay?.resetsAt : info?.fiveHour?.resetsAt) ?? null,
    now,
  );
  // 이름이 내용을 덮으므로 보이는 값을 그대로 (이름만 "사용량"이면 읽기 프로그램이 퍼센트·한도 도달을 읽지 않았음)
  const windowsText = [
    ["5시간", percentOf(info?.fiveHour ?? null)],
    ["주간", percentOf(info?.sevenDay ?? null)],
  ]
    .flatMap(([name, percent]) => (percent === null ? [] : [`${name} ${percent}% 사용`]))
    .join(", ");
  const status = limited
    ? `한도 도달${limitedReset ? `, ${limitedReset} 재개` : ""}`
    : hasValues
      ? windowsText
      : rateLimit
        ? "여유 있음"
        : "정보 없음";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        data-component="UsageStatusItem"
        aria-label={`사용량: ${status}${overage ? `, ${overage}` : ""}`}
        className={cn(
          "flex h-full items-center gap-3 rounded-xs px-1 hover:bg-hover",
          limited && "bg-danger-subtle text-danger",
        )}
      >
        {limited ? (
          <span className="flex items-center gap-1 font-medium">
            <Icon concept="blocked" size={12} />
            한도 도달{limitedReset ? ` · ${limitedReset} 재개` : ""}
          </span>
        ) : hasValues ? (
          <>
            <WindowMeter name="5시간" window={info?.fiveHour ?? null} thresholds={thresholds} now={now} />
            <WindowMeter name="주간" window={info?.sevenDay ?? null} thresholds={thresholds} now={now} />
          </>
        ) : rateLimit ? (
          <span className="flex items-center gap-1 text-fg-tertiary">
            <span className="size-2 rounded-full bg-fg-tertiary" />
            여유 있음
          </span>
        ) : (
          <span className="text-fg-tertiary">사용량 —</span>
        )}
        {overage && <span className="text-warning">{overage}</span>}
      </PopoverTrigger>
      <PopoverContent data-component="UsageLimitPopover" aria-label="사용량 상세">
        <p className="font-semibold">사용 한도</p>
        <DetailRow name="5시간" window={info?.fiveHour ?? null} now={now} thresholds={thresholds} />
        <DetailRow name="주간" window={info?.sevenDay ?? null} now={now} thresholds={thresholds} />
        {overage && <p className="text-warning">{overage}</p>}
        <p className="text-caption text-fg-tertiary">
          {rateLimit
            ? `마지막 수신 ${receivedLabel(rateLimit.receivedAt, now)} · 대화를 시작할 때 한 번 받습니다.`
            : "대화를 시작하면 사용량을 받습니다."}
        </p>
        {/* 지금 쓰는 경고 기준과 바꾸는 곳 (목업 11-02 "경고 기준 80% · 95% · 변경…" → 설정 › 사용량) */}
        <p data-component="UsageThresholds" className="flex items-center gap-2 text-caption text-fg-secondary">
          <span className="numeric">
            경고 기준{" "}
            {thresholds
              .toSorted((a, b) => a - b)
              .map((value) => `${value}%`)
              .join(" · ")}
          </span>
          <Button
            size="sm"
            variant="plain"
            onClick={() => {
              setOpen(false);
              openSettings("usage");
            }}
          >
            변경…
          </Button>
        </p>
        {/* 한도의 "얼마나 남았나" 다음 질문 "어디에 썼나" (US-05): 검토 패널의 사용량 탭 */}
        <Button
          size="sm"
          variant="plain"
          className="self-start"
          onClick={() => {
            setOpen(false);
            useUsageTabStore.getState().show();
            layoutApi.getState().dispatch({ type: "fileOpened" });
          }}
        >
          <Icon concept="usage" size={12} />
          사용량 대시보드
        </Button>
      </PopoverContent>
    </Popover>
  );
};
