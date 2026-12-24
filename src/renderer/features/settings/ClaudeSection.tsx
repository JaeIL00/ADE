import { useEffect, useState } from "react";
import { type CliInfo, MIN_CLI_VERSION } from "#shared/domain/cli.mts";
import { CliSearchedList } from "../start/CliSearched.tsx";
import { Badge } from "../../components/ui/Badge.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { Icon } from "../../theme/icons.tsx";
import { modelDisplayName } from "#shared/domain/models.mts";
import { Switch } from "../../components/ui/Switch.tsx";
import { SettingsGroup, SettingsRow } from "./SettingsParts.tsx";
import type { SectionProps } from "./SettingsSections.tsx";
import { toggleHiddenModel, updateResultText } from "./settings-model.mts";
import { LoadingText } from "../../components/ui/Spinner.tsx";
import { PonytailSettings } from "../ponytail/PonytailSettings.tsx";

// 찾지 못함 (목업 12-03): 원인 + 다음 행동, 그리고 어디를 봤는지 (직접 지정할 때 같은 곳을 다시 고르지 않게)
const NotFoundHint: React.FC<{ readonly searched: readonly string[] }> = ({ searched }) => (
  <span className="flex flex-col gap-1">
    <span>claude를 찾지 못했습니다. 터미널에서 Claude Code를 설치하거나 [변경…]으로 위치를 지정하세요.</span>
    <CliSearchedList searched={searched} />
  </span>
);

