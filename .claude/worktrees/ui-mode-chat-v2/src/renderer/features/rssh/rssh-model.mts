import type { RsshGroup, RsshHost } from "#shared/domain/rssh.mts";
import { colorVarOf } from "../workspaces/workspace-model.mts";

// 중계 서버 확인 결과: 아직 없음 · LISTEN 포트 · 연결 실패
export type JumpStatus =
  | { readonly kind: "pending" }
  | { readonly kind: "ok"; readonly ports: ReadonlySet<number> }
  | { readonly kind: "error"; readonly message: string };

// 온라인: 중계 서버에서 그 포트가 열려 있음. 그 밖(닫힘·확인 전·중계 서버 실패)은 모두 오프라인
export const isOnline = (host: RsshHost, status: JumpStatus): boolean =>
  status.kind === "ok" && status.ports.has(host.port);

// 그룹 접힘·저장 키 (그룹 없음은 빈 문자열)
export const groupKeyOf = (group: RsshGroup): string => group.name ?? "";

// 이름·메모·포트 부분 일치 (대소문자 무시). 빈 검색어면 그대로
export const filterGroups = (groups: readonly RsshGroup[], query: string): readonly RsshGroup[] => {
  const needle = query.trim().toLowerCase();
  return needle === ""
    ? groups
    : groups
        .map((group) => ({
          ...group,
          hosts: group.hosts.filter((host) =>
            [host.alias, String(host.port)].some((text) => text.toLowerCase().includes(needle)),
          ),
        }))
        .filter((group) => group.hosts.length > 0);
};

/**
 * 그룹 색 (목록의 사각·SSH 창 제목 막대): 이름 있는 그룹은 config 순서로 작업 공간 색 6개를 돌려 씀, 그룹 없음은 회색
 * @param named - 이름 있는 그룹 중 몇 번째인지 (그룹 없음이면 null)
 */
export const groupColorOf = (named: number | null): string =>
  named === null ? "var(--text-tertiary)" : colorVarOf((named % 6) + 1);

// 그룹마다 색 (이름 있는 그룹의 순번으로)
export const groupColors = (groups: readonly RsshGroup[]): ReadonlyMap<string, string> =>
  new Map(
    groups.map((group) => [
      groupKeyOf(group),
      groupColorOf(
        group.name === null ? null : groups.filter((item) => item.name !== null).findIndex((item) => item === group),
      ),
    ]),
  );

// 그룹 이름 검사: 비었거나 이미 있으면 이유 (이름 바꾸기는 자기 이름 허용)
export const groupNameError = (groups: readonly RsshGroup[], name: string, current?: string): string | null => {
  const trimmed = name.trim();
  return trimmed === ""
    ? "그룹 이름을 입력하세요."
    : trimmed !== current && groups.some((group) => group.name === trimmed)
      ? `“${trimmed}” 그룹이 이미 있습니다.`
      : null;
};

export const addGroup = (groups: readonly RsshGroup[], name: string): readonly RsshGroup[] => [
  ...groups,
  { name, hosts: [] },
];

export const renameGroup = (groups: readonly RsshGroup[], from: string, to: string): readonly RsshGroup[] =>
  groups.map((group) => (group.name === from ? { ...group, name: to } : group));

// 항목들을 그룹 끝으로 (그룹 없음은 없으면 맨 앞에 만들고, 비면 뺌)
const moveHosts = (
  groups: readonly RsshGroup[],
  hosts: readonly RsshHost[],
  to: string | null,
): readonly RsshGroup[] => {
  const aliases = new Set(hosts.map((host) => host.alias));
  const base = groups.some((group) => group.name === to) ? groups : [{ name: null, hosts: [] }, ...groups];
  return base
    .map((group) => ({
      ...group,
      hosts: [...group.hosts.filter((host) => !aliases.has(host.alias)), ...(group.name === to ? hosts : [])],
    }))
    .filter((group) => group.name !== null || group.hosts.length > 0);
};

export const moveHost = (groups: readonly RsshGroup[], alias: string, to: string | null): readonly RsshGroup[] => {
  const host = groups.flatMap((group) => group.hosts).find((item) => item.alias === alias);
  return host ? moveHosts(groups, [host], to) : groups;
};

// 그룹 삭제: 항목은 그룹 없음으로 (config·항목은 그대로)
export const deleteGroup = (groups: readonly RsshGroup[], name: string): readonly RsshGroup[] =>
  moveHosts(
    groups.filter((group) => group.name !== name),
    groups.find((group) => group.name === name)?.hosts ?? [],
    null,
  );
