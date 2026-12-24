import { openSettings } from "../settings/open-settings.mts";
import { useCallback, useEffect, useState } from "react";
import { EmptyState } from "../../components/ui/EmptyState.tsx";
import type { CliInfo } from "#shared/domain/cli.mts";
import { Button } from "../../components/ui/Button.tsx";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { Icon } from "../../theme/icons.tsx";
import {
  PREFLIGHT_COMMAND,
  PREFLIGHT_COPY,
  type PreflightState,
  preflightState,
  shouldRecheckOnFocus,
} from "./preflight-model.mts";
import { CliSearchedList } from "./CliSearched.tsx";
import { Spinner } from "../../components/ui/Spinner.tsx";

// claude 실행 파일·버전·로그인 확인 (열 때 한 번 + 다시 확인)
export const usePreflight = () => {
  const [info, setInfo] = useState<CliInfo | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const active = { value: true };
    hasAdeBridge() &&
      void window.ade.invoke("cli.info", {}).then((result) => {
        active.value && result.ok && setInfo(result.value);
      });
    return () => {
      active.value = false;
    };
  }, [version]);
  const recheck = useCallback(() => {
    setInfo(null);
    setVersion((current) => current + 1);
  }, []);
  // 터미널에서 설치·로그인하고 돌아오면 다시 확인 (목업 01-05·06): 결과가 올 때까지 지금 화면을 그대로 둠(깜빡임 없이)
  const failing = shouldRecheckOnFocus(hasAdeBridge() ? preflightState(info) : "ok");
  useEffect(() => {
    const onFocus = (): void => setVersion((current) => current + 1);
    failing && window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [failing]);
  // 미리보기(브리지 없음)에서는 막지 않음
  return { state: hasAdeBridge() ? preflightState(info) : ("ok" as PreflightState), info, recheck };
};

/**
 * 사전 점검 화면 (M2-13, 목업 PreflightCliMissing·PreflightLogin): 원인 + 터미널에서 할 일 + 다시 확인
 */
export const PreflightNotice: React.FC<{
  readonly state: Exclude<PreflightState, "ok">;
  readonly onRecheck: () => void;
  // 앱 안 터미널을 열고 명령을 입력해 둠 (다른 앱으로 가지 않고 그 자리에서)
  readonly onOpenTerminal?: (command: string | null) => void;
  // 찾지 못했을 때 확인한 곳 (목업 01-05)
  readonly searched?: readonly string[];
}> = ({ state, onRecheck, onOpenTerminal, searched = [] }) => {
  // 업데이트 필요: 설정 › Claude Code와 같은 앱 안 업데이트(claude update)를 한 번에, 끝나면 다시 확인
  const [updating, setUpdating] = useState<{ readonly running: boolean; readonly error?: string }>({ running: false });
  const update = async (): Promise<void> => {
    setUpdating({ running: true });
    const result = hasAdeBridge() ? await window.ade.invoke("cli.update", {}) : null;
    setUpdating(result && !result.ok ? { running: false, error: result.error.message } : { running: false });
    result?.ok && onRecheck();
  };
  return state === "checking" ? (
    <div className="flex flex-1 items-center justify-center gap-2 text-callout text-fg-secondary">
      <Spinner />
      Claude Code 확인 중…
    </div>
  ) : (
    <EmptyState
      component={state === "loggedOut" ? "PreflightLogin" : "PreflightCliMissing"}
      icon={state === "loggedOut" ? "approvalNeeded" : "terminalCommand"}
      tone="warning"
      title={PREFLIGHT_COPY[state].title}
      description={PREFLIGHT_COPY[state].body}
      actions={
        <>
          {state === "incompatible" && (
            <Button variant="primary" loading={updating.running} onClick={() => void update()}>
              업데이트
            </Button>
          )}
          {onOpenTerminal && (
            <Button
              variant={state === "incompatible" ? "secondary" : "primary"}
              onClick={() => onOpenTerminal(PREFLIGHT_COMMAND[state])}
              title={
                PREFLIGHT_COMMAND[state]
                  ? `아래 터미널에 ${PREFLIGHT_COMMAND[state]}를 입력해 둡니다. ⏎로 실행하세요.`
                  : "아래 터미널을 엽니다"
              }
            >
              <Icon concept="terminalCommand" size={12} />
              터미널 열기
            </Button>
          )}
          <Button onClick={onRecheck}>
            <Icon concept="restart" size={12} />
            다시 확인
          </Button>
          {/* 다른 곳에 설치했으면 설정 › Claude Code의 실행 파일 지정으로 바로 (목업 01-05 "경로 직접 지정…") — Primary · Secondary 뒤 가장 가벼운 동작 */}
          {state === "missing" && (
            <Button variant="plain" onClick={() => openSettings("claude")}>
              경로 직접 지정…
            </Button>
          )}
        </>
      }
    >
      {state === "missing" && (
        <CliSearchedList searched={searched} className="items-center text-caption text-fg-secondary" />
      )}
      {updating.error && (
        <p role="alert" className="max-w-(--empty-text-max) text-callout text-danger">
          {updating.error}
        </p>
      )}
    </EmptyState>
  );
};