// Claude Code: 실행 파일·버전 (ST-01), 모델 메뉴에 보일 모델, 계정 (ST-02)
export const ClaudeSection: React.FC<SectionProps> = ({ config, update: save }) => {
  const hidden = config.hiddenModels;
  const shownCount = config.knownModels.filter((option) => !hidden.includes(option.value)).length;
  const [info, setInfo] = useState<CliInfo | null>(null);
  const [checking, setChecking] = useState(true);
  // 이 화면을 열 때, 그리고 "다시 확인"을 누를 때마다 조회
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const active = { value: true };
    hasAdeBridge() &&
      void window.ade.invoke("cli.info", {}).then((result) => {
        active.value && result.ok && setInfo(result.value);
        active.value && setChecking(false);
      });
    return () => {
      active.value = false;
    };
  }, [version]);
  const check = (): void => {
    setChecking(true);
    setVersion((current) => current + 1);
  };
  // 로그인 안 됨이면 이 창으로 돌아올 때 저절로 다시 확인 (터미널에서 로그인하고 온 사람이 [다시 확인]을 찾지 않게, 목업 12-03b)
  const loggedOut = info?.loggedIn === false;
  useEffect(() => {
    const recheck = (): void => setVersion((current) => current + 1);
    loggedOut && window.addEventListener("focus", recheck);
    return () => window.removeEventListener("focus", recheck);
  }, [loggedOut]);
  const [error, setError] = useState<string | undefined>(undefined);
  // 직접 지정 (ST-01): 파일 선택 → --version 검증 → 저장
  const choose = async (): Promise<void> => {
    const result = await window.ade.invoke("cli.choose", {});
    setError(result.ok ? undefined : result.error.message);
    result.ok && result.value && setInfo(result.value);
  };
  // claude update (새 모델을 앱 재빌드 없이): 결과 문구 또는 원인 + 다음 행동
  const [update, setUpdate] = useState<{ readonly running: boolean; readonly text?: string; readonly error?: string }>({
    running: false,
  });
  const runUpdate = async (): Promise<void> => {
    setUpdate({ running: true });
    const result = await window.ade.invoke("cli.update", {});
    result.ok && setInfo(result.value.info);
    setUpdate(
      result.ok
        ? { running: false, text: updateResultText(result.value) }
        : { running: false, error: result.error.message },
    );
  };
  const resetToAuto = async (): Promise<void> => {
    await window.ade.invoke("settings.update", { patch: { cli: { path: null } } });
    setError(undefined);
    check();
  };

  return (
    <>
      <SettingsGroup title="실행 파일">
        <SettingsRow
          label="claude 실행 파일"
          hint={
            info?.path ? (
              <span className="font-mono">{info.path}</span>
            ) : info ? (
              <NotFoundHint searched={info.searched ?? []} />
            ) : (
              <LoadingText>확인 중…</LoadingText>
            )
          }
          error={error}
        >
          {info?.path && info.source === "auto" && (
            <Badge tone="success">
              <Icon concept="resultSuccess" size={12} />
              자동 탐지됨
            </Badge>
          )}
          {info?.source === "manual" && (
            <Button size="sm" variant="plain" onClick={() => void resetToAuto()}>
              자동 탐지로 되돌리기
            </Button>
          )}
          <Button size="sm" onClick={() => void choose()}>
            변경…
          </Button>
        </SettingsRow>
        <SettingsRow
          label="버전"
          hint={update.text ?? `지원 버전: ${MIN_CLI_VERSION} 이상. 새 모델이 보이지 않으면 업데이트하세요.`}
          error={update.error}
        >
          <span className="font-mono text-callout numeric">{info?.version ?? "—"}</span>
          {info?.version && (
            <Badge tone={info.compatible ? "success" : "warning"}>{info.compatible ? "호환" : "업데이트 필요"}</Badge>
          )}
          {info?.path && (
            <Button size="sm" loading={update.running} disabled={update.running} onClick={() => void runUpdate()}>
              업데이트
            </Button>
          )}
        </SettingsRow>
      </SettingsGroup>
      {/* 스위치의 뜻을 제목으로 (끄면 대화의 모델 메뉴에서 빠짐) */}
      <SettingsGroup title="모델 메뉴에 표시">
        {config.knownModels.length === 0 && (
          <SettingsRow
            label="받은 모델 목록이 없습니다"
            hint="프로젝트를 열면 계정이 지원하는 모델을 받아 여기에 보여줍니다."
          >
            {null}
          </SettingsRow>
        )}
        {config.knownModels.map((option) => {
          const shown = !hidden.includes(option.value);
          const name = option.context1m ? `${modelDisplayName(option)} · 1M` : modelDisplayName(option);
          return (
            <SettingsRow
              key={option.value}
              label={name}
              hint={
                // 마지막 하나는 끌 수 없음 (빈 메뉴 방지)
                shown && shownCount === 1
                  ? "모델 메뉴에 하나는 남아야 합니다. 다른 모델을 켠 뒤 끄세요."
                  : option.description || option.value
              }
            >
              <Switch
                label={`${name} 표시`}
                checked={shown}
                disabled={shown && shownCount === 1}
                onCheckedChange={(next) =>
                  void save("hiddenModels", toggleHiddenModel(config.knownModels, hidden, option.value, next))
                }
              />
            </SettingsRow>
          );
        })}
      </SettingsGroup>
      <SettingsGroup title="계정">
        <SettingsRow
          label="로그인 상태"
          hint={
            loggedOut
              ? "로그인해야 대화할 수 있습니다. 메인 창 터미널에 claude를 입력해 둡니다 — ⏎로 실행하세요."
              : "앱은 인증 정보를 다루지 않습니다. 로그인과 로그아웃은 터미널의 claude에서 합니다."
          }
        >
          <span className="flex items-center gap-2 text-callout">
            {info?.loggedIn === true ? (
              <>
                <span className="size-2 rounded-full bg-success" />
                로그인됨
                {info.subscriptionType && <Badge>{info.subscriptionType}</Badge>}
              </>
            ) : info?.loggedIn === false ? (
              <>
                <span className="size-2 rounded-full bg-danger" />
                로그인 안 됨
                {/* 막다른 상태가 아니게 다음 행동을 그 자리에 (앱은 토큰을 다루지 않으므로 로그인은 터미널의 claude가) */}
                {hasAdeBridge() && (
                  <Button
                    size="sm"
                    onClick={() => void window.ade.invoke("menu.run", { command: "claude.loginTerminal" })}
                  >
                    <Icon concept="terminalCommand" size={12} />
                    터미널에서 로그인
                  </Button>
                )}
              </>
            ) : (
              <span className="text-fg-secondary">확인하지 못함</span>
            )}
          </span>
        </SettingsRow>
        {/* 제목이 버튼과 같은 말이면 무엇을 확인하는지 알 수 없음: 대상과 쓰는 때를 밝힘 */}
        <SettingsRow label="실행 파일·버전·로그인 상태" hint="터미널에서 설치·업데이트·로그인한 뒤 누르세요.">
          <Button size="sm" loading={checking} onClick={check}>
            <Icon concept="restart" size={12} />
            다시 확인
          </Button>
        </SettingsRow>
      </SettingsGroup>
      <PonytailSettings />
    </>
  );
};
