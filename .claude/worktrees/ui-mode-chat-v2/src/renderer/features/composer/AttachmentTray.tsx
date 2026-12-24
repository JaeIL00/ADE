import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useFlashToken } from "../../stores/attachment-flash.mts";
import { type ActiveFileCoverage, activeFileNameOf, attachmentMeta, formatBytes } from "#shared/domain/attachment.mts";
import { Badge } from "../../components/ui/Badge.tsx";
import { Tooltip } from "../../components/ui/Tooltip.tsx";
import { cn } from "../../lib/cn.mts";
import { Icon } from "../../theme/icons.tsx";
import { FileIcon } from "../explorer/FileIcon.tsx";
import { useAttachmentActions } from "./attachment-actions.mts";
import { AttachmentPreview, type TrayAttachment, type TrayMode } from "./AttachmentPreview.tsx";
import type { ActiveFile } from "./use-active-file.mts";
import { splitNameTail } from "../../lib/name-tail.mts";
import { chipKeyAction } from "./chip-keys.mts";
import { uiTargetNumberOf } from "./ui-target-chip.mts";
import { hintActionOf, pickRectOf, usePreviewStore } from "../preview/preview-model.mts";

type UiTargetItem = Extract<TrayAttachment, { kind: "uiTarget" }>;

// 타일로 그릴 첨부: 이미지, 그리고 보낸 메시지의 UI 대상 (같은 64px 줄에 번호 배지로 섞음, V2 3.8)
const isTile = (mode: TrayMode, attachment: TrayAttachment): boolean =>
  attachment.kind === "image" || (mode === "sent" && attachment.kind === "uiTarget");

// UI 대상 번호 배지 (V2 3.8: 16px 원, accent) — 요청 글 "## 대상 N"과 같은 번호
const UiTargetNumber: React.FC<{ readonly number: number; readonly className?: string }> = ({ number, className }) => (
  <Badge
    tone="accent"
    aria-hidden
    className={cn("size-(--ui-target-badge) min-w-0 bg-accent px-0 text-caption-2 text-on-accent", className)}
  >
    {number}
  </Badge>
);

// 제거 버튼: hover·키보드 포커스 시에만 (보낸 메시지에는 없음)
const RemoveButton: React.FC<{ readonly name: string; readonly onRemove: () => void }> = ({ name, onRemove }) => (
  <button
    type="button"
    data-attachment-remove
    aria-label={`${name} 첨부 제거`}
    onClick={onRemove}
    className="hit-area absolute -top-1 -right-1 flex size-6 items-center justify-center rounded-full border border-separator bg-surface-raised text-fg-secondary opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:text-fg focus-visible:opacity-100"
  >
    <Icon concept="close" size={12} />
  </button>
);

// 다시 들어온 첨부 강조 (목업 03): 카드 위 accent 테두리가 잠깐 켜졌다 사라짐 — 순번을 열쇠로 다시 그려 매번 처음부터
const FlashRing: React.FC<{ readonly id: string }> = ({ id }) => {
  const token = useFlashToken(id);
  return token > 0 ? (
    <span key={token} aria-hidden data-attachment-flash className="pointer-events-none absolute inset-0 rounded-lg" />
  ) : null;
};

// 타일 이름 (목업 07-04): 64px에 끝을 자르면 "붙여넣은 …"만 남아 순번이 사라짐 — 앞부분만 줄이고 끝(순번·확장자)은 남김
const TileName: React.FC<{ readonly name: string }> = ({ name }) => {
  const [head, tail] = splitNameTail(name);
  return (
    <span title={name} className="flex min-w-0 text-caption text-fg-secondary">
      <span className="truncate">{head}</span>
      {tail && (
        <span data-name-tail className="shrink-0 whitespace-pre">
          {tail}
        </span>
      )}
    </span>
  );
};

