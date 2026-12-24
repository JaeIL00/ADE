import { DelayedLoading } from "../../components/ui/DelayedLoading.tsx";
import { PathText } from "../../components/ui/PathText.tsx";
import { useEffect, useState } from "react";
import { type Attachment, type SentAttachment, attachmentMeta } from "#shared/domain/attachment.mts";
import type { FileContent } from "#shared/domain/fs.mts";
import { Button } from "../../components/ui/Button.tsx";
import { Sheet } from "../../components/ui/Sheet.tsx";
import { CodeBlock } from "../chat/CodeBlock.tsx";
import { useAttachmentActions } from "./attachment-actions.mts";
import { LoadingText } from "../../components/ui/Spinner.tsx";

export type TrayAttachment = Attachment | SentAttachment;
export type TrayMode = "draft" | "sent";

// 프로젝트 파일 미리보기 줄 수
const PREVIEW_LINES = 200;

const languageOf = (path: string): string | null =>
  path.split("/").at(-1)?.includes(".") ? (path.split(".").at(-1) ?? null) : null;

// 미리보기 본문 위 안내 한 줄
const Note: React.FC<{ readonly children: React.ReactNode }> = ({ children }) => (
  <p className="text-callout text-fg-secondary">{children}</p>
);

// 프로젝트 파일 앞 200줄 (읽기 전용)
const ProjectFileBody: React.FC<{ readonly path: string }> = ({ path }) => {
  const actions = useAttachmentActions();
  const [loaded, setLoaded] = useState<{ readonly path: string; readonly file: FileContent | null } | null>(null);
  useEffect(() => {
    void actions?.readFile(path).then((file) => setLoaded({ path, file }));
  }, [actions, path]);
  // 다른 파일로 넘어간 뒤 도착한 옛 내용은 쓰지 않음
  const file = loaded?.path === path ? loaded.file : undefined;
  const lines = file?.kind === "text" ? file.text.split("\n") : [];
  return file === undefined ? (
    <DelayedLoading>
      <Note>
        <LoadingText>불러오는 중…</LoadingText>
      </Note>
    </DelayedLoading>
  ) : file?.kind === "text" ? (
    <>
      {lines.length > PREVIEW_LINES && (
        <Note>
          앞 {PREVIEW_LINES}줄만 보여 줍니다 (전체 {lines.length}줄). Claude는 파일 전체를 읽습니다.
        </Note>
      )}
      <CodeBlock code={lines.slice(0, PREVIEW_LINES).join("\n")} language={languageOf(path)} collapsible={false} />
    </>
  ) : (
    <Note>{file?.kind === "binary" ? "바이너리 파일은 미리 볼 수 없습니다." : "미리 볼 수 없는 파일입니다."}</Note>
  );
};

// 값 한 줄: 주소·소스는 고정폭, 공백 없는 긴 주소도 줄바꿈
const InfoLine: React.FC<{ readonly label: string; readonly value: string }> = ({ label, value }) => (
  <p className="text-callout text-fg-secondary">
    {label} <span className="font-mono text-caption break-all text-fg">{value}</span>
  </p>
);

// UI 대상 (V2 3.8): 스크린샷 크게 + 화면 주소·소스 + 메모 (칩 글은 시트 제목)
const UiTargetBody: React.FC<{ readonly item: Extract<TrayAttachment, { kind: "uiTarget" }> }> = ({ item }) => {
  const { pick, url, app, note } = item.target;
  const elements = pick.kind === "element" ? [pick.element] : pick.elements;
  const sources = [...new Set(elements.flatMap((element) => (element.source ? [element.source] : [])))];
  return (
    <>
      {item.image ? <PreviewBody item={item.image} /> : <Note>스크린샷 없음</Note>}
      <InfoLine label="화면" value={app ? `${app.title} · ${url}` : url} />
      {sources.length > 0 && <InfoLine label="소스" value={sources.join(", ")} />}
      {note.trim() && <Note>메모 {note.trim()}</Note>}
    </>
  );
};

