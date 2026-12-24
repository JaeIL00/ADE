import type { ProjectPath } from "#shared/domain/brand.mts";
import type { GitBranch, GitChange, GitFileStatus, GitStatus } from "#shared/domain/git.mts";

// XY 한 글자 → 변경 종류 (T 타입 변경·U 충돌은 수정으로 표시)
const CHANGE_CODES: Readonly<Record<string, GitChange>> = {
  ".": "unmodified",
  M: "modified",
  T: "modified",
  A: "added",
  D: "deleted",
  R: "renamed",
  C: "copied",
  U: "modified",
};

const changeOf = (code: string | undefined): GitChange => CHANGE_CODES[code ?? "."] ?? "unmodified";

// 앞의 n개 필드와 나머지(공백이 들어간 경로)로 분리
const splitFields = (record: string, n: number): readonly [readonly string[], string] => {
  const fields = record.split(" ");
  return [fields.slice(0, n), fields.slice(n).join(" ")];
};

// 레코드 종류별 경로 앞 필드 수 (git-status 문서의 porcelain v2 형식)
const FIELDS_BEFORE_PATH = { "1": 8, "2": 9, u: 10 } as const;

const tracked = (xy: string, path: string, conflict: boolean, origPath?: string): GitFileStatus => ({
  path: path as ProjectPath,
  ...(origPath === undefined ? {} : { origPath: origPath as ProjectPath }),
  index: changeOf(xy[0]),
  worktree: changeOf(xy[1]),
  conflict,
});

const untracked = (path: string, worktree: GitChange): GitFileStatus => ({
  path: path as ProjectPath,
  index: "unmodified",
  worktree,
  conflict: false,
});

type Branch = { oid: string; head: string; upstream?: string; ahead: number; behind: number };

// 헤더 한 줄 반영
const applyHeader = (branch: Branch, line: string): Branch => {
  const [, key = "", ...rest] = line.split(" ");
  const value = rest.join(" ");
  const ab = /^\+(\d+) -(\d+)$/.exec(value);
  return key === "branch.oid"
    ? { ...branch, oid: value }
    : key === "branch.head"
      ? { ...branch, head: value }
      : key === "branch.upstream"
        ? { ...branch, upstream: value }
        : key === "branch.ab" && ab
          ? { ...branch, ahead: Number(ab[1]), behind: Number(ab[2]) }
          : branch;
};

// 파일 레코드 하나 → 파일 상태 (next = 다음 NUL 필드, rename의 원래 경로). 모르는 종류는 null
const fileOf = (record: string, next: string | undefined): GitFileStatus | null => {
  const kind = record[0];
  const [fields, path] =
    kind === "1" || kind === "2" || kind === "u" ? splitFields(record, FIELDS_BEFORE_PATH[kind]) : [[], ""];
  const xy = fields[1] ?? "..";
  return kind === "1"
    ? tracked(xy, path, false)
    : kind === "2"
      ? tracked(xy, path, false, next)
      : kind === "u"
        ? tracked(xy, path, true)
        : kind === "?"
          ? untracked(record.slice(2), "untracked")
          : kind === "!"
            ? untracked(record.slice(2), "ignored")
            : null;
};

/**
 * `git status --porcelain=v2 -z --branch` 출력 파싱 (FM-04, RF4)
 * @param stdout - NUL 구분 출력
 * @returns 브랜치와 파일 상태
 */
export const parseStatusV2 = (stdout: string): GitStatus => {
  const records = stdout.split("\0").filter((record) => record !== "");
  // 함수 안에서만 쓰는 누적값 (ADR 0002): 레코드마다 목록을 복사하지 않음
  const state: { branch: Branch; readonly files: GitFileStatus[]; skipNext: boolean } = {
    branch: { oid: "", head: "", ahead: 0, behind: 0 },
    files: [],
    // rename 레코드 다음 필드는 원래 경로 (-z)
    skipNext: false,
  };
  records.forEach((record, index) => {
    const skipped = state.skipNext;
    const header = !skipped && record[0] === "#";
    const file = skipped || header ? null : fileOf(record, records[index + 1]);
    state.branch = header ? applyHeader(state.branch, record) : state.branch;
    file && state.files.push(file);
    state.skipNext = !skipped && record[0] === "2";
  });
  const { branch, files } = state;
  const detached = branch.head === "(detached)";
  const result: GitBranch = {
    head: detached ? branch.oid.slice(0, 7) : branch.head,
    ...(branch.upstream ? { upstream: branch.upstream } : {}),
    ahead: branch.ahead,
    behind: branch.behind,
    detached,
  };
  return { branch: result, files };
};

// 한 번에 돌려주는 파일 수 상한: 넘는 만큼은 수만 알림 (수만 건을 매번 보내고 그리지 않게)
export const STATUS_FILE_LIMIT = 5_000;

/**
 * 파일 목록을 상한까지만 (원래 순서 유지)
 * 추적 중인 변경(수정·stage·충돌)을 먼저 남기고, 남는 자리에 untracked·ignored를 채움
 * @returns 상한 이하면 받은 상태 그대로
 */
export const limitStatusFiles = (status: GitStatus, limit: number = STATUS_FILE_LIMIT): GitStatus => {
  const isTracked = (file: GitFileStatus): boolean => file.worktree !== "untracked" && file.worktree !== "ignored";
  const trackedCount = status.files.filter(isTracked).length;
  // 남길 untracked·ignored 수 (추적 중인 변경만으로 상한을 넘으면 0)
  const room = { tracked: Math.min(trackedCount, limit), other: Math.max(0, limit - trackedCount) };
  const files = status.files.filter((file) => {
    const key = isTracked(file) ? "tracked" : "other";
    const keep = room[key] > 0;
    room[key] -= keep ? 1 : 0;
    return keep;
  });
  return status.files.length <= limit ? status : { ...status, files, omitted: status.files.length - files.length };
};
