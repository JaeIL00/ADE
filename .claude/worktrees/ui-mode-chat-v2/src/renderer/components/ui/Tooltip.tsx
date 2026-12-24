import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import type { ShortcutId } from "#shared/shortcuts.mts";
import { Kbd } from "./Kbd.tsx";

// 앱 전체 지연 그룹: 한 번 뜬 뒤 옆 버튼으로 옮기면 바로 표시
export const TooltipProvider: React.FC<{ readonly children: React.ReactNode }> = ({ children }) => (
  <BaseTooltip.Provider delay={500} closeDelay={0}>
    {children}
  </BaseTooltip.Provider>
);

type TooltipProps = {
  readonly label: string;
  readonly shortcut?: ShortcutId;
  // 트리거가 될 요소 (Base UI render prop으로 합성, 래퍼 요소를 만들지 않음)
  readonly children: React.ReactElement<Record<string, unknown>>;
};

// 툴팁: 아이콘만 있는 버튼은 필수 (DS 9.1 원칙 4), 단축키 키캡 포함
export const Tooltip: React.FC<TooltipProps> = ({ label, shortcut, children }) => (
  <BaseTooltip.Root>
    <BaseTooltip.Trigger render={children} />
    <BaseTooltip.Portal>
      <BaseTooltip.Positioner sideOffset={8}>
        {/* 22px 알약: 가로 8 · 세로 4, 안쪽 키캡은 동심원 8 − 4 = 4 (DS 6.1) */}
        <BaseTooltip.Popup className="flex items-center gap-2 rounded-md px-4 py-2 text-caption text-fg glass-l3-sm">
          {label}
          {shortcut && <Kbd shortcut={shortcut} />}
        </BaseTooltip.Popup>
      </BaseTooltip.Positioner>
    </BaseTooltip.Portal>
  </BaseTooltip.Root>
);
