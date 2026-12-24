import { useState } from "react";
import { lighterModelOf, modelDisplayName } from "#shared/domain/models.mts";
import { DEFAULT_THRESHOLDS, resetLabel, switchSuggestionPercent } from "#shared/domain/usage.mts";
import { Button } from "../../components/ui/Button.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { useNow } from "../../lib/use-now.mts";
import { useChatStore } from "../../stores/chat.mts";
import { useChatConfigStore } from "../../stores/chat-config.mts";
import { Icon } from "../../theme/icons.tsx";
import { useTurnActions } from "../chat/turn-actions.mts";

// 전환할 effort (PRD 시나리오 C "sonnet · medium")
const SWITCH_EFFORT = "medium";

/**
 * 모델 전환 제안 (목업 11-06): 5시간 사용률이 위험 기준을 넘으면 입력창 위 한 줄 — 한 번에 Sonnet · medium으로
 * 응답 중에는 넣지 않음(레이아웃 흔들림), 무시하면 이번 사용량 창이 끝날 때까지 숨김, 전환하면 "바꿨습니다" 한 줄로 접힘
 */
export const ModelSwitchNotice: React.FC = () => {
  const actions = useTurnActions();
  const now = useNow(60_000);
  const info = useChatStore((state) => state.rateLimit?.info ?? null);
  const running = useChatStore((state) => state.running);
  const model = useChatConfigStore((state) => state.settings.model);
  const models = useChatConfigStore((state) => state.models);
  const percent = switchSuggestionPercent(info, actions?.usageThresholds ?? DEFAULT_THRESHOLDS);
  const target = lighterModelOf(models, model);
  const resetsAt = info?.fiveHour?.resetsAt ?? null;
  // 무시한 사용량 창 (초기화 시각으로 구분: 다음 창에서 다시 넘으면 다시 권함)
  const [ignoredWindow, setIgnoredWindow] = useState<number | null | undefined>(undefined);
  const [switchedTo, setSwitchedTo] = useState<string | null>(null);
  const reset = resetLabel(resetsAt, now);
  // 설정에서 끄면 권하지 않음 (목업 12-06 "위험 기준에서 모델 전환 제안")
  const enabled = actions?.usageSuggestSwitch !== false;
  const suggest =
    enabled && percent !== null && target !== null && !running && ignoredWindow !== resetsAt && actions?.changeConfig;
  const switchModel = (): void => {
    target && actions?.changeConfig?.({ model: target.value, effort: SWITCH_EFFORT });
    // 모델 이름 뒤 조사를 피해 쉼표로 ("Sonnet 4.6로" 같은 오류)
    target && setSwitchedTo(`모델을 ${modelDisplayName(target)}, effort를 ${SWITCH_EFFORT}으로 바꿨습니다`);
  };
  return switchedTo ? (
    <div
      data-component="ModelSwitchNotice"
      data-state="switched"
      role="status"
      className="flex items-center gap-2 rounded-lg bg-surface-sunken px-inset-card py-2 text-callout text-fg-secondary"
    >
      {/* 바꾼 결과 알림 = circle-check (DS 9.3 성공 결과) */}
      <Icon concept="resultSuccess" size={12} className="shrink-0 text-success" />
      {/* 적용 시점은 말하지 않음: 모델·effort는 다음 메시지, thinking은 다음 대화부터라 설정 바 안내가 맡음 */}
      <span className="min-w-0 flex-1">{switchedTo}</span>
      <IconButton icon="close" label="전환 안내 닫기" onClick={() => setSwitchedTo(null)} />
    </div>
  ) : suggest ? (
    <div
      data-component="ModelSwitchNotice"
      data-state="suggest"
      role="status"
      className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-danger-subtle px-inset-card py-2 text-callout text-fg"
    >
      <Icon concept="warning" size={12} className="shrink-0 text-danger" />
      {/* 버튼은 문장 바로 뒤, Primary는 쓰지 않음 (화면의 Primary는 전송 하나) */}
      <span className="min-w-0">
        5시간 한도의 <span className="font-semibold numeric">{percent}%</span>를 사용했습니다
        {reset ? ` · ${reset}에 초기화` : ""} · {target ? modelDisplayName(target) : ""} · {SWITCH_EFFORT}으로 바꾸면
        한도 소모를 줄일 수 있습니다
      </span>
      <Button size="sm" onClick={switchModel}>
        {/* 모델 이름 뒤 조사는 이름마다 달라 "medium으로"에 붙임 */}
        {target ? modelDisplayName(target) : ""} · {SWITCH_EFFORT}으로 전환
      </Button>
      <Button variant="plain" size="sm" onClick={() => setIgnoredWindow(resetsAt)}>
        무시
      </Button>
    </div>
  ) : null;
};
