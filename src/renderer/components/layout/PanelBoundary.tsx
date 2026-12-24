import { Component, type ErrorInfo, useEffect, useState } from "react";
import { reportRendererError } from "../../lib/report-error.mts";
import { Icon } from "../../theme/icons.tsx";
import { Button } from "../ui/Button.tsx";

type PanelBoundaryProps = {
  // 사용자에게 보여 줄 영역 이름 (대화·검토 등)
  readonly area: string;
  readonly children: React.ReactNode;
};

type PanelBoundaryState = { readonly error: Error | null };

// 렌더 중 오류 발생 (식 안에서 throw)
const fail = (message: string): never => {
  throw new Error(message);
};

// E2E 빌드 전용: "ade:crash" 이벤트로 이 영역을 일부러 오류 나게 함 (오류 경계 검증)
const CrashProbe: React.FC<{ readonly area: string }> = ({ area }) => {
  const [crash, setCrash] = useState(false);
  useEffect(() => {
    const onCrash = (event: Event): void => void ((event as CustomEvent<string>).detail === area && setCrash(true));
    window.addEventListener("ade:crash", onCrash);
    return () => window.removeEventListener("ade:crash", onCrash);
  }, [area]);
  return crash ? fail(`E2E 강제 오류: ${area}`) : null;
};

// 오류 화면: 원인 + 다음 행동 (DS 오류 문구 규칙)
const PanelError: React.FC<{ readonly area: string; readonly error: Error; readonly onRetry: () => void }> = ({
  area,
  error,
  onRetry,
}) => (
  <div
    role="alert"
    data-component="PanelError"
    className="flex size-full flex-col items-center justify-center gap-stack-sm p-inset-panel text-center"
  >
    {/* 영역을 그리지 못함 = 진행 불가 (DS 9.4 "오류·차단") */}
    <Icon concept="blocked" size={20} className="text-danger" />
    <p className="text-body text-fg">{area} 영역을 표시하지 못했습니다.</p>
    <p className="line-clamp-3 max-w-full font-mono text-caption break-all text-fg-secondary">{error.message}</p>
    <p className="text-caption text-fg-secondary">
      다시 시도해도 반복되면 도움말 &gt; 로그 폴더 열기에서 원인을 확인하세요.
    </p>
    <Button size="sm" onClick={onRetry}>
      <Icon concept="restart" size={12} />
      다시 시도
    </Button>
  </div>
);

/**
 * 영역별 오류 경계: 한 패널이 렌더 중 오류를 내도 앱 전체가 흰 화면이 되지 않게
 * React 오류 경계는 클래스로만 만들 수 있어 화살표 함수 규칙의 예외 (상태·렌더는 함수 컴포넌트에 위임)
 */
export class PanelBoundary extends Component<PanelBoundaryProps, PanelBoundaryState> {
  override state: PanelBoundaryState = { error: null };

  static getDerivedStateFromError = (error: Error): PanelBoundaryState => ({ error });

  // 컴포넌트 경로를 스택에 붙여 기록 (원래 오류 객체는 그대로)
  override componentDidCatch = (error: Error, info: ErrorInfo): void =>
    reportRendererError(
      `ErrorBoundary:${this.props.area}`,
      Object.assign(new Error(error.message), { stack: `${error.stack ?? ""}\n${info.componentStack ?? ""}` }),
    );

  private readonly retry = (): void => this.setState({ error: null });

  override render = (): React.ReactNode =>
    this.state.error ? (
      <PanelError area={this.props.area} error={this.state.error} onRetry={this.retry} />
    ) : (
      <>
        {this.props.children}
        {import.meta.env.MODE === "e2e" && <CrashProbe area={this.props.area} />}
      </>
    );
}
