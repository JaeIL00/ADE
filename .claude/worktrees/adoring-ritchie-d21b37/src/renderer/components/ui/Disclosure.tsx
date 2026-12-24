import { Collapsible as BaseCollapsible } from "@base-ui/react/collapsible";
import { cn } from "../../lib/cn.mts";
import { Icon } from "../../theme/icons.tsx";

type DisclosureProps = {
  // 머리글 (도구 카드 한 줄, "Staged 3" 등)
  readonly summary: React.ReactNode;
  // 머리글 오른쪽 동작 (트리거 밖: 버튼 중첩 방지, 접혀 있어도 보임)
  readonly actions?: React.ReactNode;
  readonly children: React.ReactNode;
  readonly defaultOpen?: boolean;
  readonly open?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  readonly className?: string;
  // 머리글 버튼 클래스 (패널 목록 섹션처럼 정렬선에 맞출 때)
  readonly triggerClassName?: string;
};

/**
 * 펼침 영역 (ARCH 9.3): 도구 카드·Thinking·작업 목록·Git 섹션
 * 열림 표시는 같은 chevron의 회전으로 (DS 9.1 원칙 5: 다른 아이콘으로 바꾸지 않음)
 */
export const Disclosure: React.FC<DisclosureProps> = ({
  summary,
  actions,
  children,
  className,
  triggerClassName,
  ...rootProps
}) => (
  <BaseCollapsible.Root className={cn("flex flex-col", className)} {...rootProps}>
    <div className="flex items-center gap-1">
      <BaseCollapsible.Trigger
        className={cn(
          "group flex h-control-sm min-w-0 flex-1 items-center gap-2 rounded-md px-1 text-left text-callout text-fg select-none",
          "hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
          "data-disabled:opacity-40",
          triggerClassName,
        )}
      >
        <Icon
          concept="expand"
          size={12}
          className="text-fg-secondary transition-transform duration-(--duration-fast) ease-standard group-data-panel-open:rotate-90"
        />
        {summary}
      </BaseCollapsible.Trigger>
      {actions}
    </div>
    <BaseCollapsible.Panel
      className={cn(
        "h-(--collapsible-panel-height) overflow-hidden transition-all duration-(--duration-fast) ease-standard",
        "data-ending-style:h-0 data-starting-style:h-0",
      )}
    >
      {children}
    </BaseCollapsible.Panel>
  </BaseCollapsible.Root>
);
