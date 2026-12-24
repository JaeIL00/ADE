// 리버스 SSH (목업 19): ~/.ssh/config의 ProxyJump + Port 항목을 그룹으로 읽고, 중계 서버 LISTEN 포트로 온라인 판정

// 기기 항목 (ProxyJump 경유 localhost:포트)
export type RsshHost = {
  // ssh 대상 이름 (config의 Host 그대로, 창 제목·ssh 명령에 씀)
  readonly alias: string;
  // 이름 끝 괄호 메모를 뺀 표시 이름 ("evo-c005-c2164(재형대리님)" → "evo-c005-c2164")
  readonly name: string;
  readonly memo: string | null;
  readonly user: string | null;
  readonly port: number;
  readonly jump: string;
};

// 그룹 없음은 name null (첫 구분선 앞 항목)
export type RsshGroup = { readonly name: string | null; readonly hosts: readonly RsshHost[] };

// 중계 서버 표시용 주소 ("rssh.user@proxy.example.com:27779")
export type RsshJump = { readonly name: string; readonly address: string };

export type RsshConfig = { readonly groups: readonly RsshGroup[]; readonly jumps: readonly RsshJump[] };

// 목록 응답: config + 지금 창이 열린 Host 이름
export type RsshList = RsshConfig & { readonly open: readonly string[] };

type Block = { readonly alias: string; readonly props: Readonly<Record<string, string>> };
// 구분선 Host ("------KT-evo-------")는 그룹 시작
type Entry = Block | { readonly group: string };

// 그룹 구분선 Host 이름: 양끝 대시 2개 이상
const SEPARATOR = /^-{2,}(.+?)-{2,}$/;
const MEMO = /^(.+?)\((.+)\)$/;
const KNOWN = ["hostname", "user", "port", "proxyjump"];

// "Key Value" 또는 "Key=Value" (키는 대소문자 무시, 값의 따옴표 제거)
const keyValue = (line: string): readonly [string, string] | null => {
  const [, key, value] = /^(\S+?)\s*(?:=|\s)\s*(.+)$/.exec(line) ?? [];
  return key && value ? [key.toLowerCase(), value.trim().replace(/^"(.*)"$/, "$1")] : null;
};

// config 줄 → Host 블록·구분선 차례 (주석·빈 줄·Match 블록 무시)
// shortcut: Include는 따라가지 않음, 리버스 항목을 다른 파일로 나누면 그때 지원
const entriesOf = (text: string): readonly Entry[] =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map(keyValue)
    .filter((pair) => pair !== null)
    .reduce<{ readonly entries: readonly Entry[]; readonly inMatch: boolean }>(
      ({ entries, inMatch }, [key, value]) => {
        // 여러 이름(Host a b)이면 첫 이름, 와일드카드 패턴은 접속 대상이 아님
        const alias = value.split(/\s+/)[0] ?? "";
        const separator = key === "host" ? SEPARATOR.exec(alias)?.[1] : undefined;
        const last = entries.at(-1);
        return key === "match"
          ? { entries, inMatch: true }
          : key === "host" && separator
            ? { entries: [...entries, { group: separator }], inMatch: false }
            : key === "host"
              ? { entries: /[*?!]/.test(alias) ? entries : [...entries, { alias, props: {} }], inMatch: false }
              : !inMatch && last && "alias" in last && KNOWN.includes(key) && !(key in last.props)
                ? // ssh처럼 처음 나온 값이 이김
                  { entries: [...entries.slice(0, -1), { ...last, props: { ...last.props, [key]: value } }], inMatch }
                : { entries, inMatch };
      },
      { entries: [], inMatch: false },
    ).entries;

const hostOf = ({ alias, props }: Block): RsshHost | null => {
  const port = Number(props["port"]);
  const memo = MEMO.exec(alias);
  return props["proxyjump"] && Number.isInteger(port) && port > 0
    ? {
        alias,
        name: memo?.[1] ?? alias,
        memo: memo?.[2] ?? null,
        user: props["user"] ?? null,
        port,
        jump: props["proxyjump"],
      }
    : null;
};

const addressOf = (name: string, blocks: readonly Block[]): string => {
  const props = blocks.find((block) => block.alias === name)?.props ?? {};
  const host = props["hostname"] ?? name;
  return `${props["user"] ? `${props["user"]}@` : ""}${host}${props["port"] ? `:${props["port"]}` : ""}`;
};

/**
 * ~/.ssh/config → 리버스 SSH 그룹·중계 서버
 * @returns 기기가 없는 그룹은 뺌, 순서는 config 그대로
 */
export const parseRsshConfig = (text: string): RsshConfig => {
  const entries = entriesOf(text);
  const blocks = entries.filter((entry): entry is Block => "alias" in entry);
  const groups = entries
    .reduce<readonly RsshGroup[]>((acc, entry) => {
      const host = "alias" in entry ? hostOf(entry) : null;
      const last = acc.at(-1) ?? { name: null, hosts: [] };
      return "group" in entry
        ? [...acc, { name: entry.group, hosts: [] }]
        : host
          ? [...acc.slice(0, -1), { ...last, hosts: [...last.hosts, host] }]
          : acc;
    }, [])
    .filter((group) => group.hosts.length > 0);
  const jumps = [...new Set(groups.flatMap((group) => group.hosts.map((host) => host.jump)))].map((name) => ({
    name,
    address: addressOf(name, blocks),
  }));
  return { groups, jumps };
};

// 패널에서 정한 그룹 (앱 설정 rssh): 그룹 순서(빈 그룹 포함)와 Host별 그룹. 지정 없는 Host는 config 구분선을 따름
export type RsshLayout = {
  readonly groups: readonly string[];
  readonly assign: Readonly<Record<string, string | null>>;
};

