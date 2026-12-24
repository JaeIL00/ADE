import { Segmented } from "../../components/ui/Segmented.tsx";
import { Switch } from "../../components/ui/Switch.tsx";
import { SettingsGroup, SettingsRow } from "./SettingsParts.tsx";
import type { SectionProps } from "./SettingsSections.tsx";

// 대기 시간 선택지 (PRD TS-06 기본 30초): 짧으면 큰 프로젝트에서 헛경보, 길면 늦게 알아챔
const STALE_OPTIONS = [
  { value: "15", label: "15초" },
  { value: "30", label: "30초" },
  { value: "60", label: "60초" },
  { value: "120", label: "2분" },
] as const;
type StaleOption = (typeof STALE_OPTIONS)[number]["value"];

/**
 * 설정 › TypeScript (목업 12-11, TS-05·06): 자동 재시작 · 낡은 진단 감지. 모든 변경은 즉시 저장, 다음 이벤트부터 적용
 * TS 버전·서버 상태·재시작은 프로젝트마다 달라 각 창의 상태 바 TS 항목에서
 */
export const TypeScriptSection: React.FC<SectionProps> = ({ config, update }) => {
  const ts = config.typescript;
  const set = (patch: Partial<typeof ts>): void => void update("typescript", { ...ts, ...patch });
  // 기본 선택지 밖의 값(설정 파일에서 직접 바꿈)도 그대로 보이게
  const staleValue = STALE_OPTIONS.some((option) => option.value === String(ts.staleSeconds))
    ? (String(ts.staleSeconds) as StaleOption)
    : "30";
  return (
    <>
      <SettingsGroup title="자동 재시작">
        <SettingsRow
          label="설정 파일이 바뀌면 TS 서버 다시 시작"
          hint="tsconfig.json·package.json이 바뀌면 1초 뒤 다시 시작합니다. 끄면 상태 바 TS 항목에서 직접 재시작합니다."
        >
          <Switch
            label="자동 재시작"
            checked={ts.autoRestart}
            onCheckedChange={(autoRestart) => set({ autoRestart })}
          />
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup title="낡은 진단 감지">
        <SettingsRow
          label="진단이 오래되었을 수 있으면 알림"
          hint="에디터·문제 패널 위 배너와 상태 바 '오래됨'으로 알리고, 한 번에 재시작할 수 있게 합니다."
        >
          <Switch
            label="낡은 진단 감지"
            checked={ts.staleWarning}
            onCheckedChange={(staleWarning) => set({ staleWarning })}
          />
        </SettingsRow>
        <SettingsRow label="대기 시간" hint="Claude가 파일을 고친 뒤 이 시간 동안 진단이 갱신되지 않으면 알립니다.">
          <Segmented
            size="md"
            label="대기 시간"
            value={staleValue}
            onValueChange={(value) => set({ staleSeconds: Number(value) })}
            options={STALE_OPTIONS.map((option) => ({ ...option, disabled: !ts.staleWarning }))}
          />
        </SettingsRow>
        <SettingsRow label="tsc 결과와 비교" hint="Claude가 돌린 tsc가 에디터보다 오류를 적게 보고하면 알립니다.">
          <Switch
            label="tsc 결과와 비교"
            checked={ts.compareTsc}
            disabled={!ts.staleWarning}
            onCheckedChange={(compareTsc) => set({ compareTsc })}
          />
        </SettingsRow>
      </SettingsGroup>
      <p className="-mt-stack-lg px-inset-card text-caption text-fg-tertiary">
        TS 버전·서버 상태·재시작은 프로젝트마다 다르므로 각 창의 상태 바 TS 항목에서 봅니다.
      </p>
    </>
  );
};
