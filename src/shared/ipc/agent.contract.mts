import { z } from "zod";
import type { UsageReport } from "#shared/domain/usage-report.mts";
import type { HabitReport } from "#shared/domain/usage-habits.mts";
import { EFFORTS, PERMISSION_MODES } from "../domain/agent.mts";
import type { SessionId } from "../domain/brand.mts";
import { ModelOptionSchema } from "../domain/models.mts";
import { PONYTAIL_LEVELS } from "../domain/ponytail.mts";
import type { PromptEntry, ReplayPage } from "../domain/replay.mts";
import type { ContextBreakdown } from "../domain/usage.mts";
import type { CommandMap } from "./rpc.mts";
import { hostBaseCommands } from "./host.contract.mts";

export const ChatConfigSchema = z.object({
  cwd: z.string().refine((cwd) => cwd.startsWith("/"), "절대 경로여야 합니다."),
  model: z.string().min(1),
  effort: z.enum(EFFORTS).nullable(),
  thinking: z.boolean(),
  permissionMode: z.enum(PERMISSION_MODES),
});

const ImageSchema = z.object({
  mediaType: z.enum(["image/png", "image/jpeg", "image/gif", "image/webp"]),
  data: z.string().min(1),
});

export const UserMessageInputSchema = z.object({
  text: z.string(),
  images: z.array(ImageSchema).max(20).readonly().optional(),
});

const SessionSummarySchema = z.object({
  sessionId: z.custom<SessionId>((value) => typeof value === "string"),
  title: z.string(),
  firstPrompt: z.string().nullable(),
  branch: z.string().nullable(),
  lastModified: z.number(),
  createdAt: z.number().nullable(),
});

const CwdSchema = z.string().refine((cwd) => cwd.startsWith("/"), "절대 경로여야 합니다.");