/**
 * config 그룹 위에 패널 그룹을 덮어씀
 * @returns 그룹 없음이 맨 앞, 다음은 패널 순서 → config 순서. 비어도 패널이 만든 그룹은 남김
 */
export const applyRsshLayout = (groups: readonly RsshGroup[], layout: RsshLayout): readonly RsshGroup[] => {
  const placed = groups.flatMap((group) =>
    group.hosts.map((host) => ({
      host,
      name: Object.hasOwn(layout.assign, host.alias) ? (layout.assign[host.alias] ?? null) : group.name,
    })),
  );
  const names = [
    ...new Set([null, ...layout.groups, ...groups.map((group) => group.name), ...placed.map((p) => p.name)]),
  ];
  return names
    .map((name) => ({ name, hosts: placed.filter((p) => p.name === name).map((p) => p.host) }))
    .filter((group) => group.hosts.length > 0 || (group.name !== null && layout.groups.includes(group.name)));
};

// 지금 보이는 그룹 그대로를 패널 그룹으로 (한 번 고치면 모든 Host가 패널 지정을 따름)
export const rsshLayoutOf = (groups: readonly RsshGroup[]): RsshLayout => ({
  groups: groups.flatMap((group) => (group.name === null ? [] : [group.name])),
  assign: Object.fromEntries(groups.flatMap((group) => group.hosts.map((host) => [host.alias, group.name]))),
});

/**
 * 중계 서버 `ss -Htln` 또는 `netstat -tln` 출력 → LISTEN 포트 (두 형식 모두 4번째 열이 로컬 주소)
 */
export const listeningPorts = (output: string): readonly number[] => [
  ...new Set(
    output
      .split(/\r?\n/)
      .map((line) => line.trim().split(/\s+/))
      .filter((fields) => fields.includes("LISTEN"))
      .map((fields) => Number(fields[3]?.split(":").at(-1)))
      .filter((port) => Number.isInteger(port) && port > 0),
  ),
];

// ssh 대상으로 넘겨도 안전한 이름: 옵션(-)으로 읽히거나 공백·제어 문자가 섞이지 않음
export const isSafeSshAlias = (alias: string): boolean =>
  alias.length > 0 && alias.length <= 255 && !alias.startsWith("-") && !/[\s\p{Cc}]/u.test(alias);

// SSH 창이 로그인한 연결을 Claude 대화의 ssh가 재사용 (기기가 비밀번호 로그인이라 따로 접속하면 막힘)
export const RSSH_CONTROL_PATH = "~/.ssh/ade-%C";

// 공유 연결 옵션: 첫 연결이 마스터가 되고, 쓰지 않아도 30분 동안 유지 (SSH 창도 같은 연결을 씀)
export const RSSH_MASTER_ARGS: readonly string[] = [
  "-o",
  "ControlMaster=auto",
  "-o",
  `ControlPath=${RSSH_CONTROL_PATH}`,
  "-o",
  "ControlPersist=30m",
];

/**
 * 창 없이 공유 연결만 여는 ssh 인자 (-fN: 인증 뒤 백그라운드로, 원격 명령 없음)
 * @param password - 비밀번호를 넘기는지 (아니면 BatchMode: 키 로그인이 안 되면 묻지 않고 바로 실패)
 */
export const rsshConnectArgs = (alias: string, password: boolean): readonly string[] => [
  ...RSSH_MASTER_ARGS,
  "-o",
  "ConnectTimeout=10",
  // 처음 보는 기기 키는 받아들이고, 바뀐 키는 거절 (확인 질문에 비밀번호가 답으로 들어가지 않게)
  "-o",
  "StrictHostKeyChecking=accept-new",
  ...(password ? ["-o", "NumberOfPasswordPrompts=1"] : ["-o", "BatchMode=yes"]),
  "-fN",
  "--",
  alias,
];

// 셸 작은따옴표 인용 ("evo-c005-c2164(재형대리님)"처럼 괄호가 든 이름)
const shellQuote = (text: string): string => `'${text.replaceAll("'", `'\\''`)}'`;

/**
 * 리버스 SSH 대화의 시스템 프롬프트 덧붙임 (목업 19): 대화를 시작할 때 세션에 넣어 사용자가 따로 설명하지 않아도 됨
 * 비밀번호는 Claude를 거치지 않음 — 앱이 공유 연결을 열고, Claude는 그 연결만 씀 (BatchMode: 없으면 묻지 않고 실패)
 */
export const rsshSystemPrompt = (host: RsshHost): string =>
  [
    `# 리버스 SSH 대상 서버`,
    `이 대화는 원격 서버 ${host.alias} (${host.user ? `${host.user}@` : ""}localhost:${host.port}, ${host.jump} 경유 리버스 SSH)를 다룹니다. 사용자가 "서버", "기기", "여기"라고 하면 이 서버를 뜻합니다.`,
    `- 서버 명령은 반드시 이 형식으로 실행: ssh -o ControlPath=${RSSH_CONTROL_PATH} -o BatchMode=yes ${shellQuote(host.alias)} '<명령>'`,
    "- 연결은 Claude ADE가 미리 열어 둡니다. 비밀번호를 묻거나 sshpass 등으로 직접 로그인하지 마세요.",
    "- 연결이 없다는 오류(Permission denied, Control socket 없음 등)가 나오면 더 시도하지 말고, 다시 로그인한 뒤 요청을 보내 달라고 알리세요. 앱이 대화 안에 로그인 카드를 띄웁니다.",
    "- 파일 수정·서비스 재시작처럼 서버 상태를 바꾸는 명령은 실행 전에 무엇을 할지 먼저 말하세요.",
    "- 결과는 핵심 수치 위주로 짧게 정리해 답하세요.",
  ].join("\n");
