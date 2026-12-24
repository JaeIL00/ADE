import { Button } from "../../components/ui/Button.tsx";
import { Icon } from "../../theme/icons.tsx";

type UnknownHostPromptProps = {
  readonly hostname: string;
  readonly onRegister: () => void;
  readonly onIgnore: () => void;
};

/**
 * 모르는 호스트 질문 (목업 16-10): 추측하지 않고 한 번 묻기 — Gitea로 등록하면 PR 영역이 살아나고, 무시하면 이 호스트는 묻지 않음
 * 네트워크로 자동 판별하지 않음 (사용자 확인만)
 */
export const UnknownHostPrompt: React.FC<UnknownHostPromptProps> = ({ hostname, onRegister, onIgnore }) => (
  <section
    data-component="UnknownHostPrompt"
    aria-label="PR 호스트"
    className="mx-inset-panel mb-stack-sm flex flex-col gap-stack-xs rounded-lg bg-info-subtle p-inset-card text-callout text-fg"
  >
    <p className="flex items-start gap-2">
      <Icon concept="pullRequest" size={12} className="mt-1 shrink-0 text-info" />
      {/* 호스트 이름 뒤 조사는 이름마다 달라 "이 원격"에 붙임 */}
      <span className="min-w-0">
        이 원격(<span className="font-mono break-all">{hostname}</span>)을 Gitea로 등록할까요?
        <span className="block text-caption text-fg-secondary">
          등록하면 이 원격에서 PR을 만들고 상태를 볼 수 있습니다.
        </span>
      </span>
    </p>
    <div className="flex gap-stack-sm pl-6">
      <Button size="sm" variant="secondary" onClick={onRegister}>
        Gitea로 등록
      </Button>
      <Button size="sm" variant="plain" onClick={onIgnore}>
        무시
      </Button>
    </div>
  </section>
);