// 이미지 타일 (64px 정사각 썸네일 + 아래 이름), 보낸 UI 대상은 스크린샷 + 왼쪽 위 번호
const AttachmentTile: React.FC<{
  readonly attachment: Extract<TrayAttachment, { kind: "image" }> | UiTargetItem;
  readonly number: number | null;
  readonly onOpen: () => void;
  readonly onRemove: (() => void) | null;
}> = ({ attachment, number, onOpen, onRemove }) => {
  const thumbnail = attachment.kind === "image" ? attachment.thumbnail : attachment.image?.thumbnail;
  return (
    <li
      data-component="AttachmentTile"
      data-kind={attachment.kind}
      className="group relative flex w-(--attachment-tile) flex-col gap-px"
    >
      <FlashRing id={attachment.id} />
      <button
        type="button"
        data-attachment-open
        aria-label={`${number === null ? "" : `대상 ${number} `}${attachment.name} 미리보기`}
        onClick={onOpen}
        className="flex size-(--attachment-tile) items-center justify-center overflow-hidden rounded-lg border border-separator bg-surface-sunken hover:border-separator-strong"
      >
        {thumbnail ? (
          <img src={thumbnail.url} alt="" className="size-full object-cover" />
        ) : (
          <Icon concept={attachment.kind === "image" ? "fileImage" : "pick"} size={20} className="text-fg-tertiary" />
        )}
      </button>
      {number !== null && <UiTargetNumber number={number} className="pointer-events-none absolute top-2 left-2" />}
      <TileName name={attachment.name} />
      {onRemove && <RemoveButton name={attachment.name} onRemove={onRemove} />}
    </li>
  );
};

// 카드 왼쪽 아이콘 칸 (탐색기와 같은 파일 아이콘)
const CardIcon: React.FC<{ readonly attachment: TrayAttachment }> = ({ attachment }) =>
  attachment.kind === "rejected" ? (
    // 붙이지 못한 첨부는 실패 (DS 9.4 "오류·차단" octagon-alert)
    <Icon concept="blocked" size={16} className="text-danger" />
  ) : attachment.kind === "pasted" && attachment.source === "diagnostic" ? (
    // TS 진단은 문제 패널 행과 같은 아이콘 (목업 15-07 칩 octagon-alert, DS 9.3 — 오류·경고를 모양으로)
    <Icon
      concept={attachment.severity === "warning" ? "warning" : "blocked"}
      size={16}
      className={attachment.severity === "warning" ? "text-warning" : "text-danger"}
    />
  ) : attachment.kind === "pasted" ? (
    // 터미널 출력은 터미널 아이콘 (목업 09-07 칩)
    <Icon
      concept={
        attachment.source === "terminal" ? "terminalCommand" : attachment.source === "gitHook" ? "git" : "fileText"
      }
      size={16}
      className="text-fg-secondary"
    />
  ) : (
    <FileIcon
      name={attachment.name.split(":")[0] ?? attachment.name}
      // 폴더 참조(@src/components/)는 폴더 아이콘
      isDir={attachment.kind === "project" && attachment.path.endsWith("/")}
      expanded={false}
    />
  );

const CARD =
  "flex h-(--attachment-card-h) w-full min-w-0 items-center gap-1 rounded-lg border bg-surface-sunken pr-2 text-left hover:bg-hover";

// 카드 두 줄: 이름 · 메타
const CardText: React.FC<{ readonly title: string; readonly detail: string; readonly danger?: boolean }> = ({
  title,
  detail,
  danger = false,
}) => (
  <span className="flex min-w-0 flex-1 flex-col">
    <span className="truncate text-callout text-fg">{title}</span>
    <span className={cn("truncate text-caption", danger ? "text-danger" : "text-fg-tertiary")}>{detail}</span>
  </span>
);

