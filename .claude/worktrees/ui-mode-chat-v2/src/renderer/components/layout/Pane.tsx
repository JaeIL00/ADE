import { cn } from "../../lib/cn.mts";

type PaneProps = {
  readonly children: React.ReactNode;
  readonly className?: string;
  readonly label?: string;
};

// 떠 있는 L2 패널 (DS 6.3): 불투명 표면 + 패널 반경 + 가장자리 링·그림자, 내용은 안에서 스크롤
export const Pane: React.FC<PaneProps> = ({ children, className, label }) => (
  <section
    aria-label={label}
    className={cn(
      "flex size-full min-h-0 min-w-0 flex-col overflow-hidden rounded-pane pane-edge surface-l2",
      className,
    )}
  >
    {children}
  </section>
);
