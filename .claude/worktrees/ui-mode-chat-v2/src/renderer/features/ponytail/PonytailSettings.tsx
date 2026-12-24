import { PONYTAIL_LEVELS } from "#shared/domain/ponytail.mts";
import type { ShortcutId } from "#shared/shortcuts.mts";
import { Badge } from "../../components/ui/Badge.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Segmented } from "../../components/ui/Segmented.tsx";
import { Switch } from "../../components/ui/Switch.tsx";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { usePonytailPrefs } from "../../stores/ponytail-prefs.mts";
import { Icon } from "../../theme/icons.tsx";
import { SettingsGroup, SettingsRow } from "../settings/SettingsParts.tsx";

// 메인 창에서 실행 (터미널·보드는 메인 창 것, 설정 창은 명령만 보냄)
const run = (command: ShortcutId): void => void (hasAdeBridge() && window.ade.invoke("menu.run", { command }));

const SHARED = "Claude Code CLI에도 적용됩니다.";

/**
 * 설정 › Claude Code › ponytail (목업 18-06·07, PT-27): 상태 · 새 대화 기본 레벨 · 작업 띠 · 작업 기록 · 보드 · 켜기/끄기
 */
export const PonytailSettings: React.FC = () => {
  const status = usePonytailPrefs((state) => state.status);
  const ledger = usePonytailPrefs((state) => state.ledger);
  const { set, setDefault, setBandHidden, refresh } = usePonytailPrefs.getState();
  return (
    <SettingsGroup title="ponytail">
      <SettingsRow
        label="상태"
        hint={
          status?.state === "missing"
            ? "Claude가 꼭 필요한 만큼만 코드를 쓰게 하는 Claude Code 플러그인입니다. 메인 창 터미널에서 설치 명령을 실행합니다."
            : status?.state === "disabled"
              ? "Claude Code에서 꺼져 있습니다. 켜면 새 대화부터 적용됩니다."
              : "새 대화마다 자동으로 켜집니다. 대화 중 레벨은 입력창 아래 캡슐에서 바꿉니다."
        }
      >
        <span className="flex items-center gap-2 text-callout">
          {status?.state === "on" ? (
            <>
              <span className="size-2 rounded-full bg-success" />
              켜짐
              {status.version && <Badge>{status.version}</Badge>}
            </>
          ) : status ? (
            <>
              <span className="size-2 rounded-full bg-fg-tertiary" />
              {status.state === "missing" ? "설치되지 않음" : "꺼짐"}
              <Button
                size="sm"
                onClick={() => run(status.state === "missing" ? "ponytail.install" : "ponytail.enable")}
              >
                <Icon concept="terminalCommand" size={12} />
                {status.state === "missing" ? "설치…" : "켜기"}
              </Button>
            </>
          ) : (
            <span className="text-fg-secondary">확인하지 못함</span>
          )}
          <Button size="sm" variant="plain" onClick={() => void refresh()}>
            <Icon concept="restart" size={12} />
            다시 확인
          </Button>
        </span>
      </SettingsRow>
      {status?.state === "on" && (
        <>
          <SettingsRow
            label="새 대화 기본 레벨"
            hint={
              status.envLevel
                ? `셸 환경 변수 PONYTAIL_DEFAULT_MODE=${status.envLevel}이(가) 우선합니다.`
                : `~/.config/ponytail/config.json · ${SHARED}`
            }
          >
            <Segmented
              label="새 대화 기본 레벨"
              value={status.defaultLevel}
              onValueChange={(level) => void setDefault(level)}
              options={PONYTAIL_LEVELS.map((level) => ({
                value: level,
                label: level,
                disabled: status.envLevel !== null,
              }))}
            />
          </SettingsRow>
          {/* ADE는 이 띠 대신 작업 흐름 띠를 보임: 이 스위치는 CLI 밴드만 바꿈 */}
          <SettingsRow label="CLI 작업 띠 보이기" hint="Claude Code 터미널 입력창 위 비용·시간·테스트 한 줄">
            <Switch
              label="CLI 작업 띠 보이기"
              checked={!status.bandHidden}
              onCheckedChange={(shown) => void setBandHidden(!shown)}
            />
          </SettingsRow>
          <SettingsRow
            label="작업 기록 남기기"
            hint="턴마다 ~/.config/ponytail/band/에 작업 행을 씁니다. 이 컴퓨터 밖으로 보내지 않습니다."
            {...(status.ledgerMismatch
              ? { error: "원장 형식이 이 앱이 아는 ponytail 버전과 달라 기록을 멈췄습니다. ADE를 업데이트하세요." }
              : {})}
          >
            <Switch label="작업 기록 남기기" checked={ledger} onCheckedChange={(next) => set({ ledger: next })} />
          </SettingsRow>
          <SettingsRow label="보드" hint="CLI와 ADE 작업을 한 페이지에서 봅니다 (기본 브라우저).">
            <Button size="sm" onClick={() => run("ponytail.board")}>
              보드 열기
            </Button>
          </SettingsRow>
          <SettingsRow
            label="Claude Code에서 끄기"
            hint={`메인 창 터미널에서 claude plugin disable을 실행합니다. ${SHARED}`}
          >
            <Button size="sm" variant="destructivePlain" onClick={() => run("ponytail.disable")}>
              끄기
            </Button>
          </SettingsRow>
        </>
      )}
    </SettingsGroup>
  );
};
