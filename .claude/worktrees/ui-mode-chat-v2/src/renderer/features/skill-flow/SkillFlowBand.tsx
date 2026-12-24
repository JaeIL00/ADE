import { useMemo, useState } from "react";
import type { SkillEntry } from "#shared/domain/skill.mts";
import { Button } from "../../components/ui/Button.tsx";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "../../components/ui/Menu.tsx";
import { cn } from "../../lib/cn.mts";
import { Icon } from "../../theme/icons.tsx";
import { requestComposerInsert } from "../../stores/composer-focus.mts";
import { useTurnActions } from "../chat/turn-actions.mts";
import { type FlowStageId, MATT_INSTALL_COMMAND, hasMattSkills, shortName, stageMenusOf } from "./skill-flow.mts";

type SkillFlowBandProps = {
  readonly skills: readonly SkillEntry[];
};

/**
 * 작업 흐름 띠: 입력창 바로 위, 단계마다 스킬 메뉴. 고르면 입력창 커서 자리에 "/이름 " (보내기는 사용자가 ⏎)
 * 마지막으로 고른 단계를 강조 (탭 화면이 마운트된 동안만 기억)
 */
export const SkillFlowBand: React.FC<SkillFlowBandProps> = ({ skills }) => {
  const [last, setLast] = useState<FlowStageId | null>(null);
  const runInTerminal = useTurnActions()?.runInTerminal;
  const menus = useMemo(() => stageMenusOf(skills), [skills]);
  const missing = !hasMattSkills(skills);

  return menus.length > 0 || missing ? (
    <section
      data-component="SkillFlowBand"
      aria-label="작업 흐름"
      className="mx-auto flex w-full max-w-(--content-max) flex-wrap items-center gap-1 px-(--inset-content) pb-1 text-caption text-fg-secondary"
    >
      {menus.map((stage) => (
        <Menu key={stage.id}>
          <MenuTrigger
            aria-current={stage.id === last ? "step" : undefined}
            className={cn(
              "flex h-control-sm items-center gap-1 rounded-full px-4 hover:bg-hover data-popup-open:bg-hover",
              stage.id === last && "bg-accent-subtle font-semibold text-fg",
            )}
          >
            {stage.label}
            <Icon concept="dropdown" size={12} />
          </MenuTrigger>
          <MenuContent side="top" align="start">
            {stage.entries.map((entry) => (
              <MenuItem
                key={entry.name}
                // 입력창에 넣는 명령 (DS P5)
                title={`/${entry.name}`}
                className="h-auto py-2"
                onClick={() => {
                  setLast(stage.id);
                  requestComposerInsert(`/${entry.name} `);
                }}
              >
                <span className="block font-medium">{shortName(entry.name)}</span>
                <span className="block text-caption opacity-70">{entry.hint}</span>
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
      ))}
      {missing && runInTerminal && (
        <Button variant="plain" size="sm" className="ml-auto" onClick={() => runInTerminal(MATT_INSTALL_COMMAND)}>
          <Icon concept="terminalCommand" size={12} />
          Matt Pocock 스킬 설치
        </Button>
      )}
    </section>
  ) : null;
};