// 파일 카드: 프로젝트 파일 · 선택 영역 · 밖의 파일 · 붙여넣은 텍스트 · 거부
const AttachmentCard: React.FC<{
  readonly attachment: TrayAttachment;
  readonly onOpen: () => void;
  readonly onRemove: (() => void) | null;
}> = ({ attachment, onOpen, onRemove }) => {
  const actions = useAttachmentActions();
  const meta = attachmentMeta(attachment);
  const rejected = attachment.kind === "rejected";
  const path = attachment.kind === "project" || attachment.kind === "selection" ? attachment.path : null;
  const card = (
    <li
      data-component="AttachmentCard"
      data-kind={attachment.kind}
      className="group relative max-w-(--attachment-card-max) min-w-(--attachment-card-min)"
    >
      <FlashRing id={attachment.id} />
      <button
        type="button"
        data-attachment-open
        aria-label={`${meta.title} 미리보기`}
        // ⌘클릭: 프로젝트 파일은 에디터에서 바로
        onClick={(event) => (event.metaKey && path && actions ? actions.openFile(path) : onOpen())}
        className={cn(CARD, rejected ? "border-danger" : "border-separator")}
      >
        <span className="flex size-control-md shrink-0 items-center justify-center">
          <CardIcon attachment={attachment} />
        </span>
        <CardText title={meta.title} detail={meta.detail} danger={rejected} />
      </button>
      {onRemove && <RemoveButton name={meta.title} onRemove={onRemove} />}
    </li>
  );
  // 카드에는 이름만 보이므로 전체 경로는 툴팁
  return path ? <Tooltip label={path}>{card}</Tooltip> : card;
};

// 이 칩의 hint만 지움 (포커스 칩 blur가 hover 중인 다른 칩의 hint를 지우지 않게)
const clearHint = (preview: ReturnType<typeof usePreviewStore.useApi>, id: string): void => {
  const state = preview.getState();
  state.hint?.id === id && state.dispatch({ type: "hint", hint: null });
};

