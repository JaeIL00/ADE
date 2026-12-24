import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import { cn } from "../../lib/cn.mts";

// 탭 (ARCH 9.3): 하단 패널 탭
// 포커스 영역이면 선택 탭을 액센트 채움으로 (DS 10.3 활성·비활성 선택 규칙)
export const Tabs: React.FC<React.ComponentProps<typeof BaseTabs.Root>> = ({ className, ...props }) => (
  <BaseTabs.Root className={cn("group/tabs", className)} {...props} />
);

// 알약형 탭 바 (DS 5.6): 바와 내용 사이 선 없음(6.2). 바 왼쪽 4 + 알약 안쪽 8 = 글자가 정렬선 A(12)
export const TabsList: React.FC<React.ComponentProps<typeof BaseTabs.List>> = ({ className, ...props }) => (
  <BaseTabs.List className={cn("flex h-bar-md items-center gap-1 px-2", className)} {...props} />
);

// 선택된 탭은 둥근 채움 + 굵기 (색 외에 모양으로도 구분)
export const Tab: React.FC<React.ComponentProps<typeof BaseTabs.Tab>> = ({ className, ...props }) => (
  <BaseTabs.Tab
    className={cn(
      "flex h-control-sm items-center gap-2 rounded-md px-4 text-callout text-fg-secondary transition-colors select-none",
      "hover:bg-hover hover:text-fg data-active:bg-selected-inactive data-active:font-medium data-active:text-fg",
      "group-focus-within/tabs:data-active:bg-accent-subtle",
      "focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent",
      "data-disabled:opacity-40",
      className,
    )}
    {...props}
  />
);

export const TabsPanel: React.FC<React.ComponentProps<typeof BaseTabs.Panel>> = ({ className, ...props }) => (
  // 패널에 포커스 가능한 내용이 없으면 패널이 Tab 정지점 (WAI-ARIA 탭): 키보드 포커스는 안쪽 링으로
  <BaseTabs.Panel
    className={cn(
      "min-h-0 flex-1 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent focus-visible:outline-solid",
      className,
    )}
    {...props}
  />
);
