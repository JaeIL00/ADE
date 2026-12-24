import { useCallback, useState } from "react";
import { failureMessage } from "../../lib/error-text.mts";
import {
  type Attachment,
  type CodeSelection,
  classifyAttachment,
  mergeAttachments,
  numberPastedImages,
  pastedAttachment,
  selectionAttachment,
} from "#shared/domain/attachment.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { withThumbnail } from "./image-thumbnail.mts";
import { flashAttachments } from "../../stores/attachment-flash.mts";

// 경로 없는 붙여넣기 이미지(스크린샷)를 base64로
const readBase64 = (file: File): Promise<string> =>
  file
    .arrayBuffer()
    .then((buffer) => btoa(Array.from(new Uint8Array(buffer), (byte) => String.fromCharCode(byte)).join("")));

// 경로 없는 파일: 이미지만 받음 (그 밖은 거부)
const fromBytes = async (file: File): Promise<Attachment> => {
  const id = crypto.randomUUID();
  const name = file.name || "붙여넣은 이미지";
  const kind = classifyAttachment({ name, size: file.size, mime: file.type, projectPath: null });
  return kind.kind === "image"
    ? { kind: "image", id, name, mediaType: kind.mediaType, size: file.size, data: await readBase64(file) }
    : { kind: "rejected", id, name, reason: kind.kind === "rejected" ? kind.reason : "경로를 알 수 없는 파일입니다." };
};

/**
 * 입력창 첨부 목록 (M3-04, UP-01·05): 드롭·붙여넣기·클립 버튼
 * 경로가 있는 파일은 Main이 분류·복사, 경로 없는 이미지는 여기서 base64
 */
export const useAttachments = (root: string | null, onError: (message: string) => void) => {
  const [attachments, setAttachments] = useState<readonly Attachment[]>([]);
  // 합치기: 이미 있는 첨부는 다시 넣지 않고 기존 칩을 강조 (목업 03 — 같은 파일이 두 번이면 맥락만 차지)
  const merge = useCallback((added: readonly Attachment[]): void => {
    setAttachments((current) => {
      const { next, repeated } = mergeAttachments(current, added);
      // 상태 갱신 함수 안에서 다른 스토어를 바꾸지 않게 다음 틱에
      queueMicrotask(() => flashAttachments(repeated));
      // 새로 붙은 것만 순번 이름 (목업 07-04)
      return [...current, ...numberPastedImages(current, next.slice(current.length))];
    });
  }, []);
  // 이미지는 축소본을 만든 뒤 추가
  const append = useCallback(
    async (added: readonly Attachment[]): Promise<void> => merge(await Promise.all(added.map(withThumbnail))),
    [merge],
  );

  const addFiles = useCallback(
    async (files: readonly File[]): Promise<void> => {
      const withPath = files.map((file) => ({ file, path: hasAdeBridge() ? window.ade.getPathForFile(file) : "" }));
      const paths = withPath.flatMap((entry) => (entry.path ? [entry.path] : []));
      const bytes = await Promise.all(withPath.filter((entry) => !entry.path).map((entry) => fromBytes(entry.file)));
      const prepared = paths.length > 0 ? await window.ade.invoke("attachments.prepare", { paths, root }) : null;
      prepared && !prepared.ok && onError(failureMessage("첨부하지 못했습니다.", prepared.error));
      await append([...(prepared?.ok ? prepared.value : []), ...bytes]);
    },
    [append, onError, root],
  );

  // 절대 경로로 첨부 (탐색기 "채팅에 첨부"·끌어 놓기): 파일 선택·드롭과 같은 준비 (프로젝트 안은 @경로, 이미지는 내용)
  const addPaths = useCallback(
    async (paths: readonly string[]): Promise<void> => {
      const prepared = hasAdeBridge()
        ? await window.ade.invoke("attachments.prepare", { paths: [...paths], root })
        : null;
      prepared && !prepared.ok && onError(failureMessage("첨부하지 못했습니다.", prepared.error));
      prepared?.ok && (await append(prepared.value));
    },
    [append, onError, root],
  );

  const pick = useCallback(async (): Promise<void> => {
    const result = hasAdeBridge() ? await window.ade.invoke("attachments.pick", { root }) : null;
    result && !result.ok && onError(failureMessage("첨부하지 못했습니다.", result.error));
    result?.ok && (await append(result.value));
  }, [append, onError, root]);

  const remove = useCallback(
    (id: string) => setAttachments((current) => current.filter((attachment) => attachment.id !== id)),
    [],
  );
  const clear = useCallback(() => setAttachments([]), []);

  // 에디터 선택 영역 (백로그 3): 같은 범위를 또 추가하면 기존 칩 강조
  const addSelection = useCallback(
    (selection: CodeSelection) => merge([selectionAttachment(selection, crypto.randomUUID())]),
    [merge],
  );

  // 큰 붙여넣기 → 텍스트 첨부
  const addPasted = useCallback((text: string) => merge([pastedAttachment(text, crypto.randomUUID())]), [merge]);

  // 이미 만든 첨부 추가 (진단·터미널 출력 등 — 같은 것이면 기존 칩 강조)
  const addAttachment = useCallback((attachment: Attachment) => merge([attachment]), [merge]);

  return { attachments, addFiles, addPaths, pick, remove, clear, addSelection, addPasted, addAttachment };
};