// UI 대상 카드 (V2 3.8): 40px 썸네일 · 번호 + 칩 글 · 메모는 아이콘 + 글로만 (상태 색 없음, 10.4)
// 메모가 없고 스크린샷이 있으면 한 줄
const UiTargetCard: React.FC<{
  readonly attachment: UiTargetItem;
  readonly number: number | null;
  readonly onOpen: () => void;
  readonly onRemove: (() => void) | null;
}> = ({ attachment, number, onOpen, onRemove }) => {
  const thumbnail = attachment.image?.thumbnail;
  const note = attachment.target.note.trim();
  // 프리뷰 하이라이트 (V2 C13): 작업 공간 스토어라 대화 탭 안에서도 그 작업 공간 프리뷰로 감
  const uiMode = usePreviewStore((state) => state.on);
  const currentUrl = usePreviewStore((state) => state.url);
  const preview = usePreviewStore.useApi();
  const hint =
    uiMode && number !== null
      ? { id: attachment.id, url: attachment.target.url, rect: pickRectOf(attachment.target.pick), index: number }
      : null;
  const showHint = (): void => void (hint && preview.getState().dispatch({ type: "hint", hint }));
  const hideHint = (): void => clearHint(preview, attachment.id);
  // 지우거나 보내 카드가 사라지면 hint도
  useEffect(() => () => clearHint(preview, attachment.id), [preview, attachment.id]);
  const card = (
    <li
      data-component="AttachmentCard"
      data-kind="uiTarget"
      onPointerEnter={showHint}
      onPointerLeave={hideHint}
      onFocus={showHint}
      onBlur={hideHint}
      className="group relative max-w-(--attachment-card-max) min-w-(--attachment-card-min)"
    >
      <FlashRing id={attachment.id} />
      <button
        type="button"
        data-attachment-open
        aria-label={`${number === null ? "" : `대상 ${number} `}${attachment.name} 미리보기`}
        onClick={onOpen}
        className={cn(CARD, "gap-2 border-separator pl-px")}
      >
        <span className="flex size-(--ui-target-thumb) shrink-0 items-center justify-center overflow-hidden rounded-md bg-surface-raised">
          {thumbnail ? (
            <img src={thumbnail.url} alt="" className="size-full object-cover" />
          ) : (
            <Icon concept="pick" size={16} className="text-fg-tertiary" />
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-center gap-2">
            {number !== null && <UiTargetNumber number={number} />}
            <span className="truncate text-callout text-fg">{attachment.name}</span>
          </span>
          {note ? (
            <span className="flex min-w-0 items-center gap-1 text-caption text-fg-secondary">
              <Icon concept="rename" size={12} className="shrink-0" />
              <span className="truncate">{note}</span>
            </span>
          ) : attachment.image === null ? (
            <span className="truncate text-caption text-fg-tertiary">스크린샷 없음</span>
          ) : null}
        </span>
      </button>
      {onRemove && <RemoveButton name={attachment.name} onRemove={onRemove} />}
    </li>
  );
  // UI 모드가 아니면 툴팁·하이라이트 없음 (V2 4장)
  return hint ? <Tooltip label={hintActionOf(hint, currentUrl).tooltip}>{card}</Tooltip> : card;
};

// 다른 길로 이미 가거나 보내지 않을 때 카드 문구 (켜져 있어도 "함께 보냄"은 사실이 아님)
const COVERED_DETAIL: Readonly<Record<Exclude<ActiveFileCoverage, "none" | "attached">, string>> = {
  selection: "보고 있는 파일 · 선택 영역만 보냄",
  mention: "보고 있는 파일 · 본문의 @경로로 보냄",
  command: "보고 있는 파일 · 명령에는 보내지 않음",
  sent: "보고 있는 파일 · 이미 보내서 다시 보내지 않음",
  binary: "보고 있는 파일 · 바이너리라 보내지 않음",
  tooLarge: "보고 있는 파일 · 5MB가 넘어 보내지 않음",
};

// 보고 있는 파일 토글 카드: 기본은 점선 제안 "눌러서 함께 보내기", 켜면 실선 + "함께 보냄" (UX-AUDIT C3)
// 다른 길로 가면 그 사실을 문구로, 토글은 잠시 쉼
const ActiveFileCard: React.FC<{
  readonly file: ActiveFile;
  readonly coverage: Exclude<ActiveFileCoverage, "attached">;
  readonly onToggle: () => void;
}> = ({ file, coverage, onToggle }) => {
  const covered = coverage !== "none";
  return (
    <Tooltip label={file.path}>
      <li
        data-component="ActiveFileCard"
        data-enabled={file.enabled}
        data-coverage={coverage}
        className="max-w-(--attachment-card-max) min-w-(--attachment-card-min)"
      >
        <button
          type="button"
          data-attachment-open
          aria-pressed={file.enabled}
          aria-label={`보고 있는 파일 ${file.path} 함께 보내기`}
          disabled={covered}
          onClick={onToggle}
          className={cn(
            CARD,
            "border-separator",
            !file.enabled && !covered && "border-dashed",
            (!file.enabled || covered) && "opacity-60",
          )}
        >
          <span className="flex size-control-md shrink-0 items-center justify-center text-fg-secondary">
            <Icon concept={file.enabled && !covered ? "watching" : "watchingOff"} size={16} />
          </span>
          <CardText
            title={activeFileNameOf(file.path, file.focus)}
            detail={
              coverage !== "none"
                ? COVERED_DETAIL[coverage]
                : file.enabled
                  ? "보고 있는 파일 · 함께 보냄"
                  : "보고 있는 파일 · 눌러서 함께 보내기"
            }
          />
        </button>
      </li>
    </Tooltip>
  );
};

// 2줄을 넘는 첨부는 +N으로 접음: 전부 그려 줄 위치를 잰 뒤, 셋째 줄 첫 항목 하나 앞까지만 남김 (+N 자리)
const useRowLimit = (
  ref: React.RefObject<HTMLUListElement | null>,
  count: number,
  expanded: boolean,
): number | null => {
  const [width, setWidth] = useState(0);
  // 잰 결과는 개수·폭이 같을 때만 유효 (바뀌면 전부 그려 다시 잼)
  const key = `${count}:${width}`;
  const [measured, setMeasured] = useState<{ readonly key: string; readonly limit: number | null } | null>(null);
  const limit = measured?.key === key ? measured.limit : null;
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => entry && setWidth(Math.round(entry.contentRect.width)));
    ref.current && observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  useLayoutEffect(() => {
    const stale = measured?.key !== key && !expanded;
    const items = stale ? Array.from(ref.current?.children ?? [], (item) => item as HTMLElement) : [];
    const third = [...new Set(items.map((item) => item.offsetTop))].sort((a, b) => a - b)[2];
    stale &&
      setMeasured({
        key,
        limit: third === undefined ? null : Math.max(0, items.findIndex((item) => item.offsetTop === third) - 1),
      });
  }, [ref, key, measured, expanded]);
  return expanded ? null : limit;
};

type TrayProps = {
  readonly mode: TrayMode;
  readonly attachments: readonly TrayAttachment[];
  readonly onRemove?: (id: string) => void;
  readonly activeFile?: ActiveFile | null;
  // 보고 있는 파일이 이미 다른 길로 가는지 (같은 파일을 따로 첨부했으면 카드를 숨김 — 같은 경로가 두 번 보였음)
  readonly activeCoverage?: ActiveFileCoverage;
  readonly onToggleActiveFile?: () => void;
  readonly onExpandPasted?: (id: string, text: string) => void;
};

// 트레이 목록 (첨부가 있을 때만 마운트: 크기 관찰이 목록 요소에 붙도록)
const TrayList: React.FC<TrayProps & { readonly ordered: readonly TrayAttachment[] }> = ({
  mode,
  ordered,
  attachments,
  onRemove,
  activeFile = null,
  activeCoverage = "none",
  onToggleActiveFile,
  onExpandPasted,
}) => {
  const ref = useRef<HTMLUListElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [preview, setPreview] = useState<number | null>(null);
  // 미리보기를 연 칩: 닫으면 그 칩으로 포커스 (상태로 여는 시트라 돌아갈 곳을 직접 알려 줌)
  const opener = useRef<HTMLElement | null>(null);
  const openPreview = (index: number): void => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setPreview(index);
  };
  const remove = (id: string): (() => void) | null => (mode === "draft" && onRemove ? () => onRemove(id) : null);
  const entries: readonly React.ReactNode[] = [
    ...ordered.flatMap((attachment, index) =>
      attachment.kind === "image" || (attachment.kind === "uiTarget" && isTile(mode, attachment))
        ? [
            <AttachmentTile
              key={attachment.id}
              attachment={attachment}
              number={uiTargetNumberOf(attachments, attachment.id)}
              onOpen={() => openPreview(index)}
              onRemove={remove(attachment.id)}
            />,
          ]
        : [],
    ),
    ...(activeFile && mode === "draft" && activeCoverage !== "attached"
      ? [
          <ActiveFileCard
            key="active-file"
            file={activeFile}
            coverage={activeCoverage}
            onToggle={() => onToggleActiveFile?.()}
          />,
        ]
      : []),
    ...ordered.flatMap((attachment, index) =>
      isTile(mode, attachment)
        ? []
        : [
            attachment.kind === "uiTarget" ? (
              <UiTargetCard
                key={attachment.id}
                attachment={attachment}
                number={uiTargetNumberOf(attachments, attachment.id)}
                onOpen={() => openPreview(index)}
                onRemove={remove(attachment.id)}
              />
            ) : (
              <AttachmentCard
                key={attachment.id}
                attachment={attachment}
                onOpen={() => openPreview(index)}
                onRemove={remove(attachment.id)}
              />
            ),
          ],
    ),
  ];
  const limit = useRowLimit(ref, entries.length, expanded);
  const hidden = limit === null ? 0 : entries.length - limit;
  const size = attachments.reduce((sum, attachment) => sum + ("size" in attachment ? attachment.size : 0), 0);
  return (
    <div data-component="AttachmentTray" data-mode={mode} className="flex flex-col gap-1">
      {expanded && (
        <p className="flex items-center gap-2 text-caption text-fg-tertiary">
          첨부 {entries.length}개{size > 0 ? ` · ${formatBytes(size)}` : ""}
          <button type="button" onClick={() => setExpanded(false)} className="text-accent hover:underline">
            접기
          </button>
        </p>
      )}
      <ul
        ref={ref}
        aria-label={mode === "draft" ? "첨부" : "보낸 첨부"}
        onKeyDown={mode === "draft" ? onChipKey : undefined}
        className={cn(
          "flex flex-wrap items-start gap-2 pt-1 pr-1",
          mode === "sent" && "justify-end",
          expanded && "max-h-(--attachment-tray-max-h) overflow-y-auto",
        )}
      >
        {hidden > 0 ? entries.slice(0, limit ?? entries.length) : entries}
        {hidden > 0 && (
          <li data-component="AttachmentMore">
            <button
              type="button"
              aria-label={`첨부 ${hidden}개 더 보기`}
              onClick={() => setExpanded(true)}
              className="flex h-(--attachment-card-h) items-center rounded-lg border border-separator bg-surface-sunken px-4 text-callout text-fg-secondary hover:bg-hover"
            >
              +{hidden}
            </button>
          </li>
        )}
      </ul>
      <AttachmentPreview
        items={ordered}
        index={preview}
        onIndexChange={setPreview}
        mode={mode}
        onExpandPasted={onExpandPasted}
        finalFocus={opener}
      />
    </div>
  );
};

