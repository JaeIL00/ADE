import { useEffect, useState } from "react";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { Tab, Tabs, TabsList, TabsPanel } from "../../components/ui/Tabs.tsx";
import { cn } from "../../lib/cn.mts";
import { type BottomTab, useLayoutStore } from "../../stores/layout.mts";

import { BottomBarSlotContext } from "./bottom-bar-slot.mts";
import { JobsCount } from "./JobsTab.tsx";

type BottomPanelProps = {
  readonly terminal: React.ReactNode;
  readonly problems: React.ReactNode;
  // 백그라운드 작업 탭 (M3-06)
  readonly jobs?: React.ReactNode;
};

// 패널 탭 + 터미널 세션 탭 2개가 한 줄에 들어가는 폭 (px): 이보다 좁으면(터미널 사이드 열) 세션 탭을 자기 줄로
const INLINE_SESSION_TABS_MIN = 520;

// 요소가 주어진 폭보다 좁은지 (크기 변화를 따라감)
const useNarrowerThan = (element: HTMLElement | null, width: number): boolean => {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => entry && setNarrow(entry.contentRect.width < width));
    element && observer.observe(element);
    return () => observer.disconnect();
  }, [element, width]);
  return narrow;
};

// 하단 패널 (목업 BottomPanel): 터미널 · 문제 탭. 터미널은 탭을 바꿔도 마운트 유지, 선택 탭은 레이아웃 스토어(⌘⇧U)
export const BottomPanel: React.FC<BottomPanelProps> = ({ terminal, problems, jobs }) => {
  const tab = useLayoutStore((state) => state.bottomTab);
  const dispatch = useLayoutStore((state) => state.dispatch);
  const maximized = useLayoutStore((state) => state.bottomMaximized);
  // 터미널 세션 탭이 들어올 자리 (콜백 ref로 받아 하위에 전달)
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const narrow = useNarrowerThan(bar, INLINE_SESSION_TABS_MIN);
  return (
    <BottomBarSlotContext.Provider value={narrow ? null : slot}>
      <Tabs
        data-component="BottomPanel"
        value={tab}
        onValueChange={(value: BottomTab) => dispatch({ type: "bottomTab", tab: value })}
        className="flex min-h-0 flex-1 flex-col"
      >
        {/* 탭 바 한 줄: 왼쪽 패널 탭, 오른쪽 터미널 세션 탭(터미널 탭일 때만). 탭 목록을 중첩하지 않게 형제로 둠 */}
        {/* 빈 자리를 두 번 누르면 최대화 토글 (목업 09-04, 창 제목 표시줄 관례) */}
        <div
          ref={setBar}
          className="flex h-bar-md shrink-0 items-center gap-2 pr-2"
          // 탭·버튼(터미널 세션 탭 이름 바꾸기 두 번 클릭 등)이 아닌 빈 자리만
          onDoubleClick={(event) =>
            event.target instanceof Element &&
            !event.target.closest("[role=tab], button, input") &&
            dispatch({ type: "toggleBottomMaximize" })
          }
        >
          <TabsList className="shrink-0">
            <Tab value="terminal">터미널</Tab>
            <Tab value="problems">문제</Tab>
            {jobs && (
              <Tab value="jobs">
                작업
                <JobsCount />
              </Tab>
            )}
          </TabsList>
          <div ref={setSlot} className={cn("flex min-w-0 flex-1", (tab !== "terminal" || narrow) && "hidden")} />
          {(tab !== "terminal" || narrow) && <span className="flex-1" />}
          <IconButton
            icon={maximized ? "panelRestore" : "panelMaximize"}
            label={maximized ? "패널 복원" : "패널 최대화"}
            onClick={() => dispatch({ type: "toggleBottomMaximize" })}
          />
        </div>
        <TabsPanel value="terminal" keepMounted className="flex min-h-0 flex-1 flex-col">
          {terminal}
        </TabsPanel>
        <TabsPanel value="problems" className="flex min-h-0 flex-1 flex-col">
          {problems}
        </TabsPanel>
        {jobs && (
          <TabsPanel value="jobs" className="flex min-h-0 flex-1 flex-col">
            {jobs}
          </TabsPanel>
        )}
      </Tabs>
    </BottomBarSlotContext.Provider>
  );
};
