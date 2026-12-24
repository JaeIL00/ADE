import { z } from "zod";
import { EditorPathSchema, FileContentSchema, ProjectPathSchema, TreeEntrySchema } from "../domain/fs.mts";
import { CommitFileSchema, CommitRefSchema, GitBranchesSchema, GitStatusSchema, HunkSchema } from "../domain/git.mts";
import { PlanChecksSchema } from "../domain/plan.mts";
import { PrLookupSchema } from "../domain/pr.mts";
import { CodeSearchResultSchema } from "../domain/code-search.mts";
import { DefinitionSchema, TsStatusSchema } from "../domain/diagnostics.mts";
import { WatcherStatusSchema } from "../domain/fs-events.mts";
import { TrustReportSchema } from "../domain/trust.mts";
import { RuleEditSchema, RuleFileSchema } from "../domain/permission-rules.mts";
import { MemoryAppendSchema } from "../domain/memory.mts";
import type { CommandMap } from "./rpc.mts";
import { hostBaseCommands } from "./host.contract.mts";

// Workspace Host 명령 계약 (5.2)

// 경로별 추가·삭제 줄 수 (git diff --numstat)
const DiffStatListSchema = z
  .array(
    z.object({
      path: z.string(),
      origPath: z.string().optional(),
      added: z.number(),
      deleted: z.number(),
      binary: z.boolean(),
    }),
  )
  .readonly();
