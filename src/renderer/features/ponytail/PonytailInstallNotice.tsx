import { Button } from "../../components/ui/Button.tsx";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { usePonytailPrefs } from "../../stores/ponytail-prefs.mts";
import { Icon } from "../../theme/icons.tsx";

/**
 * ponytail 미설치 안내 (목업 18-08, PT-03): 입력창 위 한 번 — [설치]는 메인 창 터미널에서 claude plugin 명령
 * 꺼짐(일부러 끈 것)에는 띄우지 않음. 설치 뒤에는 창을 다시 활성화하거나 설정의 [다시 확인]으로 상태를 읽음
 */
export const PonytailInstallNotice: React.FC = () => {
  const missing = usePonytailPrefs((state) => state.status?.state === "missing");
  const dismissed = usePonytailPrefs((state) => state.hintDismissed);
  const { set } = usePonytailPrefs.getState();
  return missing && !dismissed ? (
    <div
      data-component="PonytailInstallNotice"
      role="status"
      className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-surface-sunken px-inset-card py-2 text-callout text-fg"
    >
      <Icon concept="ponytail" size={12} className="shrink-0 text-accent" />
      <span className="min-w-0 flex-1">
        <span className="font-semibold">ponytail 설치</span> · Claude가 꼭 필요한 만큼만 코드를 쓰게 하는 Claude Code
        플러그인입니다. 터미널에서 설치 명령을 실행합니다.
      </span>
      <Button
        size="sm"
        onClick={() => hasAdeBridge() && void window.ade.invoke("menu.run", { command: "ponytail.install" })}
      >
        <Icon concept="terminalCommand" size={12} />
        설치
      </Button>
      <Button variant="plain" size="sm" onClick={() => set({ hintDismissed: true })}>
        다시 보지 않기
      </Button>
    </div>
  ) : null;
};
