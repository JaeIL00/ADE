import type { UserMessageInput } from "./agent.mts";
import { type UiTarget, buildUiRequest } from "./ui-request.mts";

// 첨부 크기 제한 (UP-06)
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const FILE_MAX_BYTES = 20 * 1024 * 1024;

export type ImageMediaType = "image/png" | "image/jpeg" | "image/gif" | "image/webp";

const IMAGE_TYPES: Readonly<Record<string, ImageMediaType>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};

// 이미지 축소본 (트레이 타일·보낸 메시지용 data URL, 원본 해상도)
export type ImageThumbnail = { readonly url: string; readonly width: number; readonly height: number };

type ImageAttachment = {
  readonly kind: "image";
  readonly id: string;
  readonly name: string;
  readonly mediaType: ImageMediaType;
  readonly data: string;
  readonly size: number;
  readonly thumbnail?: ImageThumbnail;
};

// 보낸 이미지: 원본(base64) 없이 축소본만
type SentImage = Omit<ImageAttachment, "data">;

// UI 모드에서 고른 대상 (설계 UI-MODE-CHAT-V2 3.8·5.1): name = 칩 글, target.screenshot === (image !== null)
type UiTargetAttachment<Image> = {
  readonly kind: "uiTarget";
  readonly id: string;
  readonly name: string;
  readonly target: UiTarget;
  readonly image: Image | null;
};

// 입력창 첨부 (UP-01~06)
export type Attachment =
  | ImageAttachment
  | UiTargetAttachment<ImageAttachment>
  // 프로젝트 안 파일: 복사하지 않고 @상대경로 (UP-04), focus: 보고 있는 파일의 커서·선택 줄
  | {
      readonly kind: "project";
      readonly id: string;
      readonly name: string;
      readonly path: string;
      readonly focus?: LineRange;
    }
  // 프로젝트 밖 파일: 업로드 폴더에 복사한 경로 (UP-03)
  | { readonly kind: "file"; readonly id: string; readonly name: string; readonly path: string; readonly size: number }
  | { readonly kind: "rejected"; readonly id: string; readonly name: string; readonly reason: string }
  // 에디터 선택 영역: 코드 본문 (너무 크면 text null → 위치만)
  | {
      readonly kind: "selection";
      readonly id: string;
      readonly name: string;
      readonly path: string;
      readonly startLine: number;
      readonly endLine: number;
      readonly text: string | null;
    }
  // 큰 붙여넣기 텍스트: 입력창 대신 첨부 카드로 (본문 끝에 펜스로 붙임)
  // source "diagnostic": 문제 패널에서 보낸 진단 (TS-07) — 붙여넣은 것이 아니므로 표기를 바꿈
  // source "terminal": 터미널에서 선택한 출력 (TM-06), truncated면 가운데를 줄여 보냄
  // source "gitHook": 커밋 hook 실패 출력 (목업 08-08 "Claude에게 보내기")
  | {
      readonly kind: "pasted";
      readonly id: string;
      readonly name: string;
      readonly text: string;
      readonly source?: "diagnostic" | "terminal" | "gitHook";
      readonly truncated?: boolean;
      // 진단 종류 (칩 아이콘: 오류 octagon-alert · 경고 삼각형, 목업 15-07)
      readonly severity?: "error" | "warning";
    };

// 보낸 메시지에 남기는 첨부: 이미지 원본(base64)은 빼고 축소본만
export type SentAttachment =
  Exclude<Attachment, { readonly kind: "image" | "rejected" | "uiTarget" }> | SentImage | UiTargetAttachment<SentImage>;

type UiTargetOf<T extends Attachment | SentAttachment> = Extract<T, { readonly kind: "uiTarget" }>;

/**
 * UI 대상 첨부만 (순서 = 칩 번호 = 요청 글 대상 번호)
 */
export const uiTargetsOf = <T extends Attachment | SentAttachment>(
  attachments: readonly T[],
): readonly UiTargetOf<T>[] =>
  attachments.filter((attachment): attachment is UiTargetOf<T> => attachment.kind === "uiTarget");

/**
 * 보낼 본문: UI 대상이 있으면 요청 글로 감쌈 (설계 UI-MODE-CHAT-V2 5장)
 * @returns UI 대상이 없으면 text 그대로
 */