export const workspaceCommands = {
  ...hostBaseCommands,
  // 프로젝트 열기: 절대 경로는 이 명령에서만 받음 (D7), 신뢰 보고 포함 (WS-03)
  "workspace.open": {
    input: z.object({ root: z.string().refine((root) => root.startsWith("/"), "절대 경로여야 합니다.") }),
    output: z.object({ root: z.string(), trust: TrustReportSchema }),
  },
  "fs.list": {
    input: z.object({ dir: ProjectPathSchema }),
    output: z.array(TreeEntrySchema).readonly(),
  },
  // @ 파일 멘션 검색 (UX 4): 프로젝트 파일 경로 상위 limit개, dirs면 폴더("src/")도 (⌘P 열기는 파일만)
  "fs.search": {
    input: z.object({
      query: z.string().max(200),
      limit: z.number().int().min(1).max(100),
      dirs: z.boolean().optional(),
    }),
    output: z.array(ProjectPathSchema).readonly(),
  },
  // 코드 검색 (파일 내용, 고정 문자열): 결과는 경로 순, 상한 초과 시 truncated
  "fs.grep": {
    input: z.object({ query: z.string().min(1).max(200), caseSensitive: z.boolean().default(false) }),
    output: CodeSearchResultSchema,
  },
  // 절대 경로는 프로젝트 밖 파일 (검토 패널에서 열기·저장)
  "fs.readFile": {
    input: z.object({ path: EditorPathSchema }),
    output: FileContentSchema,
  },
  // expectedMtimeMs: 읽을 때의 mtime, null이면 새 파일 (이미 있으면 FILE_CHANGED_EXTERNALLY)
  "fs.writeFile": {
    input: z.object({ path: EditorPathSchema, text: z.string(), expectedMtimeMs: z.number().nullable() }),
    output: z.object({ mtimeMs: z.number() }),
  },
  // 새 파일·폴더 (FM-06): 이미 있으면 FILE_EXISTS
  "fs.create": {
    input: z.object({ path: ProjectPathSchema.refine((path) => path !== ""), type: z.enum(["file", "dir"]) }),
    output: z.object({}),
  },
  // 이름 변경·이동 (FM-06): 대상이 있거나 폴더를 자기 안으로 옮기면 거부
  "fs.move": {
    input: z.object({
      from: ProjectPathSchema.refine((path) => path !== ""),
      to: ProjectPathSchema.refine((path) => path !== ""),
    }),
    output: z.object({}),
  },
  // 밖(Finder)에서 끌어 온 파일·폴더를 프로젝트로 복사: from은 getPathForFile 절대 경로, 대상이 있으면 FILE_EXISTS
  "fs.import": {
    input: z.object({
      from: z.string().refine((path) => path.startsWith("/"), "절대 경로여야 합니다."),
      to: ProjectPathSchema.refine((path) => path !== ""),
    }),
    output: z.object({}),
  },
  // 권한 규칙 (목업 14-12): 프로젝트·로컬·사용자 settings.json의 allow·ask·deny. 해제·되돌리기는 그 종류 목록만 바꿈
  "permissions.list": { input: z.object({}), output: z.array(RuleFileSchema).readonly() },
  "permissions.edit": { input: RuleEditSchema, output: z.object({}) },
  // # 메모리 (목업 14-11): CLAUDE.md 끝에 규칙 한 줄 — projectPath는 편집기로 열 수 있는 프로젝트 파일일 때만
  // 프로젝트 CLAUDE.md가 Git에 추적되는지 (메모리 모드의 "Git에 포함" 안내)
  "memory.info": { input: z.object({}), output: z.object({ tracked: z.boolean() }) },
  "memory.append": {
    input: MemoryAppendSchema,
    output: z.object({ path: z.string(), projectPath: z.string().nullable() }),
  },
  "git.status": {
    input: z.object({}),
    output: z.union([GitStatusSchema, z.object({ notRepo: z.literal(true) })]),
  },
  // Git 쓰기 명령 (M4-01, GT-04~07). 파일 목록은 1개 이상
  "git.stage": { input: z.object({ paths: z.array(ProjectPathSchema).min(1) }), output: z.object({}) },
  "git.unstage": { input: z.object({ paths: z.array(ProjectPathSchema).min(1) }), output: z.object({}) },
  // 되돌릴 수 없음: UI가 R3 확인 후 호출. staged: 인덱스까지 HEAD로 (턴 되돌리기)
  "git.discard": {
    input: z.object({ paths: z.array(ProjectPathSchema).min(1), staged: z.boolean().optional() }),
    output: z.object({}),
  },
  // 커밋 메시지 생성용 diff·--stat (M4-05): staged가 있으면 staged만, 없으면 바뀐 파일 전체
  "git.stagedDiff": { input: z.object({}), output: z.object({ diff: z.string(), stat: z.string() }) },
  "git.diff": { input: z.object({ path: ProjectPathSchema, staged: z.boolean() }), output: z.string() },
  "git.diffStat": { input: z.object({ paths: z.array(ProjectPathSchema) }), output: DiffStatListSchema },
  // Git 패널 행 줄 수: Staged는 HEAD ↔ 인덱스, Changes는 인덱스 ↔ 작업 트리(새 파일 포함)
  "git.lineStat": {
    input: z.object({}),
    output: z.object({ staged: DiffStatListSchema, changes: DiffStatListSchema }),
  },
  "git.commit": {
    input: z.object({ message: z.string().trim().min(1), amend: z.boolean().default(false) }),
    output: z.object({ hash: z.string(), hookOutput: z.string() }),
  },
  // force 옵션 없음 (PRD 5.5). setUpstream은 사용자가 SetUpstreamSheet에서 확인한 경우만
  // 브랜치 게시 대상 (목업 08-10 확인 시트): 원격 이름·주소(사용자 정보 가림)·브랜치, 정할 수 없으면 null
  "git.publishTarget": {
    input: z.object({}),
    output: z.object({ remote: z.string(), url: z.string().nullable(), branch: z.string() }).nullable(),
  },
  // 작업 진행 줄 (설계 4.9): 기준 브랜치 대비 앞섬·뒤짐 (base 없으면 원격 기본 브랜치)
  "git.shipInfo": {
    input: z.object({ base: z.string().min(1).max(200).nullable() }),
    output: z.object({
      base: z.string().nullable(),
      commitsAhead: z.number(),
      behindBase: z.number(),
      changed: z.array(z.string()).readonly(),
    }),
  },
  // 작업 프로세스 (목업 23-G): 작업 트리 지문·기준 대비 바뀐 파일·scripts 변경
  "git.taskState": {
    input: z.object({ base: z.string().min(1).max(200).nullable() }),
    output: z.object({
      tree: z.string().nullable(),
      changed: z.array(z.string()).readonly(),
      scriptsChanged: z.boolean(),
      scripts: z.array(z.string()).readonly(),
      uncommitted: z.boolean(),
      hasRemote: z.boolean(),
      // 기준 브랜치와의 공통 조상 (고위험 파일을 기준 대비로 열 때, 모르면 null)
      mergeBase: z.string().nullable(),
      head: z.string().nullable(),
    }),
  },
  // 검사 명령을 Host에서 직접 실행 (종료 코드·출력 끝·검사한 트리 지문 기록)
  "checks.run": {
    input: z.object({ commands: z.array(z.string().min(1).max(500)).min(1).max(10) }),
    output: PlanChecksSchema,
  },
  // 병합 뒤 감시 (R3): 기준 브랜치의 since 이후 되돌림 커밋 제목
  "git.reverts": {
    input: z.object({ base: z.string().min(1).max(200), since: z.number() }),
    output: z.object({ subjects: z.array(z.string()).readonly() }),
  },
  // 브랜치 비교 (설계 6.4.1): 커밋된 내용끼리 — 대상과의 공통 조상 ↔ HEAD
  "git.compare": {
    input: z.object({ target: z.string().min(1).max(200) }),
    output: z.object({
      target: z.string(),
      mergeBase: z.string(),
      head: z.string(),
      commits: z.number(),
      files: z
        .array(CommitFileSchema.extend({ added: z.number(), deleted: z.number(), binary: z.boolean() }))
        .readonly(),
    }),
  },
  "git.push": {
    input: z.object({ setUpstream: z.boolean().default(false) }),
    output: z.object({ output: z.string() }),
  },
  // fetch 후 fast-forward만 (GT-08). 합치기·rebase는 하지 않음
  "git.pull": { input: z.object({}), output: z.object({ updated: z.boolean() }) },
  "git.log": {
    input: z.object({ count: z.number().int().min(1).max(100).default(10) }),
    output: z
      .array(
        z.object({
          hash: z.string(),
          shortHash: z.string(),
          subject: z.string(),
          author: z.string(),
          time: z.number(),
        }),
      )
      .readonly(),
  },
  // 작업 습관 분모 (HB-03): since 이후 내(user.email) 커밋별 추가 줄, 저장소가 아니면 null, user.email이 없으면 "noEmail"
  "git.authoredLines": {
    input: z.object({ since: z.number() }),
    output: z
      .union([z.array(z.object({ at: z.number(), added: z.number() })).readonly(), z.literal("noEmail")])
      .nullable(),
  },
  "git.init": { input: z.object({}), output: z.object({}) },
  // diff 원본: HEAD 또는 인덱스의 내용 (없던 파일은 null)
  // TS 진단 (M4.5): 열린 파일 본문 전달, 결과는 ts.diagnostics·ts.status 이벤트
  "ts.status": { input: z.object({}), output: TsStatusSchema },
  // 파일 감시 상태 (열기 중 전환은 이벤트 전에 일어나므로 조회로도 제공), 다시 시작은 폴링에서 복구 시도
  "watcher.status": { input: z.object({}), output: WatcherStatusSchema },
  "watcher.restart": { input: z.object({}), output: WatcherStatusSchema },
  "ts.openFile": { input: z.object({ path: ProjectPathSchema, text: z.string() }), output: z.object({}) },
  "ts.changeFile": { input: z.object({ path: ProjectPathSchema, text: z.string() }), output: z.object({}) },
  "ts.closeFile": { input: z.object({ path: ProjectPathSchema }), output: z.object({}) },
  "ts.restart": { input: z.object({}), output: TsStatusSchema },
  // ⌘클릭 정의로 이동: 열린 파일의 위치(1부터) → 정의 위치들 (서버가 없거나 못 찾으면 빈 목록)
  "ts.definition": {
    input: z.object({ path: ProjectPathSchema, line: z.number(), column: z.number() }),
    output: z.array(DefinitionSchema).readonly(),
  },
  // TS 로그 보기 (목업 15-03): 진단 서버 stderr·LSP 로그·Host 수명 기록 최근 2,000줄, dropped는 넘쳐 버린 줄 수
  "ts.log": {
    input: z.object({}),
    output: z.object({ lines: z.array(z.string()).readonly(), dropped: z.number() }),
  },
  // 설정 › TypeScript (TS-05): tsconfig·package.json이 바뀌면 자동으로 다시 시작할지
  "ts.setOptions": { input: z.object({ autoRestart: z.boolean() }), output: z.object({}) },
  "pr.lookup": { input: z.object({ giteaDomains: z.array(z.string()) }), output: PrLookupSchema },
  // ADE 병합 버튼 (Q-1): 지금 HEAD가 PR 끝일 때만 (GitHub)
  "pr.merge": {
    input: z.object({ number: z.number().int().positive(), method: z.enum(["no-ff", "squash"]) }),
    output: z.object({}),
  },
  // 우회 사유 댓글
  "pr.comment": {
    input: z.object({ number: z.number().int().positive(), body: z.string().trim().min(1).max(4000) }),
    output: z.object({}),
  },
  // PR 확인 시트·요청 정보 (M4-10): base 후보·커밋·diff 요약·템플릿·CLAUDE.md PR 규칙
  "pr.prepare": {
    input: z.object({ base: z.string().nullable() }),
    output: z.object({
      remote: z.string(),
      head: z.string(),
      branches: z.array(z.string()).readonly(),
      base: z.string(),
      commits: z.array(z.object({ shortHash: z.string(), subject: z.string() })).readonly(),
      diffStat: z.array(z.object({ path: z.string(), added: z.number(), deleted: z.number() })).readonly(),
      template: z.object({ path: z.string(), body: z.string() }).nullable(),
      rules: z.string().nullable(),
    }),
  },
  "git.createBranch": {
    input: z.object({ name: z.string().max(200) }),
    output: z.object({ branch: z.string() }),
  },
  // 브랜치 메뉴 (GT-09): 목록과 전환 (원격이면 로컬 추적 브랜치를 만들어 전환)
  "git.branches": { input: z.object({}), output: GitBranchesSchema },
  // 커밋의 변경 파일 (최근 커밋 펼치기, 목업 08 "커밋 변경 파일")
  "git.commitFiles": { input: z.object({ hash: CommitRefSchema }), output: z.array(CommitFileSchema).readonly() },
  "git.switch": {
    input: z.object({ name: z.string().min(1).max(250), remote: z.boolean() }),
    output: z.object({ branch: z.string() }),
  },
  "git.hunks": { input: z.object({ path: ProjectPathSchema }), output: z.array(HunkSchema).readonly() },
  // hunk 하나만 stage (GT-15): 거터 펼침의 "이 변경 stage"
  "git.stageHunk": { input: z.object({ path: ProjectPathSchema, hunk: HunkSchema }), output: z.object({}) },
  // hunk 하나만 되돌리기 (R3 확인 뒤): 작업 트리의 그 변경을 버림
  "git.revertHunk": { input: z.object({ path: ProjectPathSchema, hunk: HunkSchema }), output: z.object({}) },
  "git.blame": { input: z.object({ path: ProjectPathSchema }), output: z.array(z.string().nullable()).readonly() },
  "git.show": {
    // 커밋 해시(부모는 끝에 ^)도: 최근 커밋의 변경 파일 diff (GT-10, 부모 ↔ 커밋)
    input: z.object({ path: ProjectPathSchema, source: z.union([z.enum(["HEAD", "INDEX"]), CommitRefSchema]) }),
    output: z.object({ text: z.string().nullable() }),
  },
} as const satisfies CommandMap;

export type WorkspaceCommands = typeof workspaceCommands;
