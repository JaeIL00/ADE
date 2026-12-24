import type { PreviewTarget } from "#shared/domain/preview.mts";
import { Badge } from "../../components/ui/Badge.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "../../components/ui/Menu.tsx";
import { Select } from "../../components/ui/Select.tsx";
import { LoadingText } from "../../components/ui/Spinner.tsx";
import { Tooltip } from "../../components/ui/Tooltip.tsx";
import { cn } from "../../lib/cn.mts";
import { Icon } from "../../theme/icons.tsx";
import { previewTargetOfUrl } from "./preview-model.mts";

// Electron 대상 머리 (설계 UI-MODE-ELECTRON 4.1)
export type AppHead = {
  readonly title: string;
  readonly url: string;
  // `1920×1080 · 62%` (첫 화면 전 null)
  readonly size: string | null;
  readonly keysToApp: boolean;
  // 끊겨서 다시 붙는 중 (5초까지는 칩 옆 표시만, 설계 4.3)
  readonly reconnecting: boolean;
};

// 지금 Electron 앱의 창 (page)
export type AppWindow = { readonly id: string; readonly title: string };

type PreviewHeaderProps = {
  readonly target: PreviewTarget | null;
  readonly candidates: readonly PreviewTarget[];
  // webview가 지금 보여 주는 주소 (외부 로그인 페이지면 그 호스트를 보임)
  readonly currentUrl: string | null;
  // dom-ready 전에는 webview 탐색 API를 부를 수 없음
  readonly ready: boolean;
  // Electron 대상일 때만
  readonly app: AppHead | null;
  // 대상 목록에 보일 Electron 창 제목 (포트별)
  readonly appTitles: Readonly<Record<number, string>>;
  // 지금 Electron 대상의 창들: 여럿이면 대상 목록에 창마다 (설계 6장)
  readonly appWindows: readonly AppWindow[];
  readonly pickMode: boolean;
  // 마지막으로 고른 대상에 소스 위치가 있었는지 (false일 때만 연결 안내, 설계 5.3)
  readonly sourceLinked: boolean | null;
  readonly addressRef: React.RefObject<HTMLInputElement | null>;
  readonly onBack: () => void;
  readonly onForward: () => void;
  readonly onReload: () => void;
  readonly onNavigate: (target: PreviewTarget) => void;
  // 주소 칸 Enter (포트·주소·경로 해석은 PreviewPane)
  readonly onAddress: (text: string) => void;
  readonly onPick: () => void;
  readonly onRequestSourceLink: () => void;
  readonly onMaximize: () => void;
  readonly onClearData: () => void;
  readonly onDisconnect: () => void;
};

// 루프백이 아닌 http(s) 주소의 호스트
const externalHostOf = (url: string | null): string | null =>
  url && URL.canParse(url) && previewTargetOfUrl(url) === null ? new URL(url).host : null;

// 앱 page 주소의 경로 (해시 라우터면 #/... 포함)
const pathOf = (url: string): string => {
  const parsed = URL.canParse(url) ? new URL(url) : null;
  return parsed ? `${parsed.pathname}${parsed.search}${parsed.hash}` : "";
};

const keyOf = (target: PreviewTarget): string => `${target.kind}:${target.port}`;

type TargetItem = { readonly value: string; readonly label: string; readonly target: PreviewTarget };

/**
 * 프리뷰 머리 (설계 3.2, Electron 4.1): ◀ ▶ ⟳ · 대상 선택 + 경로 · (키 입력 표시·크기) · 선택 · ⤢ · ⋯
 */