// 종류별 본문
const PreviewBody: React.FC<{ readonly item: TrayAttachment }> = ({ item }) => {
  switch (item.kind) {
    case "image": {
      // 입력창 첨부는 원본, 보낸 메시지는 축소본만 남아 있음
      const src = "data" in item ? `data:${item.mediaType};base64,${item.data}` : (item.thumbnail?.url ?? null);
      return src ? (
        <img
          src={src}
          alt={item.name}
          className="mx-auto max-h-(--preview-body-max-h) max-w-full rounded-md object-contain"
        />
      ) : (
        <Note>미리 볼 수 없는 이미지입니다.</Note>
      );
    }
    case "selection":
      return item.text === null ? (
        <Note>선택이 커서 코드 대신 위치만 보냅니다. Claude가 파일에서 직접 읽습니다.</Note>
      ) : (
        <CodeBlock
          code={item.text.replace(/\n$/, "")}
          language={languageOf(item.path)}
          firstLine={item.startLine}
          collapsible={false}
        />
      );
    case "project":
      return <ProjectFileBody path={item.path} />;
    case "pasted":
      return <CodeBlock code={item.text.replace(/\n$/, "")} language={null} collapsible={false} />;
    case "file":
      return <Note>프로젝트 밖 파일은 첨부 폴더에 복사해 경로로 보냅니다. Claude가 직접 읽습니다.</Note>;
    case "rejected":
      return <Note>{item.reason}</Note>;
    case "uiTarget":
      return <UiTargetBody item={item} />;
  }
};

// 경로 한 줄 (카드에는 이름만 보이므로 전체 경로는 여기서)
const pathOf = (item: TrayAttachment): string | null =>
  item.kind === "project" || item.kind === "selection" || item.kind === "file" ? item.path : null;

/**
 * 첨부 미리보기 시트 (4.4): 이미지 원본 · 구문 강조 코드 · 파일 앞부분
 * ←/→ 이전·다음 첨부, Esc 닫기 (포커스는 연 카드로 돌아감)
 */
export const AttachmentPreview: React.FC<{
  readonly items: readonly TrayAttachment[];
  readonly index: number | null;
  readonly onIndexChange: (index: number | null) => void;
  readonly mode: TrayMode;
  readonly onExpandPasted?: ((id: string, text: string) => void) | undefined;
  // 닫으면 돌아갈 칩 (연 칩 — 키보드로 칩 사이를 오가다 Space로 열었으면 그 자리로)
  readonly finalFocus?: React.RefObject<HTMLElement | null>;
}> = ({ items, index, onIndexChange, mode, onExpandPasted, finalFocus }) => {
  const actions = useAttachmentActions();
  const item = index === null ? undefined : items[index];
  const count = items.length;
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      step !== 0 && index !== null && count > 1 && onIndexChange((index + step + count) % count);
    };
    index !== null && document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [index, count, onIndexChange]);
  const close = (): void => onIndexChange(null);
  const meta = item ? attachmentMeta(item) : null;
  const path = item ? pathOf(item) : null;
  return (
    <Sheet
      open={item !== undefined}
      onOpenChange={(open) => open || close()}
      {...(finalFocus ? { finalFocus } : {})}
      title={meta?.title ?? ""}
      description={meta?.detail ?? ""}
      wide
      actions={
        <>
          {count > 1 && index !== null && (
            <span className="mr-auto self-center text-caption text-fg-tertiary numeric">
              {index + 1} / {count} · ←/→
            </span>
          )}
          {item && (item.kind === "project" || item.kind === "selection") && actions && (
            <Button
              onClick={() => {
                actions.openFile(item.path);
                close();
              }}
            >
              에디터에서 열기
            </Button>
          )}
          {item?.kind === "file" && actions && (
            <Button onClick={() => actions.reveal(item.path)}>Finder에서 보기</Button>
          )}
          {item?.kind === "pasted" && mode === "draft" && onExpandPasted && (
            <Button
              onClick={() => {
                onExpandPasted(item.id, item.text);
                close();
              }}
            >
              입력창에 펼치기
            </Button>
          )}
          <Button variant="primary" onClick={close}>
            닫기
          </Button>
        </>
      }
    >
      {item && (
        <div data-component="AttachmentPreview" data-kind={item.kind} className="flex flex-col gap-stack-sm">
          {path && <PathText path={path} className="block font-mono text-caption text-fg-tertiary" />}
          <PreviewBody item={item} />
        </div>
      )}
    </Sheet>
  );
};
