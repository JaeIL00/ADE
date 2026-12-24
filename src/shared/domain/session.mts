import { z } from "zod";
import type { SessionId } from "./brand.mts";
import { GitMarkSchema, MAX_GIT_MARKS } from "./git-marks.mts";
import { type Migration, migrateVersioned } from "./migrate.mts";

// 대화 목록 한 줄 (M3-01, SS-02). 원본 JSONL은 SDK가 관리, 앱은 읽기만 함
export type SessionSummary = {
  readonly sessionId: SessionId;
  readonly title: string;
  readonly firstPrompt: string | null;
  readonly branch: string | null;
  readonly lastModified: number;
  readonly createdAt: number | null;
};

// SDK SDKSessionInfo 중 쓰는 부분
export type SdkSessionInfo = {
  readonly sessionId: string;
  readonly summary: string;
  readonly lastModified: number;
  readonly customTitle?: string | undefined;
  readonly firstPrompt?: string | undefined;
  readonly gitBranch?: string | undefined;
  readonly createdAt?: number | undefined;
};

const TITLE_MAX = 80;
export const UNTITLED = "제목 없는 대화";

// 첫 줄만, 길면 말줄임
const firstLine = (text: string | undefined): string => {
  const line = (text ?? "").trim().split("\n")[0]?.trim() ?? "";
  return line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX - 1)}…` : line;
};

// 제목 우선순위: 사용자 지정 → SDK 요약 → 첫 프롬프트
export const toSessionSummary = (info: SdkSessionInfo): SessionSummary => ({
  sessionId: info.sessionId as SessionId,
  title: firstLine(info.customTitle) || firstLine(info.summary) || firstLine(info.firstPrompt) || UNTITLED,
  firstPrompt: info.firstPrompt?.trim() || null,
  branch: info.gitBranch || null,
  lastModified: info.lastModified,
  createdAt: info.createdAt ?? null,
});

// 최근 수정 순
export const sortByRecent = (sessions: readonly SessionSummary[]): readonly SessionSummary[] =>
  [...sessions].sort((a, b) => b.lastModified - a.lastModified);

// sessions.json 형식 버전 (마이그레이션 기준)
export const SESSION_META_VERSION = 1;

// 앱이 따로 저장하는 대화 부가 정보 (M3-02, SS-04·07). 원본 JSONL은 쓰지 않음
export const SessionMetaSchema = z.object({
  // 앱에서 바꾼 제목 (없으면 SDK 제목)
  title: z.string().min(1).nullable().default(null),
  archived: z.boolean().default(false),
  pinned: z.boolean().default(false),
  // 대화 타임라인 Git 표식 (설계 4.9): 다시 열어도 커밋·푸시·PR 시점이 남게
  gitMarks: z.array(GitMarkSchema).max(MAX_GIT_MARKS).readonly().default([]),
});
export type SessionMeta = z.infer<typeof SessionMetaSchema>;
export type SessionMetaPatch = Partial<z.input<typeof SessionMetaSchema>>;

export const SessionMetaFileSchema = z.object({
  version: z.literal(SESSION_META_VERSION),
  sessions: z.record(z.string(), SessionMetaSchema).default({}),
});
export type SessionMetaFile = z.infer<typeof SessionMetaFileSchema>;

export const defaultSessionMetaFile = (): SessionMetaFile => ({ version: SESSION_META_VERSION, sessions: {} });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// 버전별 단계 (키 n: 버전 n → n+1). 형식을 바꾸면 SESSION_META_VERSION을 올리고 단계를 추가
const SESSION_META_MIGRATIONS: Readonly<Record<number, Migration>> = {
  0: (raw) => ({ sessions: isRecord(raw["sessions"]) ? raw["sessions"] : raw }),
};

/**
 * 이전 형식을 현재 형식으로 (스키마 검증 전 단계)
 * v0: 버전 없이 { [sessionId]: meta } 로 저장된 형식
 */
export const migrateSessionMetaFile = (raw: unknown): unknown =>
  migrateVersioned(raw, SESSION_META_VERSION, SESSION_META_MIGRATIONS, 0);

const EMPTY_META: SessionMeta = SessionMetaSchema.parse({});

// 목록 한 줄 + 부가 정보
export type SessionListItem = SessionSummary & { readonly archived: boolean; readonly pinned: boolean };

// SDK 목록에 부가 정보를 입힘: 앱 제목 우선, 고정한 대화 먼저 (각각 최근 수정 순 유지)
export const withSessionMeta = (
  sessions: readonly SessionSummary[],
  metas: Readonly<Record<string, SessionMeta>>,
): readonly SessionListItem[] => {
  const items = sessions.map((session): SessionListItem => {
    const meta = metas[session.sessionId] ?? EMPTY_META;
    return { ...session, title: meta.title ?? session.title, archived: meta.archived, pinned: meta.pinned };
  });
  return [...items.filter((item) => item.pinned), ...items.filter((item) => !item.pinned)];
};

// Claude Code가 ~/.claude/projects 아래에 쓰는 프로젝트 폴더 이름: 영숫자 외에는 "-"
export const projectDirNameOf = (cwd: string): string => cwd.replace(/[^a-zA-Z0-9]/g, "-");