export const uiRequestTextOf = (text: string, attachments: readonly Attachment[]): string => {
  const targets = uiTargetsOf(attachments).map((attachment) => attachment.target);
  return targets.length > 0 ? buildUiRequest({ prompt: text, targets }) : text;
};

// 에디터에서 고른 코드 (프로젝트 기준 경로, 1부터 시작하는 줄)
// 줄 범위 (1부터, 끝 포함)
export type LineRange = { readonly startLine: number; readonly endLine: number };

export type CodeSelection = {
  readonly path: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly text: string;
};

// 본문으로 보낼 선택 영역 상한 (넘으면 위치만 보내 Claude가 직접 읽게)
export const SELECTION_MAX_LINES = 400;
export const SELECTION_MAX_CHARS = 20_000;

const rangeOf = (startLine: number, endLine: number): string =>
  startLine === endLine ? `${startLine}` : `${startLine}-${endLine}`;

/**
 * 선택 영역 → 첨부: 상한을 넘으면 코드 없이 위치만
 * @param id - 첨부 id
 */
export const selectionAttachment = (selection: CodeSelection, id: string): Attachment => {
  const lines = selection.endLine - selection.startLine + 1;
  const fits = lines <= SELECTION_MAX_LINES && selection.text.length <= SELECTION_MAX_CHARS;
  return {
    kind: "selection",
    id,
    name: `${selection.path.split("/").at(-1) ?? selection.path}:${rangeOf(selection.startLine, selection.endLine)}`,
    path: selection.path,
    startLine: selection.startLine,
    endLine: selection.endLine,
    text: fits ? selection.text : null,
  };
};

// 본문 안에 ``` 가 있으면 한 단계 긴 펜스
const fenceOf = (text: string | null): string => (text?.includes("```") ? "````" : "```");

// 선택 영역 본문: 위치 + 펜스 코드 (코드가 없으면 위치만)
const selectionBlock = (selection: Extract<Attachment, { kind: "selection" }>): string => {
  const location = `${selection.path}:${rangeOf(selection.startLine, selection.endLine)}`;
  const fence = fenceOf(selection.text);
  const language = selection.path.includes(".") ? (selection.path.split(".").at(-1) ?? "") : "";
  return selection.text === null
    ? `선택한 코드: @${selection.path} (${rangeOf(selection.startLine, selection.endLine)}줄)`
    : `선택한 코드: ${location}\n${fence}${language}\n${selection.text.replace(/\n$/, "")}\n${fence}`;
};

// 붙여넣은 텍스트 본문: 펜스로 감쌈
const pastedBlock = (pasted: Extract<Attachment, { kind: "pasted" }>): string => {
  const fence = fenceOf(pasted.text);
  const label =
    pasted.source === "diagnostic"
      ? "문제 패널의 진단"
      : pasted.source === "terminal"
        ? "터미널 출력"
        : pasted.source === "gitHook"
          ? "커밋 hook 출력 (커밋되지 않음)"
          : "붙여넣은 텍스트";
  return `${label}:\n${fence}\n${pasted.text.replace(/\n$/, "")}\n${fence}`;
};

export type AttachmentClass =
  | { readonly kind: "image"; readonly mediaType: ImageMediaType }
  | { readonly kind: "project" }
  | { readonly kind: "file" }
  | { readonly kind: "rejected"; readonly reason: string };

const extensionOf = (name: string): string => name.split(".").at(-1)?.toLowerCase() ?? "";

// MIME 우선, 없으면 확장자
export const imageTypeOf = (name: string, mime?: string): ImageMediaType | null =>
  Object.values(IMAGE_TYPES).find((type) => type === mime) ?? IMAGE_TYPES[extensionOf(name)] ?? null;

const megabytes = (bytes: number): string => `${Math.round(bytes / 1024 / 1024)}MB`;

/**
 * 첨부 분류 (UP-02~06): 이미지 → base64 블록, 프로젝트 안 → @경로, 그 밖 → 업로드 폴더 복사
 * @param file.projectPath - 프로젝트 기준 경로 (밖이면 null)
 */
