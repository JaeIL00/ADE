import { type DraggedItem, TREE_DRAG_TYPE, draggedItemsOf } from "../explorer/drag-type.mts";
import { useState } from "react";
import { cn } from "../../lib/cn.mts";
import { Icon, type IconConcept } from "../../theme/icons.tsx";

// 파일을 끌고 있는지 (텍스트 드래그 제외): OS 파일 또는 탐색기 행 (FM-07)
const hasFiles = (event: React.DragEvent): boolean =>
  event.dataTransfer.types.includes("Files") || event.dataTransfer.types.includes(TREE_DRAG_TYPE);

// 화면별 이름 (테스트·감사 선택자): 채팅 패널이 기본
type DropNames = { readonly zone: string; readonly overlay: string; readonly label: string };
const CHAT_DROP_NAMES: DropNames = { zone: "DropZone", overlay: "DropOverlay", label: "DropLabel" };

/**
 * 드롭 영역 (DS 11.8): 파일을 끌면 accent-subtle 오버레이 + 무엇이 될지 ("놓아서 첨부" · 에디터는 "놓아서 열기")
 */
export const DropZone: React.FC<{
  readonly onFiles: (files: readonly File[]) => void;
  // 탐색기에서 끈 프로젝트 항목 (여럿 고른 채 끌면 모두, NB) — 이전엔 OS 파일만 받아 탐색기에서 끌어 놓아도 아무 일도 없었음
  readonly onProjectItems?: (items: readonly DraggedItem[]) => void;
  readonly disabled?: boolean;
  // 받을 드래그 (기본: OS 파일·탐색기 행)
  readonly accepts?: (event: React.DragEvent) => boolean;
  readonly label?: string;
  readonly icon?: IconConcept;
  readonly names?: DropNames;
  readonly children: React.ReactNode;
}> = ({
  onFiles,
  onProjectItems,
  disabled = false,
  accepts = hasFiles,
  label = "놓아서 첨부",
  icon = "attach",
  names = CHAT_DROP_NAMES,
  children,
}) => {
  // 자식 요소 사이를 지날 때 enter/leave가 반복되므로 깊이로 셈
  const [depth, setDepth] = useState(0);
  const active = depth > 0 && !disabled;
  return (
    <div
      data-component={names.zone}
      className="relative flex min-h-0 flex-1 flex-col"
      onDragEnter={(event) => accepts(event) && setDepth((current) => current + 1)}
      onDragLeave={(event) => accepts(event) && setDepth((current) => Math.max(0, current - 1))}
      onDragOver={(event) => {
        // 첨부·열기는 복사 표시 (macOS 초록 +, 목업 03) — 탐색기 행은 copyMove를 허용
        accepts(event) && event.preventDefault();
        accepts(event) && (event.dataTransfer.dropEffect = "copy");
      }}
      onDrop={(event) => {
        // 받지 않는 드래그(에디터 안 글 끌기 등)는 그대로 둠
        const accepted = accepts(event);
        accepted && event.preventDefault();
        setDepth(0);
        // 받지 않는 드래그면 아래 처리도 하지 않음
        const files = accepted ? Array.from(event.dataTransfer.files) : [];
        const items = accepted ? draggedItemsOf(event.dataTransfer) : [];
        !disabled && files.length > 0 && onFiles(files);
        !disabled && files.length === 0 && items.length > 0 && onProjectItems?.(items);
      }}
    >
      {children}
      <div
        data-component={names.overlay}
        aria-hidden={!active}
        className={cn(
          "pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-2 rounded-lg",
          "border-2 border-dashed border-accent bg-accent-subtle text-headline text-accent transition-opacity duration-(--duration-fast)",
          active ? "opacity-100" : "opacity-0",
        )}
      >
        {/* 오버레이는 반투명이라 아래 글(빈 대화 안내 등)과 겹쳐 읽히지 않았음 → 불투명 캡슐에 */}
        <span
          data-component={names.label}
          className="flex items-center gap-2 rounded-full bg-surface-raised px-4 py-2 elevation-md"
        >
          <Icon concept={icon} size={16} />
          {label}
        </span>
      </div>
    </div>
  );
};
