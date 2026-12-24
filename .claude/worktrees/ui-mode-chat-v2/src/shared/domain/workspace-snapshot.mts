import { z } from "zod";
import { WorkspaceInfoSchema } from "./workspace.mts";
import { AgentStatusSummarySchema, SetupPhaseSchema } from "./workspace-status.mts";

// 창의 작업 공간 상태 (Main → 모든 화면, 레일·전환기·상태 바·개요가 같은 값으로 그림)

// 화면이 보고한 출시 단계 (레일 hover 카드·개요 카드 "커밋 › 푸시 › PR")
export const WorkspaceShipSchema = z.object({
  steps: z
    .array(
      z.object({
        kind: z.enum(["commit", "push", "pr"]),
        state: z.enum(["idle", "active", "done", "warn", "fail"]),
        label: z.string().max(120),
      }),
    )
    .max(3)
    .readonly(),
  uncommitted: z.number().int().min(0),
  // PR 병합됨 (보관 제안)
  merged: z.boolean(),
  // 기준 대비 바뀐 파일 (겹침 계산, 상한 500)
  changed: z.array(z.string().max(1000)).max(500).readonly(),
  // 터미널에서 감지한 dev 서버 포트
  ports: z.array(z.number().int()).max(10).readonly(),
  // 지금 브랜치 (detached면 null, 바뀌면 Main이 작업 공간 이름을 다시 맞춤)
  branch: z.string().max(200).nullable(),
  // 계획 줄 (목업 24-14): 목표·지금 단계·Claude 제안 수 — 개요 칸 머리·레일 점
  plan: z
    .object({ goal: z.string().max(200), where: z.string().max(120), suggestions: z.number().int().min(0) })
    .nullable()
    .optional(),
});
export type WorkspaceShip = z.infer<typeof WorkspaceShipSchema>;

export const WorkspaceRuntimeSchema = z.object({
  status: AgentStatusSummarySchema,
  // 뒤에서 턴이 끝났고 아직 들어가 보지 않음
  unseen: z.boolean(),
  setup: SetupPhaseSchema.nullable(),
  ship: WorkspaceShipSchema.nullable(),
  // 화면이 살아 있음 (휴면·아직 안 열림이면 false)
  open: z.boolean(),
  // 동시 응답 한도 차례 대기 순번
  queued: z.number().int().nullable(),
  // 다른 작업 공간과 겹치는 파일
  overlaps: z.array(z.object({ path: z.string(), with: z.array(z.string()).readonly() })).readonly(),
});
export type WorkspaceRuntime = z.infer<typeof WorkspaceRuntimeSchema>;

export const WorkspacesSnapshotSchema = z.object({
  // 저장소 폴더 루트 (Git 저장소가 아니거나 시작 화면이면 null)
  repo: z.string().nullable(),
  activeId: z.string(),
  // 들어간 기록 (가장 최근이 앞)
  history: z.array(z.string()).readonly(),
  // 레일 순서 (저장소 폴더 작업 공간도 같은 줄), 보관된 것 끝
  items: z.array(WorkspaceInfoSchema).readonly(),
  runtime: z.record(z.string(), WorkspaceRuntimeSchema),
  // 개요 화면이 열려 있음 (층 2 대신)
  overview: z.boolean(),
});
export type WorkspacesSnapshot = z.infer<typeof WorkspacesSnapshotSchema>;

export const EMPTY_SNAPSHOT: WorkspacesSnapshot = {
  repo: null,
  activeId: "main",
  history: [],
  items: [],
  runtime: {},
  overview: false,
};

// 만들기 진행 (6.1 진행 화면)
export const PREPARE_STEPS = ["branch", "folder", "copy", "setup", "prompt"] as const;
export type PrepareStepId = (typeof PREPARE_STEPS)[number];

export const PrepareStateSchema = z.object({
  id: z.string(),
  name: z.string(),
  branch: z.string(),
  base: z.string(),
  // 첫 프롬프트 (설정이 끝나면 화면이 보냄)
  prompt: z.string().nullable(),
  // 분기한 대화 (프로젝트를 열면 이어서 엶, 6.6)
  resume: z.string().nullable(),
  steps: z
    .array(
      z.object({
        step: z.enum(PREPARE_STEPS),
        status: z.enum(["pending", "running", "done", "warn", "failed", "skipped"]),
        message: z.string().max(2000).nullable(),
      }),
    )
    .readonly(),
  // 폴더가 준비되어 프로젝트를 열 수 있음
  root: z.string().nullable(),
  // 설정 스크립트 출력 끝부분
  log: z.array(z.string()).readonly(),
  // 만들기 실패 (E3·E7)
  failure: z.object({ kind: z.string(), message: z.string(), usedBy: z.string().nullable() }).nullable(),
  startedAt: z.number(),
});
export type PrepareState = z.infer<typeof PrepareStateSchema>;

// 진행 단계 문구
export const PREPARE_STEP_LABEL: Readonly<Record<PrepareStepId, string>> = {
  branch: "브랜치 만들기",
  folder: "폴더 만들기",
  copy: "파일 복사",
  setup: "설정 스크립트",
  prompt: "첫 프롬프트 보내기",
};

/**
 * 단계 하나 갱신 (순수 함수)
 */
export const withStep = (
  state: PrepareState,
  step: PrepareStepId,
  status: PrepareState["steps"][number]["status"],
  message: string | null = null,
): PrepareState => ({
  ...state,
  steps: state.steps.map((item) => (item.step === step ? { ...item, status, message: message ?? item.message } : item)),
});

// 새 진행 상태 (설정 스크립트가 없으면 그 단계는 건너뜀)
export const initialPrepare = (
  id: string,
  name: string,
  branch: string,
  base: string,
  hasSetup: boolean,
  prompt: string | null,
  now: number,
): PrepareState => ({
  id,
  name,
  branch,
  base,
  prompt,
  resume: null,
  steps: PREPARE_STEPS.map((step) => ({
    step,
    status: (step === "setup" && !hasSetup) || (step === "prompt" && prompt === null) ? "skipped" : "pending",
    message: null,
  })),
  root: null,
  log: [],
  failure: null,
  startedAt: now,
});

// 설정 로그 상한 (줄)
export const MAX_SETUP_LOG = 200;

export const appendLog = (state: PrepareState, lines: readonly string[]): PrepareState => ({
  ...state,
  log: [...state.log, ...lines].slice(-MAX_SETUP_LOG),
});