export const classifyAttachment = (file: {
  readonly name: string;
  readonly size: number;
  readonly mime?: string;
  readonly projectPath: string | null;
  readonly isDirectory?: boolean;
}): AttachmentClass => {
  const image = imageTypeOf(file.name, file.mime);
  // 폴더: 프로젝트 안이면 @경로/ 참조(Claude가 직접 둘러봄, 목업 03-09b — CLI의 @ 폴더와 같음), 밖은 복사할 수 없어 거부
  return file.isDirectory
    ? file.projectPath !== null
      ? { kind: "project" }
      : { kind: "rejected", reason: "프로젝트 밖 폴더는 첨부할 수 없습니다. 폴더 안의 파일을 끌어 놓으세요." }
    : image
      ? file.size > IMAGE_MAX_BYTES
        ? { kind: "rejected", reason: `이미지는 ${megabytes(IMAGE_MAX_BYTES)}까지 첨부할 수 있습니다.` }
        : { kind: "image", mediaType: image }
      : file.projectPath !== null
        ? { kind: "project" }
        : file.size > FILE_MAX_BYTES
          ? { kind: "rejected", reason: `파일은 ${megabytes(FILE_MAX_BYTES)}까지 첨부할 수 있습니다.` }
          : { kind: "file" };
};

/**
 * 입력 텍스트 + 첨부 → 전송 메시지 (거부된 첨부는 뺌)
 * 프로젝트 파일은 @경로, 업로드 파일은 절대 경로, 선택 영역·붙여넣은 텍스트는 코드 블록으로 본문 끝에 덧붙임
 */
export const toUserMessage = (text: string, attachments: readonly Attachment[]): UserMessageInput => {
  const refs = attachments.flatMap((attachment) =>
    attachment.kind === "project"
      ? [
          attachment.focus
            ? `@${attachment.path} (${rangeOf(attachment.focus.startLine, attachment.focus.endLine)}줄)`
            : `@${attachment.path}`,
        ]
      : attachment.kind === "file"
        ? [`첨부 파일: ${attachment.path}`]
        : [],
  );
  // 대상 스크린샷을 칩 순서대로 먼저 (요청 글의 "K번째 이미지"와 맞춤), 그다음 따로 붙인 이미지
  const images = [
    ...uiTargetsOf(attachments).flatMap((attachment) => (attachment.image ? [attachment.image] : [])),
    ...attachments.flatMap((attachment) => (attachment.kind === "image" ? [attachment] : [])),
  ].map((image) => ({ mediaType: image.mediaType, data: image.data }));
  const selections = attachments.flatMap((attachment) =>
    attachment.kind === "selection"
      ? [selectionBlock(attachment)]
      : attachment.kind === "pasted"
        ? [pastedBlock(attachment)]
        : [],
  );
  const body = [text.trim(), refs.join("\n"), ...selections].filter(Boolean).join("\n\n");
  return images.length > 0 ? { text: body, images } : { text: body };
};

// 보고 있는 파일 첨부의 고정 id (목록에 하나뿐)
export const ACTIVE_FILE_ID = "active-file";

// 보고 있는 파일이 이미 다른 길로 가는지: 같은 파일 첨부 · 같은 파일 선택 영역(그 부분만) · 본문 @경로 · 스킬 명령(보내지 않음)
// · 이 대화에서 이미 보냄(Claude 맥락에 있음 — 다시 담으면 맥락만 차지) · 바이너리(이미지가 아닌 — Claude가 읽을 수 없음)
// · 너무 큼(5MB 초과 — 통째로 읽으면 맥락만 차지)
export type ActiveFileCoverage =
  "none" | "attached" | "selection" | "mention" | "command" | "sent" | "binary" | "tooLarge";

// 보고 있는 파일 종류 (에디터 탭): 이미지는 Claude가 읽을 수 있어 글과 같게 보냄
export type ActiveFileKind = "text" | "image" | "binary" | "tooLarge";

/**
 * 보고 있는 파일의 처리 (입력창 카드 문구와 실제 보내기가 같은 판단을 쓰게)
 * @param path - 보고 있는 파일의 프로젝트 기준 경로
 * @param sent - 이 대화에서 이미 보낸 파일인지
 */