export const PreviewHeader: React.FC<PreviewHeaderProps> = ({
  target,
  candidates,
  currentUrl,
  ready,
  app,
  appTitles,
  appWindows,
  pickMode,
  sourceLinked,
  addressRef,
  onBack,
  onForward,
  onReload,
  onNavigate,
  onAddress,
  onPick,
  onRequestSourceLink,
  onMaximize,
  onClearData,
  onDisconnect,
}) => {
  const external = externalHostOf(currentUrl);
  const web = target?.kind === "web" ? target : null;
  // 대상 목록: 감지된 웹 포트 + Electron 앱 (직접 넣은 대상도)
  const targets =
    target && !candidates.some((candidate) => keyOf(candidate) === keyOf(target))
      ? [...candidates, target]
      : candidates;
  const labelOf = (candidate: PreviewTarget): string =>
    candidate.kind === "web"
      ? `localhost:${candidate.port}`
      : ((app && target?.kind === "electron" && target.port === candidate.port ? app.title : null) ??
        appTitles[candidate.port] ??
        `Electron · 포트 ${candidate.port}`);
  // 지금 앱의 창이 여럿이면 창마다 한 줄 (고르면 그 page로 붙음)
  const windowed = target?.kind === "electron" && appWindows.length > 1 ? target : null;
  const items = targets.flatMap((candidate): readonly TargetItem[] =>
    windowed && candidate.kind === "electron" && candidate.port === windowed.port
      ? appWindows.map((page) => ({
          value: `${keyOf(candidate)}:${page.id}`,
          label: page.title || labelOf(candidate),
          target: { ...candidate, pageId: page.id },
        }))
      : [
          {
            value: keyOf(candidate),
            label: labelOf(candidate),
            target: candidate.kind === "web" ? { ...candidate, path: "/" } : { ...candidate, pageId: null },
          },
        ],
  );
  // pageId가 없으면 main이 첫 창에 붙음
  const value = target
    ? windowed
      ? `${keyOf(windowed)}:${appWindows.find((page) => page.id === windowed.pageId)?.id ?? appWindows[0]?.id}`
      : keyOf(target)
    : "";
  return (
    <header
      data-component="PreviewHeader"
      className="flex h-bar-md shrink-0 items-center gap-1 border-b border-separator px-inset-panel"
    >
      <IconButton icon="historyBack" label="뒤로" onClick={onBack} disabled={!ready} />
      <IconButton icon="historyForward" label="앞으로" onClick={onForward} disabled={!ready} />
      <IconButton icon="restart" label="새로고침" onClick={onReload} disabled={!ready} />
      {external ? (
        <span className="flex min-w-0 flex-1 items-center gap-2 px-2 text-callout text-fg-secondary">
          <span className="truncate">{external}</span>
          <Badge tone="warning">외부</Badge>
        </span>
      ) : (
        <span className="flex min-w-0 flex-1 items-center gap-1">
          {target && (
            <Select
              label="프리뷰 대상"
              value={value}
              icon={target.kind === "electron" ? "electronApp" : undefined}
              options={items.map(({ value: key, label }) => ({ value: key, label }))}
              onValueChange={(key) => {
                const next = items.find((item) => item.value === key);
                next && onNavigate(next.target);
              }}
            />
          )}
          {app?.reconnecting && (
            <LoadingText className="shrink-0 px-1 text-caption whitespace-nowrap text-fg-tertiary">
              다시 연결 중…
            </LoadingText>
          )}
          <input
            ref={addressRef}
            // 대상이 바뀌면 입력칸을 새 경로로 (Electron은 page 주소)
            key={web ? `${web.port}${web.path}` : app ? app.url : ""}
            defaultValue={web?.path ?? (app ? pathOf(app.url) : "")}
            aria-label="프리뷰 주소"
            placeholder={target ? "/경로" : "localhost:5173"}
            spellCheck={false}
            onKeyDown={(event) => {
              event.key === "Enter" && !event.nativeEvent.isComposing && onAddress(event.currentTarget.value);
            }}
            className={cn(
              "h-control-sm min-w-0 flex-1 rounded-md border border-separator-strong bg-surface px-2 text-callout text-fg",
              "focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent",
            )}
          />
        </span>
      )}
      {app && (
        <span className="flex shrink-0 items-center gap-2 px-1 text-caption whitespace-nowrap text-fg-tertiary">
          <span>{app.keysToApp ? "키 입력 → 앱" : "클릭해 앱 조작"}</span>
          {app.size && <span>{app.size}</span>}
        </span>
      )}
      {sourceLinked === false && (
        <>
          <Tooltip label="고른 요소의 파일·줄 위치를 몰라요. dev 전용 플러그인을 넣으면 요청에 소스 위치가 함께 갑니다.">
            {/* 키보드로도 안내를 볼 수 있게 포커스 가능 */}
            <span
              tabIndex={0}
              className="flex shrink-0 items-center gap-1 px-1 text-caption whitespace-nowrap text-fg-tertiary"
            >
              소스 위치 연결 안 됨
              <Icon concept="info" size={12} />
            </span>
          </Tooltip>
          <Button variant="plain" size="sm" className="shrink-0" onClick={onRequestSourceLink}>
            Claude에게 연결 요청
          </Button>
        </>
      )}
      <IconButton icon="pick" label="선택" shortcut="preview.pick" pressed={pickMode} onClick={onPick} />
      <IconButton icon="panelMaximize" label="사이드 패널 접기" onClick={onMaximize} />
      <Menu>
        <Tooltip label="더보기">
          <MenuTrigger
            aria-label="더보기"
            className="hit-area relative flex size-control-sm shrink-0 items-center justify-center rounded-md text-fg-secondary hover:bg-hover hover:text-fg"
          >
            <Icon concept="more" size={16} />
          </MenuTrigger>
        </Tooltip>
        <MenuContent align="end">
          {/* Electron 앱 저장 공간은 앱 것이라 지우지 않음 (설계 4.1) */}
          {target?.kind === "electron" ? (
            <MenuItem onClick={onDisconnect}>연결 끊기</MenuItem>
          ) : (
            <MenuItem onClick={onClearData}>프리뷰 로그인 정보 지우기</MenuItem>
          )}
        </MenuContent>
      </Menu>
    </header>
  );
};
