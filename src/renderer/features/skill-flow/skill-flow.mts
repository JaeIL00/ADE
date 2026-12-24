import type { SkillEntry } from "#shared/domain/skill.mts";

// Matt Pocock 스킬 플러그인 (claude-plugins-official), 스킬 이름 앞에 붙는 접두사
export const MATT_PLUGIN = "mattpocock-skills";
export const MATT_INSTALL_COMMAND = `claude plugin install ${MATT_PLUGIN}@claude-plugins-official`;

export type FlowStageId = "ideate" | "spec" | "build" | "review" | "ship" | "etc";

// 메뉴 항목: 플러그인 접두사까지 붙은 이름 + 무엇을 하는지 한 줄 (원문 설명은 영어라 고를 때 알기 어려움)
export type FlowSkill = { readonly name: string; readonly hint: string };

export type FlowStage = {
  readonly id: FlowStageId;
  readonly label: string;
  readonly skills: readonly FlowSkill[];
};

const matt = (skills: readonly (readonly [string, string])[]): readonly FlowSkill[] =>
  skills.map(([name, hint]) => ({ name: `${MATT_PLUGIN}:${name}`, hint }));

// 작업 흐름 순서. shortcut: 플러그인 설치만 인식 — npx로 접두사 없이 깐 스킬도 쓰게 되면 이름 비교를 넓힘
export const FLOW_STAGES: readonly FlowStage[] = [
  {
    id: "ideate",
    label: "구상",
    skills: matt([
      ["grill-me", "계획·설계를 질문 공세로 다듬기"],
      ["grilling", "아이디어·결정의 빈틈을 끝까지 따져 묻기"],
      ["grill-with-docs", "질문으로 설계를 다듬으며 ADR·용어집까지 작성"],
      ["prototype", "설계 질문에 답할 버리는 시제품 만들기"],
      ["research", "공식 자료로 조사해 저장소에 마크다운으로 정리"],
    ]),
  },
  {
    id: "spec",
    label: "명세",
    skills: matt([
      ["to-spec", "지금까지 나눈 대화를 명세로 정리해 이슈에 올리기"],
      ["to-tickets", "계획을 선후 관계가 있는 작은 티켓으로 쪼개기"],
      ["wayfinder", "한 세션에 안 끝날 큰 작업을 결정 티켓 지도로 계획"],
      ["domain-modeling", "도메인 용어(GLOSSARY)·결정 기록(ADR) 정리"],
    ]),
  },
  {
    id: "build",
    label: "구현",
    skills: matt([
      ["implement", "명세·티켓대로 구현"],
      ["implement-spec", "/to-spec·/to-tickets 결과를 코드로 옮기기"],
      ["tdd", "테스트 먼저 쓰고 구현 (레드-그린-리팩터)"],
      ["diagnosing-bugs", "어려운 버그·성능 저하의 원인 진단"],
      ["codebase-design", "모듈 경계·인터페이스 설계"],
    ]),
  },
  {
    id: "review",
    label: "리뷰",
    skills: [
      ...matt([
        ["code-review", "코딩 규칙·명세 두 기준으로 변경 리뷰"],
        ["improve-codebase-architecture", "구조 개선 지점을 찾아 HTML 보고서로"],
      ]),
      { name: "ponytail:ponytail-review", hint: "변경이 맞는지·안전한지·꼭 필요한지 리뷰" },
      { name: "ponytail:ponytail-audit", hint: "저장소 전체 품질 감사 (코드는 안 바꿈)" },
    ],
  },
  {
    id: "ship",
    label: "마무리",
    skills: matt([
      ["pr", "PR 본문 쓰기"],
      ["handoff", "다른 에이전트가 이어받을 인계 문서 만들기"],
      ["retro", "이번 작업 회고"],
    ]),
  },
  {
    id: "etc",
    label: "기타",
    skills: matt([
      ["ask-matt", "지금 상황에 맞는 스킬 추천받기"],
      ["triage", "이슈·외부 PR 분류하고 작업 지시서 쓰기"],
      ["teach", "새 개념·기술을 이 작업 공간에서 배우기"],
      ["to-questionnaire", "혼자 못 정하는 결정을 남에게 물을 질문지로"],
      ["wait-what", "방금 설명이 이해 안 될 때 다시 설명받기"],
      ["wizard", "사람만 할 수 있는 단계(계정·비밀값 등) 안내 스크립트"],
      ["writing-for-agents", "스킬·CLAUDE.md 같은 에이전트용 문서 쓰기"],
      ["setup-matt-pocock-skills", "처음 한 번: 이 저장소에 스킬 설정"],
    ]),
  },
];

export type FlowMenuEntry = SkillEntry & { readonly hint: string };

/**
 * 설치된 스킬만 남긴 단계 메뉴 (비는 단계는 뺌)
 * @param installed - skills.list 결과
 * @returns 단계별 설치된 스킬
 */
export const stageMenusOf = (
  installed: readonly SkillEntry[],
): readonly (FlowStage & { readonly entries: readonly FlowMenuEntry[] })[] => {
  const byName = new Map(installed.map((entry) => [entry.name, entry]));
  return FLOW_STAGES.map((stage) => ({
    ...stage,
    entries: stage.skills.flatMap((skill) => {
      const entry = byName.get(skill.name);
      return entry ? [{ ...entry, hint: skill.hint }] : [];
    }),
  })).filter((stage) => stage.entries.length > 0);
};

const SKILL_HINTS: ReadonlyMap<string, string> = new Map([
  ...FLOW_STAGES.flatMap((stage) => stage.skills.map((skill) => [skill.name, skill.hint] as const)),
]);

/**
 * 스킬의 한국어 한 줄 설명 (원문 설명은 영어라 사용자에게 도움이 안 됨)
 * @returns 모르는 스킬이면 null
 */
export const skillHintOf = (name: string): string | null => SKILL_HINTS.get(name) ?? null;

// 메뉴에 보일 짧은 이름 (접두사 뺌)
export const shortName = (name: string): string => name.split(":").at(-1) ?? name;

export const hasMattSkills = (installed: readonly SkillEntry[]): boolean =>
  installed.some((entry) => entry.name.startsWith(`${MATT_PLUGIN}:`));