export const activeFileCoverage = (
  text: string,
  attachments: readonly Attachment[],
  path: string,
  kind: ActiveFileKind = "text",
  sent = false,
): ActiveFileCoverage =>
  text.trimStart().startsWith("/")
    ? "command"
    : attachments.some((attachment) => attachment.kind === "project" && attachment.path === path)
      ? "attached"
      : attachments.some((attachment) => attachment.kind === "selection" && attachment.path === path)
        ? "selection"
        : text.split(/\s+/).includes(`@${path}`)
          ? "mention"
          : sent
            ? "sent"
            : kind === "binary" || kind === "tooLarge"
              ? kind
              : "none";

/**
 * 보고 있는 파일을 첨부 목록 맨 앞에 합침 (이미 다른 길로 가거나 스킬 명령이면 그대로)
 * @param path - 보고 있는 파일의 프로젝트 기준 경로 (없거나 껐으면 null)
 * @param focus - 커서·선택이 가리키는 줄 (있으면 이름과 본문에 줄을 붙임)
 */
export const withActiveFile = (
  text: string,
  attachments: readonly Attachment[],
  path: string | null,
  kind: ActiveFileKind = "text",
  sent = false,
  focus: LineRange | null = null,
): readonly Attachment[] =>
  path === null || activeFileCoverage(text, attachments, path, kind, sent) !== "none"
    ? attachments
    : [
        {
          kind: "project",
          id: ACTIVE_FILE_ID,
          name: activeFileNameOf(path, focus),
          path,
          ...(focus ? { focus } : {}),
        },
        ...attachments,
      ];

// 보고 있는 파일 카드·칩 이름 (선택 영역 칩처럼 파일:줄)
export const activeFileNameOf = (path: string, focus: LineRange | null): string => {
  const name = path.split("/").at(-1) ?? path;
  return focus ? `${name}:${rangeOf(focus.startLine, focus.endLine)}` : name;
};

// 보낼 수 있는 첨부가 있는지
export const hasSendable = (attachments: readonly Attachment[]): boolean =>
  attachments.some((attachment) => attachment.kind !== "rejected");

// 큰 붙여넣기 기준: 넘으면 입력창 대신 텍스트 첨부로
export const PASTE_MAX_CHARS = 2_000;
export const PASTE_MAX_LINES = 40;

const lineCountOf = (text: string): number => text.replace(/\n$/, "").split("\n").length;

// 입력창을 덮을 만큼 큰 붙여넣기인지
export const isLargePaste = (text: string): boolean =>
  text.length >= PASTE_MAX_CHARS || lineCountOf(text) >= PASTE_MAX_LINES;

// 카드 제목에 쓸 첫 줄 길이
const PASTED_TITLE_MAX = 40;

/**
 * 붙여넣은 텍스트 → 첨부 (이름은 비어 있지 않은 첫 줄)
 * @param id - 첨부 id
 */
export const pastedAttachment = (text: string, id: string): Attachment => {
  const first =
    text
      .split("\n")
      .find((line) => line.trim() !== "")
      ?.trim() ?? "";
  return {
    kind: "pasted",
    id,
    name: first.length > PASTED_TITLE_MAX ? `${first.slice(0, PASTED_TITLE_MAX)}…` : first || "붙여넣은 텍스트",
    text,
  };
};

/**
 * 문제 패널의 진단 → 대화 첨부 (TS-07): 칩 "TS 오류 · a.ts:27", 본문에 고쳐 달라는 말 + 위치·코드·메시지
 * 첨부만 보내도 Claude가 할 일을 알 수 있게 요청 문장을 본문에 둠
 */
export const diagnosticAttachment = (
  path: string,
  diagnostic: {
    readonly severity: "error" | "warning";
    readonly message: string;
    readonly code: string | number | null;
    readonly startLine: number;
    readonly startColumn: number;
  },
  id: string,
): Attachment => {
  const kind = diagnostic.severity === "error" ? "오류" : "경고";
  const code = diagnostic.code === null ? "" : ` TS${diagnostic.code}`;
  return {
    kind: "pasted",
    id,
    name: `TS ${kind} · ${path.split("/").at(-1) ?? path}:${diagnostic.startLine}`,
    source: "diagnostic",
    severity: diagnostic.severity,
    text: `다음 TypeScript ${kind}를 고쳐 주세요.\n${path}:${diagnostic.startLine}:${diagnostic.startColumn}${code} ${diagnostic.message}`,
  };
};