// 입력창 첨부 칩 키보드 (목업 07-02): ←→ 칩 사이 · 마지막 칩 →·Esc 입력창 · ⌫·⌦ 제거(먼저 이웃으로) · Space 미리보기(버튼 기본)
const onChipKey = (event: React.KeyboardEvent<HTMLUListElement>): void => {
  const buttons = [
    ...event.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-attachment-open]:not(:disabled)"),
  ];
  const target = event.target as HTMLElement;
  const index = buttons.indexOf(target as HTMLButtonElement);
  const remove = target.closest("li")?.querySelector<HTMLButtonElement>("button[data-attachment-remove]") ?? null;
  const action = index < 0 ? null : chipKeyAction(event.key, index, buttons.length, remove !== null);
  const input = event.currentTarget.closest("[data-component=Composer]")?.querySelector("textarea");
  action && event.preventDefault();
  action?.focus === "input" && input?.focus();
  typeof action?.focus === "number" && buttons[action.focus]?.focus();
  action?.remove && remove?.click();
};

/**
 * 첨부 트레이 (4.1·4.2): 이미지는 64px 타일, 그 밖은 2줄 카드 (UI 대상은 입력창 카드 · 보낸 메시지 타일, V2 3.8)
 * draft = 입력창 (X로 제거, 보고 있는 파일 토글), sent = 보낸 메시지 (읽기 전용)
 * 누르면 미리보기, 2줄을 넘으면 +N으로 접음
 */
export const AttachmentTray: React.FC<TrayProps> = (props) => {
  // 타일 묶음이 먼저, 이어서 카드 (미리보기 ←/→ 순서도 같음)
  const ordered = [
    ...props.attachments.filter((attachment) => isTile(props.mode, attachment)),
    ...props.attachments.filter((attachment) => !isTile(props.mode, attachment)),
  ];
  const visible = ordered.length > 0 || (props.mode === "draft" && props.activeFile);
  return visible ? <TrayList {...props} ordered={ordered} /> : null;
};
