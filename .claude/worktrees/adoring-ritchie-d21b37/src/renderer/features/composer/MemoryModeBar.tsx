import type { MemoryScope } from "#shared/domain/memory.mts";
import { Badge } from "../../components/ui/Badge.tsx";
import { Segmented } from "../../components/ui/Segmented.tsx";
import { Icon } from "../../theme/icons.tsx";

/**
 * # 메모리 모드 머리 (목업 14-11): 칩 "메모리 · CLAUDE.md에 추가" + 저장 위치 — ⏎로 저장, 빈 입력에서 ⌫·Esc로 일반 모드
 */
export const MemoryModeBar: React.FC<{
  readonly scope: MemoryScope;
  readonly onScopeChange: (scope: MemoryScope) => void;
  // 프로젝트 CLAUDE.md가 Git에 추적됨: 저장하면 변경으로 보이고 커밋하면 팀과 공유 (목업 14-11 "Git에 포함")
  readonly projectTracked?: boolean;
}> = ({ scope, onScopeChange, projectTracked = false }) => (
  <div data-component="MemoryModeBar" className="flex flex-wrap items-center gap-2 text-caption">
    <span className="flex h-control-sm items-center gap-1 rounded-full bg-info-subtle px-2 font-medium text-info">
      <Icon concept="memory" size={12} />
      메모리 · CLAUDE.md에 추가
    </span>
    <Segmented
      label="메모리 저장 위치"
      value={scope}
      onValueChange={onScopeChange}
      options={[
        { value: "project", label: "프로젝트" },
        { value: "user", label: "사용자" },
      ]}
    />
    <span className="text-fg-tertiary">
      {scope === "project" ? "./CLAUDE.md" : "~/.claude/CLAUDE.md · 모든 프로젝트"}
    </span>
    {/* 권한 규칙 시트의 "Git 추적"과 같은 경고 배지 — 팀 설정을 바꾼다는 것을 저장 전에 */}
    {scope === "project" && projectTracked && (
      <Badge tone="warning" title="저장하면 Git 변경으로 보이고, 커밋하면 팀과 공유됩니다">
        <Icon concept="git" size={12} />
        Git에 포함
      </Badge>
    )}
  </div>
);