// 터미널 출력 첨부 상한: 넘으면 앞뒤만 (목업 09-07)
export const TERMINAL_MAX_LINES = 2000;
const TERMINAL_KEEP_LINES = TERMINAL_MAX_LINES / 2;

// ANSI 이스케이프 (색·커서 이동) — 텍스트만 보냄
// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*(\u0007|\u001b\\)/g;

// 출력 텍스트 정리: 색 코드·줄 끝 공백·끝 빈 줄 제거, 2,000줄 넘으면 앞뒤 1,000줄만
const cleanOutput = (
  output: string,
): { readonly lines: number; readonly text: string; readonly truncated: boolean } => {
  const lines = output
    .replace(ANSI, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd());
  const trimmed = lines.slice(0, lines.findLastIndex((line) => line !== "") + 1);
  const truncated = trimmed.length > TERMINAL_MAX_LINES;
  const kept = truncated
    ? [
        ...trimmed.slice(0, TERMINAL_KEEP_LINES),
        `… (가운데 ${trimmed.length - TERMINAL_MAX_LINES}줄 생략) …`,
        ...trimmed.slice(-TERMINAL_KEEP_LINES),
      ]
    : trimmed;
  return { lines: trimmed.length, text: kept.join("\n"), truncated };
};

/**
 * 터미널에서 선택한 출력 → 첨부 (TM-06): 색 코드·줄 끝 공백·끝 빈 줄 제거, 2,000줄 넘으면 앞뒤 1,000줄만
 * @param id - 첨부 id
 */
export const terminalAttachment = (output: string, id: string): Attachment => {
  const cleaned = cleanOutput(output);
  return {
    kind: "pasted",
    id,
    name: `터미널 출력 · ${cleaned.lines}줄`,
    source: "terminal",
    text: cleaned.text,
    ...(cleaned.truncated ? { truncated: true } : {}),
  };
};

/**
 * 커밋 hook 실패 출력 → 첨부 (목업 08-08 "Claude에게 보내기"): 터미널 출력과 같은 정리
 * @param id - 첨부 id
 */
export const gitHookAttachment = (output: string, id: string): Attachment => {
  const cleaned = cleanOutput(output);
  return {
    kind: "pasted",
    id,
    name: `커밋 hook 출력 · ${cleaned.lines}줄`,
    source: "gitHook",
    text: cleaned.text,
    ...(cleaned.truncated ? { truncated: true } : {}),
  };
};

// 바이트 → 1.2MB · 340KB · 12B
// 파일 크기 (DS 13.3): macOS Finder처럼 10진 단위(1KB = 1,000바이트) — 같은 파일이 Finder와 다른 크기로 보이지 않게
// 앱 전체가 이 하나를 씀 (예전엔 이미지 뷰어·파일 안내가 1024 기준 올림 "1KB"·"5.0MB"를 따로)
export const formatBytes = (bytes: number): string =>
  bytes >= 1_000_000_000
    ? `${(bytes / 1_000_000_000).toFixed(1).replace(/\.0$/, "")}GB`
    : bytes >= 1_000_000
      ? `${(bytes / 1_000_000).toFixed(1).replace(/\.0$/, "")}MB`
      : bytes >= 1000
        ? `${Math.round(bytes / 1000)}KB`
        : `${bytes}B`;

// 폴더 경로가 길면 앞쪽을 줄임 (뒤쪽 폴더가 더 구체적)
const DIR_MAX = 36;
export const shortenDir = (dir: string, max: number = DIR_MAX): string => {
  const parts = dir.split("/");
  // 뒤에서부터 이어서 들어가는 만큼만 (중간을 건너뛰지 않음)
  const kept = parts.reduceRight<{ readonly parts: readonly string[]; readonly full: boolean }>(
    (acc, part) =>
      acc.full
        ? acc
        : acc.parts.length === 0 || [part, ...acc.parts].join("/").length <= max - 2
          ? { parts: [part, ...acc.parts], full: false }
          : { parts: acc.parts, full: true },
    { parts: [], full: false },
  ).parts;
  return kept.length === parts.length ? dir : `…/${kept.join("/")}`;
};

