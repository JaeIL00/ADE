// 드래그 고스트 모양 (목업 03 DragGhost): 행 모양 요약 — 아이콘 + 이름, 그림자
const GHOST_CLASS =
  "fixed flex h-tree-row items-center gap-2 rounded-md bg-surface-raised px-2 text-tree text-fg elevation-md";

// 커서 오른쪽 아래로 띄우는 거리 (목업 03: 12px)
const GHOST_OFFSET = 12;

/**
 * 트리 행을 끌 때 기본 스냅숏(사이드 패널 폭 전체·선택 배경까지) 대신 작은 고스트를 씀
 * 고스트는 화면 밖에 잠깐 그렸다가 브라우저가 찍은 뒤 다음 프레임에 지움
 * @param name - 고스트에 보일 이름
 */
export const showDragGhost = (event: React.DragEvent, name: string): void => {
  const ghost = document.createElement("div");
  ghost.dataset["component"] = "DragGhost";
  ghost.className = GHOST_CLASS;
  ghost.style.left = "-10000px";
  ghost.style.top = "0";
  const icon = event.currentTarget.querySelector("img")?.cloneNode(true);
  icon && ghost.append(icon);
  const label = document.createElement("span");
  label.textContent = name;
  ghost.append(label);
  document.body.append(ghost);
  event.dataTransfer.setDragImage(ghost, -GHOST_OFFSET, -GHOST_OFFSET);
  requestAnimationFrame(() => ghost.remove());
};
