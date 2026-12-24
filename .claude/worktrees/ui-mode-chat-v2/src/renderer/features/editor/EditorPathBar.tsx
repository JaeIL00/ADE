/**
 * 활성 파일 경로 줄 (VS Code 탐색 경로·Xcode 점프 바 자리): 탭 바로 아래, 프로젝트 루트 기준 전체 경로
 * 다른 폴더의 같은 이름 파일을 가르려고 줄이지 않음 — 좁으면 줄바꿈. 복사할 수 있게 글자 선택 허용
 */
export const EditorPathBar: React.FC<{ readonly path: string; readonly untitled?: boolean }> = ({
  path,
  untitled = false,
}) => (
  <div
    data-component="EditorPathBar"
    aria-label="파일 경로"
    className="flex min-h-bar-sm shrink-0 items-center bg-surface px-inset-panel py-1 text-caption break-all text-fg-secondary select-text"
  >
    {/* 새 파일 탭은 아직 경로가 없음 */}
    {untitled ? "저장하지 않은 새 파일 · ⌘S로 저장할 위치를 고릅니다" : `/${path}`}
  </div>
);
