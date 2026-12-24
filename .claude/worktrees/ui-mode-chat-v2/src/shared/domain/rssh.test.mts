import { describe, expect, it } from "vitest";
import {
  applyRsshLayout,
  isSafeSshAlias,
  listeningPorts,
  parseRsshConfig,
  rsshConnectArgs,
  rsshLayoutOf,
  rsshSystemPrompt,
} from "./rssh.mts";

// 실제 사용 형태: 구분선 Host로 그룹, 들여쓰기·주석 섞임
const CONFIG = `Host ndev4
    HostName 192.168.0.10
    User dev

Host JumpServer
  HostName proxy.example.com
  User rssh.user
  Port 27779

Host fesag
  HostName localhost
  User pi
  Port 57273
  ProxyJump JumpServer

Host evo-c008-b3014
  HostName localhost
  Port 57273
  ProxyJump JumpServer

Host evo-c005-c2164(재형대리님)
  HostName localhost
  User pi
  Port=21754
  ProxyJump JumpServer
#
# SK
  Host ------SK-evo-------
  Host SK-evo-c003-c2162
    HostName localhost
    User pi
    Port 42623
    ProxyJump JumpServer
Host ------Empty-------
Host *
  ServerAliveInterval 30
`;

describe("parseRsshConfig", () => {
  const config = parseRsshConfig(CONFIG);

  it("ProxyJump와 Port가 있는 Host만 그룹 순서대로", () =>
    expect(config.groups.map((group) => [group.name, group.hosts.map((host) => host.alias)])).toEqual([
      [null, ["fesag", "evo-c008-b3014", "evo-c005-c2164(재형대리님)"]],
      ["SK-evo", ["SK-evo-c003-c2162"]],
    ]));

  it("이름 끝 괄호는 메모로, ssh 대상은 원래 이름", () =>
    expect(config.groups[0]?.hosts[2]).toEqual({
      alias: "evo-c005-c2164(재형대리님)",
      name: "evo-c005-c2164",
      memo: "재형대리님",
      user: "pi",
      port: 21754,
      jump: "JumpServer",
    }));

  it("중계 서버 주소는 그 Host 블록에서", () =>
    expect(config.jumps).toEqual([{ name: "JumpServer", address: "rssh.user@proxy.example.com:27779" }]));

  it("빈 config", () => expect(parseRsshConfig("")).toEqual({ groups: [], jumps: [] }));
});

describe("applyRsshLayout", () => {
  const { groups } = parseRsshConfig(CONFIG);
  const names = (result: ReturnType<typeof applyRsshLayout>) =>
    result.map((group) => [group.name, group.hosts.map((host) => host.alias)]);

  it("지정 없으면 config 그대로", () => expect(applyRsshLayout(groups, { groups: [], assign: {} })).toEqual(groups));
  it("Host 지정이 구분선을 이기고, 패널 그룹은 비어도 남음", () =>
    expect(
      names(
        applyRsshLayout(groups, {
          groups: ["Empty", "Lab"],
          assign: { fesag: "Lab", "SK-evo-c003-c2162": null },
        }),
      ),
    ).toEqual([
      [null, ["evo-c008-b3014", "evo-c005-c2164(재형대리님)", "SK-evo-c003-c2162"]],
      ["Empty", []],
      ["Lab", ["fesag"]],
    ]));
  it("보이는 그룹을 저장했다 다시 적용하면 같음", () => {
    const shown = applyRsshLayout(groups, { groups: ["Lab"], assign: { fesag: "Lab" } });
    expect(applyRsshLayout(groups, rsshLayoutOf(shown))).toEqual(shown);
  });
});

describe("listeningPorts", () => {
  it("netstat 형식 (헤더·IPv6 중복 제거)", () =>
    expect(
      listeningPorts(`Active Internet connections (only servers)
Proto Recv-Q Send-Q Local Address           Foreign Address         State
tcp        0      0 0.0.0.0:64264           0.0.0.0:*               LISTEN
tcp        0      0 127.0.0.1:2201          0.0.0.0:*               LISTEN
tcp        0      0 :::64264                :::*                    LISTEN`),
    ).toEqual([64264, 2201]));

  it("ss -Htln 형식", () =>
    expect(
      listeningPorts("LISTEN 0      128        127.0.0.1:50849      0.0.0.0:*\nLISTEN 0 128 [::1]:7325 [::]:*"),
    ).toEqual([50849, 7325]));
});

describe("isSafeSshAlias", () => {
  it.each([
    ["KT-011-5181-som", true],
    ["evo-c005-c2164(재형대리님)", true],
    ["-oProxyCommand=touch /tmp/x", false],
    ["a b", false],
    ["a\nb", false],
    ["", false],
  ])("%s → %s", (alias, safe) => expect(isSafeSshAlias(alias)).toBe(safe));
});

describe("rsshSystemPrompt", () => {
  it("앱이 연 공유 연결을 쓰는 명령 형식, 괄호 든 이름은 인용", () =>
    expect(
      rsshSystemPrompt({
        alias: "evo-c005-c2164(재형대리님)",
        name: "evo-c005-c2164",
        memo: "재형대리님",
        user: "pi",
        port: 21754,
        jump: "JumpServer",
      }),
    ).toContain("ssh -o ControlPath=~/.ssh/ade-%C -o BatchMode=yes 'evo-c005-c2164(재형대리님)' '<명령>'"));
});

describe("rsshConnectArgs", () => {
  it("키 로그인 시도는 묻지 않고 실패(BatchMode), 비밀번호는 한 번만", () => {
    expect(rsshConnectArgs("KT-011", false)).toEqual(expect.arrayContaining(["BatchMode=yes", "-fN"]));
    expect(rsshConnectArgs("KT-011", true)).toEqual(expect.arrayContaining(["NumberOfPasswordPrompts=1", "-fN"]));
    expect(rsshConnectArgs("KT-011", true)).not.toContain("BatchMode=yes");
    expect(rsshConnectArgs("KT-011", true).slice(-2)).toEqual(["--", "KT-011"]);
  });
});