// Agent Host 명령 계약 (5.2, M2-04). 스트림 이벤트는 AgentEvent
export const agentCommands = {
  ...hostBaseCommands,
  "chat.start": {
    // protectedBranches: 설정의 추가 보호 브랜치 (main·master는 항상, GT-14)
    input: z.object({
      config: ChatConfigSchema,
      resumeSessionId: z.string().optional(),
      protectedBranches: z.array(z.string()).optional(),
      // 출력 스타일 (없으면 Claude Code 설정을 따름)
      outputStyle: z.string().min(1).optional(),
      // ponytail 시작 레벨 (PT-07: 첫 메시지 전에 고른 레벨, 턴을 쓰지 않음)
      ponytailLevel: z.enum(PONYTAIL_LEVELS).optional(),
      // 시스템 프롬프트 덧붙임 (리버스 SSH 대화의 대상 서버, 목업 19)
      systemPromptAppend: z.string().min(1).max(8000).optional(),
    }),
    output: z.object({ sessionId: z.string(), undelivered: z.array(UserMessageInputSchema).readonly() }),
  },
  // messageId: 화면이 만든 id. turn.start·messages.absorbed가 이 id로 어느 메시지인지 알려 줌
  "chat.send": {
    input: z.object({ messageId: z.uuid(), message: UserMessageInputSchema }),
    output: z.object({ messageId: z.string() }),
  },
  "chat.interrupt": { input: z.object({}), output: z.object({}) },
  // 이 대화의 "항상 허용" 규칙 모두 해제 (CH-17): 같은 대화를 이어서 다시 시작해 세션 규칙을 비움
  "chat.clearSessionRules": { input: z.object({}), output: z.object({}) },
  // MCP 서버 다시 연결 (목업 14-13): 결과 상태는 session.mcp 이벤트로
  "chat.mcpReconnect": { input: z.object({ name: z.string().min(1) }), output: z.object({}) },
  "chat.setConfig": {
    input: z.object({
      model: z.string().optional(),
      permissionMode: z.enum(PERMISSION_MODES).optional(),
      effort: z.enum(EFFORTS).optional(),
    }),
    output: z.object({}),
  },
  // 승인 응답 (M0-S5: 거부 사유는 다음 응답에 반영)
  "chat.approve": {
    input: z.object({
      requestId: z.string(),
      decision: z.discriminatedUnion("behavior", [
        z.object({ behavior: z.literal("allow"), scope: z.enum(["once", "session"]).optional() }),
        z.object({ behavior: z.literal("deny"), message: z.string().min(1) }),
      ]),
    }),
    output: z.object({}),
  },
  // 질문 답 (AskUserQuestion, M0-S15): 질문 문장 → 답. skip이면 답하지 않고 넘김
  "chat.answer": {
    input: z.object({
      requestId: z.string(),
      answer: z.union([
        z.object({ skip: z.literal(true) }),
        z.object({
          answers: z.record(z.string(), z.string()),
          annotations: z.record(z.string(), z.object({ notes: z.string().optional() })).optional(),
        }),
      ]),
    }),
    output: z.object({}),
  },
  // 컨텍스트 구성 (/context): 진행 중인 세션이 없으면 null
  "chat.contextUsage": { input: z.object({}), output: z.custom<ContextBreakdown>().nullable() },
  "chat.stop": { input: z.object({}), output: z.object({ undelivered: z.array(UserMessageInputSchema).readonly() }) },
  // 계정·CLI가 지원하는 모델 (M0-S4, 세션 시작 후 채워짐)
  // cwd가 있으면 세션 전에도 목록을 받아 옴 (UX 3, 메시지 없는 확인 쿼리)
  "chat.models": { input: z.object({ cwd: CwdSchema.optional() }), output: z.array(ModelOptionSchema).readonly() },
  // 사용할 수 있는 출력 스타일 이름 (기본 제공 + 사용자·프로젝트·플러그인, chat.models와 함께 채워짐)
  "chat.outputStyles": { input: z.object({}), output: z.array(z.string()).readonly() },
  // 대화 목록 (M3-01, SDK listSessions·getSessionInfo, 최근 수정 순)
  "sessions.list": { input: z.object({ cwd: CwdSchema }), output: z.array(SessionSummarySchema).readonly() },
  "sessions.info": {
    input: z.object({ cwd: CwdSchema, sessionId: z.string().min(1) }),
    output: SessionSummarySchema.nullable(),
  },
  // 대화 복제해서 분기 (SS-06, 목업 10-04): SDK forkSession — 같은 기록을 새 세션으로 복사(원본은 그대로), 새 세션 id
  "sessions.fork": {
    input: z.object({
      cwd: CwdSchema,
      sessionId: z.string().min(1),
      title: z.string().min(1).max(200),
      // 그 메시지까지만 복제 (새 작업 공간으로 분기, 설계 6.6)
      upToMessageId: z.string().min(1).optional(),
    }),
    output: z.object({ sessionId: z.string() }),
  },
  // 사용량 대시보드 (US-05, 목업 11-08): 로컬 JSONL 집계, 기간 7일·30일
  "usage.report": {
    // cwd: 프로젝트별 표에서 고른 프로젝트만 (없으면 전부)
    // root: 열린 작업 공간 (AI 작성 비중은 이 폴더 기록만, HB-03)
    input: z.object({
      days: z.union([z.literal(7), z.literal(30)]),
      cwd: z.string().nullable().optional(),
      root: z.string().nullable().optional(),
    }),
    // habits: 작업 습관 (HB-01, cwd 필터를 따름) · rootHabits: root 기록만 (root가 없으면 null)
    output: z.custom<UsageReport & { readonly habits: HabitReport; readonly rootHabits: HabitReport | null }>(),
  },
  // 작업 공간 이름 생성 (설계 6.1): 한글 설명 → 영어 slug, 만들지 못하면 null
  "workspace.slug": {
    input: z.object({ cwd: CwdSchema, text: z.string().min(1).max(4000) }),
    output: z.object({ slug: z.string().nullable() }),
  },
  // 리뷰 스킬 모델 제안 (R3): 바뀐 파일·설치된 스킬 설명으로 0~2개, 실패하면 빈 목록
  "review.suggestSkills": {
    input: z.object({
      cwd: CwdSchema,
      changed: z.array(z.string().max(500)).max(500),
      skills: z.array(z.object({ name: z.string().max(200), description: z.string().max(2000) })).max(300),
      chosen: z.array(z.string().max(200)).max(50),
    }),
    output: z.object({ suggested: z.array(z.object({ name: z.string(), reason: z.string() })).readonly() }),
  },
  // 작업 계획 단계 초안: 목표 → 단계 3~7개·확정 사항, 실패하면 빈 초안
  "plan.draft": {
    input: z.object({ cwd: CwdSchema, goal: z.string().min(1).max(2000) }),
    output: z.object({
      steps: z.array(z.string().max(80)).max(7).readonly(),
      decisions: z.array(z.string().max(200)).max(10).readonly(),
    }),
  },
  // 커밋 메시지 생성 (M4-05): 메인 대화와 분리된 일회성 호출, 자동 커밋하지 않음
  "commit.generate": {
    input: z.object({
      cwd: CwdSchema,
      diff: z.string().min(1),
      stat: z.string(),
      recent: z.array(z.string()).max(20),
      model: z.string().min(1),
      rules: z.string(),
    }),
    output: z.object({ title: z.string(), body: z.string() }),
  },
  // 되감기 (M4-08, M0-S6): 미리보기(dryRun) → 파일·대화·둘 다
  "chat.rewindPreview": {
    input: z.object({ messageId: z.string().min(1) }),
    output: z.object({ files: z.array(z.string()).readonly(), insertions: z.number(), deletions: z.number() }),
  },
  "chat.rewind": {
    input: z.object({ messageId: z.string().min(1), mode: z.enum(["code", "conversation", "both"]) }),
    output: z.object({ sessionId: z.string().nullable() }),
  },
  // 백그라운드 작업 (M3-06, CH-14): 중지, 끝난 작업 출력(파일 끝 1MB, 작업 id로만 조회)
  "jobs.stop": { input: z.object({ taskId: z.string().min(1) }), output: z.object({}) },
  "jobs.output": { input: z.object({ taskId: z.string().min(1) }), output: z.object({ text: z.string() }) },
  // 실행 중인 Bash·서브에이전트 도구 호출을 백그라운드로 (M0-S15)
  "jobs.background": { input: z.object({ toolUseId: z.string().min(1) }), output: z.object({ moved: z.boolean() }) },
  // 스킬 팔레트 (M3-05, SK-01~04): 폴더 스캔 + 세션 명령, 터미널 전용 제외
  "skills.list": {
    input: z.object({ cwd: CwdSchema }),
    output: z
      .array(
        z.object({
          name: z.string(),
          description: z.string(),
          argumentHint: z.string(),
          source: z.enum(["user", "project", "plugin", "builtin", "app"]),
        }),
      )
      .readonly(),
  },
  // 지난 대화를 화면 이벤트로 재구성 (M3-03, 이어가기 전 표시). range로 일부 턴만 (긴 대화 숨김)
  "sessions.replay": {
    input: z.object({
      cwd: CwdSchema,
      sessionId: z.string().min(1),
      range: z
        .union([
          z.object({ last: z.number().int().positive() }),
          z.object({ before: z.string().min(1), limit: z.number().int().positive() }),
          z.object({ around: z.string().min(1), limit: z.number().int().positive() }),
        ])
        .optional(),
    }),
    output: z.custom<ReplayPage>(),
  },
  // 세션 프롬프트 목록 (긴 대화 탐색)
  "sessions.prompts": {
    input: z.object({ cwd: CwdSchema, sessionId: z.string().min(1) }),
    output: z.array(z.custom<PromptEntry>()).readonly(),
  },
} as const satisfies CommandMap;

export type AgentCommands = typeof agentCommands;
