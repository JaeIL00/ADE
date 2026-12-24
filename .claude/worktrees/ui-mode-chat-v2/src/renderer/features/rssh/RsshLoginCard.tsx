import { useState } from "react";
import { Badge } from "../../components/ui/Badge.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Field, Input } from "../../components/ui/Field.tsx";
import { Spinner } from "../../components/ui/Spinner.tsx";
import { useRsshTarget } from "../../stores/rssh-target.mts";
import { useChatScope } from "../../stores/scope.mts";
import { Icon } from "../../theme/icons.tsx";
import { linkRssh } from "./rssh-link.mts";

/**
 * 리버스 SSH 대화의 로그인 카드 (목업 19): 입력창 위, 대화 흐름 안에서 비밀번호를 받음
 * 비밀번호는 ssh 연결에만 쓰고 Claude·대화 기록·입력창에는 넣지 않음. 연결되면 들고 있던 메시지가 보내짐
 */
export const RsshLoginCard: React.FC = () => {
  const api = useRsshTarget.useApi();
  const chatId = useChatScope().id;
  const host = useRsshTarget((state) => state.host);
  const link = useRsshTarget((state) => state.link);
  const error = useRsshTarget((state) => state.error);
  const pending = useRsshTarget((state) => state.pending?.text ?? null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = (event: React.FormEvent): void => {
    event.preventDefault();
    setBusy(true);
    void (host ? linkRssh(api, host, chatId, password) : Promise.resolve(false)).then(() => {
      setBusy(false);
      setPassword("");
    });
  };
  // 비밀번호로 해결되지 않는 실패 (기기 오프라인·시간 초과): 원인과 다시 시도만
  const retry = (): void => {
    setBusy(true);
    void (host ? linkRssh(api, host, chatId) : Promise.resolve(false)).then(() => setBusy(false));
  };
  return host && link === "error" ? (
    <div
      data-component="RsshLinkError"
      role="alert"
      className="mx-inset-panel mb-stack-sm flex flex-col gap-stack-sm rounded-lg border border-separator-strong bg-surface-raised p-inset-card elevation-sm"
    >
      <p className="flex items-center gap-3 text-callout font-semibold">
        <Icon concept="blocked" size={12} className="text-danger" />
        {host.alias}에 연결하지 못했습니다
      </p>
      {error && <p className="text-caption wrap-anywhere text-fg-secondary">{error}</p>}
      {pending && <p className="truncate text-caption text-fg-secondary">연결되면 보냅니다: {pending}</p>}
      <div>
        <Button size="sm" variant="secondary" loading={busy} onClick={retry}>
          다시 시도
        </Button>
      </div>
    </div>
  ) : host && link === "login" ? (
    <form
      data-component="RsshLoginCard"
      onSubmit={submit}
      className="mx-inset-panel mb-stack-sm flex flex-col gap-stack-sm rounded-lg border border-separator-strong bg-surface-raised p-inset-card elevation-sm"
    >
      <p className="flex items-center gap-3 text-callout font-semibold">
        <Icon concept="rssh" size={12} className="text-accent" />
        {host.alias}에 로그인해야 명령을 보낼 수 있습니다
      </p>
      {pending && <p className="truncate text-caption text-fg-secondary">로그인하면 보냅니다: {pending}</p>}
      <div className="flex items-end gap-4">
        <Field
          label={`${host.user ? `${host.user}@` : ""}${host.alias} 비밀번호`}
          className="min-w-0 flex-1"
          {...(error ? { error } : {})}
        >
          <Input
            type="password"
            autoFocus
            autoComplete="off"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </Field>
        <Button variant="primary" type="submit" loading={busy} disabled={password === ""}>
          연결
        </Button>
      </div>
      <p className="text-caption text-fg-tertiary">
        비밀번호는 서버 연결에만 쓰고 Claude와 대화 기록에는 남기지 않습니다. 연결은 쓰지 않으면 30분 뒤 닫힙니다.
      </p>
    </form>
  ) : null;
};

const BADGE = {
  checking: { tone: "neutral", label: "확인 중" },
  connected: { tone: "success", label: "연결됨" },
  login: { tone: "warning", label: "로그인 필요" },
  error: { tone: "danger", label: "연결 안 됨" },
} as const;

/**
 * 대화 머리의 대상 서버 표시: 확인 중 · 연결됨 · 로그인 필요 · 연결 안 됨
 */
export const RsshChatBadge: React.FC = () => {
  const host = useRsshTarget((state) => state.host);
  const link = useRsshTarget((state) => state.link);
  return host ? (
    <Badge tone={BADGE[link].tone}>
      {link === "checking" ? <Spinner /> : <Icon concept="rssh" size={12} />}
      {host.alias} {BADGE[link].label}
    </Badge>
  ) : null;
};
