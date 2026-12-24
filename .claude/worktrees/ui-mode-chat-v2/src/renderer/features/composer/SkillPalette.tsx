import { type SkillEntry, skillSectionOf, splitSkillName, terminalOnlyMatches } from "#shared/domain/skill.mts";
import { Kbd } from "../../components/ui/Kbd.tsx";
import { TriggerMenu } from "../../components/ui/TriggerMenu.tsx";
import { skillHintOf } from "../skill-flow/skill-flow.mts";

export const SKILL_MENU_ID = "skill-palette";

// 한 번에 보여줄 최대 개수 (그 이상은 더 입력해 좁힘)
export const SKILL_MENU_LIMIT = 50;

/**
 * 스킬 팔레트 (SK-01, UX 2): 이름만 있는 1줄 행, 설명은 선택한 항목만 아래 상세 영역에
 * 검색어가 없으면 출처별 섹션, 있으면 관련도 순서를 유지하고 출처는 배지로
 */
export const SkillPalette: React.FC<{
  readonly skills: readonly SkillEntry[];
  readonly query: string;
  readonly activeIndex: number;
  readonly onSelect: (skill: SkillEntry) => void;
  readonly onHover: (index: number) => void;
  // 첫 메시지 전에는 앱 명령만 있음: 나머지는 언제 오는지 아래 한 줄로 (지어내지 않음, P5)
  readonly sessionStarted?: boolean;
}> = ({ skills, query, activeIndex, onSelect, onHover, sessionStarted = true }) => {
  const sectioned = query === "";
  return (
    <TriggerMenu
      id={SKILL_MENU_ID}
      // 스킬만이 아니라 SDK 기본 명령(/compact 등)도 함께 나옴: CLI처럼 "명령"으로
      label="명령"
      query={query}
      activeIndex={activeIndex}
      items={skills.map((skill) => {
        const { namespace, base } = splitSkillName(skill.name);
        const section = skillSectionOf(skill);
        return {
          id: skill.name,
          // 섹션 제목에 네임스페이스가 있으면 이름에서는 뺌
          prefix: sectioned || !namespace ? "/" : `/${namespace}:`,
          label: base,
          // 아는 스킬은 한국어 설명, 모르는 스킬만 원문
          detail: skillHintOf(skill.name) ?? skill.description,
          hint: skill.argumentHint,
          ...(sectioned ? { section } : { badge: section }),
        };
      })}
      onSelect={(index) => {
        const skill = skills[index];
        skill && onSelect(skill);
      }}
      onHover={onHover}
      footer={sessionStarted ? undefined : "다른 명령은 첫 메시지를 보내면 Claude Code에서 불러옵니다."}
    />
  );
};

/**
 * 인자 안내 (SK-02): "/명령 " 뒤 인자를 아직 입력하지 않았을 때
 */
export const SkillArgHint: React.FC<{ readonly hint: string }> = ({ hint }) => (
  <p data-component="SkillArgHint" className="px-2 text-caption text-fg-tertiary">
    인자: <span className="font-mono">{hint}</span>
  </p>
);

/**
 * 맞는 명령이 없을 때 (/ 를 쳤는데 아무것도 안 뜨던 것): 왜 없는지 한 줄 — 팔레트와 같은 자리·모양
 * 기본 명령(/compact 등)은 세션이 시작돼야 Claude Code가 알려 줘서, 첫 메시지 전에는 지어내지 않고 그렇게 알림 (P5)
 */
export const SkillPaletteEmpty: React.FC<{
  readonly query: string;
  readonly sessionStarted: boolean;
  // ⏎를 막는 중 (목업 07-06b): ⏎가 왜 아무 일도 하지 않는지와 글로 보내는 길을 함께
  readonly blocked?: boolean;
}> = ({ query, sessionStarted, blocked = false }) => {
  // 터미널 전용 명령과 맞으면 없는 명령이 아니라 쓰는 곳이 다르다고 (목업 07-05)
  const terminalOnly = terminalOnlyMatches(query);
  return (
    <div
      data-component="SkillPaletteEmpty"
      role="status"
      className="absolute inset-x-0 bottom-full z-20 mb-2 rounded-lg px-4 py-2 text-callout text-fg-secondary popover-solid"
    >
      {terminalOnly.length > 0 ? (
        <span data-component="TerminalOnlyCommands">
          터미널 전용:{" "}
          <span className="font-mono text-fg">
            {terminalOnly
              .slice(0, TERMINAL_ONLY_SHOWN)
              .map((name) => `/${name}`)
              .join(" · ")}
          </span>{" "}
          — 하단 터미널에서 <span className="font-mono">claude</span>를 실행해 입력하세요.
        </span>
      ) : sessionStarted ? (
        `‘/${query}’에 맞는 명령이 없습니다.`
      ) : query === "" ? (
        "명령 목록은 첫 메시지를 보내면 Claude Code에서 불러옵니다."
      ) : (
        `‘/${query}’에 맞는 명령이 아직 없습니다. 기본 명령 목록은 첫 메시지를 보내면 불러옵니다.`
      )}
      {blocked && (
        <span data-component="UnknownCommandHint" className="text-fg-tertiary">
          {" "}
          글로 보내려면 <Kbd accelerator="Escape" />로 닫으세요.
        </span>
      )}
    </div>
  );
};

// 터미널 전용 안내에 보여 줄 최대 개수 (더 치면 좁혀짐)
const TERMINAL_ONLY_SHOWN = 3;