const fileNameOf = (path: string): string => path.split("/").at(-1) ?? path;
const dirOf = (path: string): string => path.split("/").slice(0, -1).join("/");
const extensionLabel = (name: string): string =>
  name.includes(".") ? (name.split(".").at(-1)?.toUpperCase() ?? "파일") : "파일";

// 카드 두 줄: 이름 · 종류별 요약 ("모델에게 무엇이 얼마나 가는지")
export type AttachmentMeta = { readonly title: string; readonly detail: string };

/**
 * 첨부 카드 문구 (입력창·보낸 메시지 공통)
 * @returns title - 파일 이름, detail - 폴더·줄 범위·크기·거부 이유
 */
export const attachmentMeta = (attachment: Attachment | SentAttachment): AttachmentMeta => {
  switch (attachment.kind) {
    case "image":
      return {
        title: attachment.name,
        detail: [
          attachment.name.includes(".")
            ? extensionLabel(attachment.name)
            : (attachment.mediaType.split("/").at(-1)?.toUpperCase() ?? "이미지"),
          formatBytes(attachment.size),
          ...(attachment.thumbnail ? [`${attachment.thumbnail.width}×${attachment.thumbnail.height}`] : []),
        ].join(" · "),
      };
    case "project": {
      // 폴더 참조(@src/components/, 목업 03-09b): 끝 / 를 떼고 이름, 둘째 줄에 "폴더 · 위치"
      const folder = attachment.path.endsWith("/");
      const path = folder ? attachment.path.slice(0, -1) : attachment.path;
      const where = dirOf(path) ? shortenDir(dirOf(path)) : "프로젝트 루트";
      return {
        title: fileNameOf(path),
        detail: attachment.id === ACTIVE_FILE_ID ? "보고 있는 파일" : folder ? `폴더 · ${where}` : where,
      };
    }
    case "selection": {
      const lines = attachment.endLine - attachment.startLine + 1;
      const range =
        lines === 1 ? `${attachment.startLine}줄` : `${attachment.startLine}–${attachment.endLine}줄 · ${lines}줄`;
      return {
        title: fileNameOf(attachment.path),
        detail: attachment.text === null ? `${attachment.startLine}–${attachment.endLine}줄 · 위치만 보냄` : range,
      };
    }
    case "file":
      return {
        title: attachment.name,
        detail: `${extensionLabel(attachment.name)} · ${formatBytes(attachment.size)} · 프로젝트 밖`,
      };
    case "pasted":
      return {
        title: attachment.name,
        detail:
          attachment.source === "diagnostic"
            ? "문제 패널에서"
            : attachment.source === "terminal"
              ? attachment.truncated
                ? `터미널에서 · 앞뒤 ${TERMINAL_KEEP_LINES.toLocaleString("en-US")}줄씩만 보냄`
                : "터미널에서"
              : attachment.source === "gitHook"
                ? "Git 패널에서 · 커밋 실패"
                : `붙여넣은 텍스트 · ${lineCountOf(attachment.text)}줄`,
      };
    case "rejected":
      return { title: attachment.name, detail: attachment.reason };
    case "uiTarget": {
      const note = attachment.target.note.replace(/\s+/g, " ").trim();
      return {
        title: attachment.name,
        detail: note || (attachment.image ? attachmentMeta(attachment.image).detail : "스크린샷 없음"),
      };
    }
  }
};

/**
 * 보낸 메시지용 첨부 (거부는 null, 이미지는 원본 빼고 축소본만)
 */
const sentImageOf = (image: ImageAttachment): SentImage => ({
  kind: "image",
  id: image.id,
  name: image.name,
  mediaType: image.mediaType,
  size: image.size,
  ...(image.thumbnail ? { thumbnail: image.thumbnail } : {}),
});

export const toSentAttachment = (attachment: Attachment): SentAttachment | null =>
  attachment.kind === "rejected"
    ? null
    : attachment.kind === "image"
      ? sentImageOf(attachment)
      : attachment.kind === "uiTarget"
        ? { ...attachment, image: attachment.image ? sentImageOf(attachment.image) : null }
        : attachment;

// 다시 보낼 수 있는 첨부: 메시지 수정 후 재전송용
// 이미지는 원본이 없어 뺌, UI 대상은 글이 이미 요청 전체를 담고 있어 뺌
export const resendable = (attachments: readonly SentAttachment[]): readonly Attachment[] =>
  attachments.flatMap((attachment) =>
    attachment.kind === "image" || attachment.kind === "uiTarget" ? [] : [attachment],
  );

