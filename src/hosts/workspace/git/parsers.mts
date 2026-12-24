import type { ProjectPath } from "#shared/domain/brand.mts";

export type DiffStatEntry = {
  readonly path: ProjectPath;
  readonly origPath?: ProjectPath;
  readonly added: number;
  readonly deleted: number;
  readonly binary: boolean;
};

// 숫자 필드 → 통계 항목
const statEntry = (
  path: string,
  counts: { readonly added: string; readonly deleted: string },
  orig?: string,
): DiffStatEntry => ({
  path: path as ProjectPath,
  ...(orig ? { origPath: orig as ProjectPath } : {}),
  added: counts.added === "-" ? 0 : Number(counts.added),
  deleted: counts.deleted === "-" ? 0 : Number(counts.deleted),
  binary: counts.added === "-",
});

/**
 * `git diff --numstat -z` 파싱: rename은 "추가\t삭제\t\0이전\0새경로"
 */
export const parseNumstat = (stdout: string): readonly DiffStatEntry[] => {
  // 함수 안에서만 쓰는 누적값 (ADR 0002). pending: rename의 숫자(와 이전 경로)를 받고 다음 필드를 기다리는 중
  const state: {
    readonly entries: DiffStatEntry[];
    pending: { added: string; deleted: string; orig?: string } | null;
  } = { entries: [], pending: null };
  stdout.split("\0").forEach((field) => {
    const pending = state.pending;
    const [added = "", deleted = "", path = ""] = field.split("\t");
    // 이전 경로까지 받았으면 이 필드가 새 경로
    const renamed = pending?.orig !== undefined ? statEntry(field, pending, pending.orig) : null;
    const plain = !pending && field !== "" && path !== "" ? statEntry(path, { added, deleted }) : null;
    const entry = renamed ?? plain;
    entry && state.entries.push(entry);
    state.pending = renamed
      ? null
      : pending
        ? { ...pending, orig: field }
        : field !== "" && path === ""
          ? { added, deleted }
          : null;
  });
  return state.entries;
};

export type LogEntry = {
  readonly hash: string;
  readonly shortHash: string;
  readonly subject: string;
  readonly author: string;
  readonly time: number;
};

// `--format=%H%x1f%h%x1f%s%x1f%an%x1f%at%x1e` 파싱
export const LOG_FORMAT = "%H%x1f%h%x1f%s%x1f%an%x1f%at%x1e";

export const parseLog = (stdout: string): readonly LogEntry[] =>
  stdout
    .split("\u001e")
    .map((record) => record.trim())
    .filter(Boolean)
    .map((record) => {
      const [hash = "", shortHash = "", subject = "", author = "", time = "0"] = record.split("\u001f");
      return { hash, shortHash, subject, author, time: Number(time) * 1000 };
    });

// 머리 줄 "<해시> <원래 줄> <최종 줄> [묶음 줄 수]"와, 그 커밋이 처음 나올 때만 바로 뒤따르는 author 줄
// (본문 줄은 탭으로 시작해 걸리지 않음)
const BLAME_HEADER = /^([0-9a-f]{40,64}) \d+ \d+(?: \d+)?\n(?:author (.*)\n)?/gm;

/**
 * `git blame --porcelain` 파싱
 * @returns 줄 순서대로 작성자 이름 (커밋 전 줄은 null)
 */
export const parseBlame = (stdout: string): readonly (string | null)[] => {
  const headers = [...stdout.matchAll(BLAME_HEADER)];
  const authors = new Map(headers.flatMap(([, hash = "", author]) => (author === undefined ? [] : [[hash, author]])));
  // 커밋 전 줄은 해시가 전부 0
  return headers.map(([, hash = ""]) => (/^0+$/.test(hash) ? null : (authors.get(hash) ?? null)));
};