// 같은 대상·같은 메모면 같은 칩 (설계 UI-MODE-CHAT-V2 4장: 메모가 다르면 새 칩)
const uiTargetKey = ({ url, pick, note }: UiTarget): string => {
  const rect = pick.kind === "element" ? pick.element.rect : pick.rect;
  const box = [rect.x, rect.y, rect.width, rect.height].map(Math.round).join(",");
  return `uiTarget:${url}:${pick.kind}:${box}:${note}`;
};

// 같은 첨부인지 가리는 열쇠 (목업 03: 같은 파일을 다시 놓으면 추가하지 않고 기존 칩을 강조)
// 밖의 파일은 올릴 때마다 새 복사본이라 이름·크기로, 이미지는 내용까지 비교
export const attachmentKey = (attachment: Attachment): string =>
  attachment.kind === "project"
    ? `project:${attachment.path}`
    : attachment.kind === "selection"
      ? `selection:${attachment.path}:${attachment.startLine}-${attachment.endLine}`
      : attachment.kind === "image"
        ? `image:${attachment.size}:${attachment.data}` // 이름은 빼고 내용으로 — 붙여넣은 이미지는 순번 이름이 붙음
        : attachment.kind === "file"
          ? `file:${attachment.name}:${attachment.size}`
          : attachment.kind === "pasted"
            ? `pasted:${attachment.source ?? ""}:${attachment.text}`
            : attachment.kind === "uiTarget"
              ? uiTargetKey(attachment.target)
              : `rejected:${attachment.name}:${attachment.reason}`;

/**
 * 첨부 합치기: 이미 있는 것(또는 이번에 두 번 들어온 것)은 빼고, 다시 들어온 기존 첨부의 id를 돌려줌
 * @returns next - 합친 목록, repeated - 강조할 기존 첨부 id
 */
export const mergeAttachments = (
  current: readonly Attachment[],
  added: readonly Attachment[],
): { readonly next: readonly Attachment[]; readonly repeated: readonly string[] } =>
  added.reduce<{ next: readonly Attachment[]; repeated: readonly string[] }>(
    (state, attachment) => {
      const existing = state.next.find((item) => attachmentKey(item) === attachmentKey(attachment));
      return existing
        ? {
            next: state.next,
            repeated: state.repeated.includes(existing.id) ? state.repeated : [...state.repeated, existing.id],
          }
        : { next: [...state.next, attachment], repeated: state.repeated };
    },
    { next: current, repeated: [] },
  );

// 클립보드가 이미지에 붙이는 이름 (Chromium "image.png", 이름 없음) — 사용자가 고른 이름이 아님
const GENERIC_IMAGE_NAME = /^(image\.(png|jpe?g|gif|webp)|붙여넣은 이미지)$/i;
const PASTED_IMAGE_NAME = /^붙여넣은 이미지 (\d+)\./;
const IMAGE_EXT: Readonly<Record<ImageMediaType, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};

/**
 * 붙여넣은 이미지 이름 (목업 07-04): 이름 없는 클립보드 이미지는 "붙여넣은 이미지 N.png" — 같은 이름 칩이 여럿이면 구분이 안 됨
 * @param current - 이미 있는 첨부 (순번은 그 뒤부터)
 * @param added - 새로 들어온 첨부
 */
export const numberPastedImages = (
  current: readonly Attachment[],
  added: readonly Attachment[],
): readonly Attachment[] => {
  const last = current.reduce((max, item) => Math.max(max, Number(PASTED_IMAGE_NAME.exec(item.name)?.[1] ?? 0)), 0);
  return added.reduce<{ readonly next: readonly Attachment[]; readonly count: number }>(
    (state, item) =>
      item.kind === "image" && GENERIC_IMAGE_NAME.test(item.name)
        ? {
            next: [...state.next, { ...item, name: `붙여넣은 이미지 ${state.count + 1}.${IMAGE_EXT[item.mediaType]}` }],
            count: state.count + 1,
          }
        : { next: [...state.next, item], count: state.count },
    { next: [], count: last },
  ).next;
};
