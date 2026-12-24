import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  assistantMessage,
  imageToolResult,
  messageStart,
  rateLimit,
  resultMessage,
  streamBlock,
  thinkingTokens,
  toolResult,
  toolUse,
} from "./sdk-messages.mts";

type Msg = Record<string, unknown>;

// 시나리오가 쓰는 도구: SDK 메시지 내보내기, 승인 받기(canUseTool), 대기
export type ScenarioContext = {
  readonly cwd: string;
  // 이 query의 세션 id (resume이면 이어가는 대화 id)
  readonly sessionId: string;
  // 권한 모드 바꾸기 (계획 승인 뒤 Plan을 나가는 것처럼): status 메시지로 알림
  readonly setMode: (mode: string) => void;
  readonly emit: (message: Msg) => void;
  readonly approve: (
    toolName: string,
    input: Msg,
    toolUseId: string,
    // CLI 안전 힌트
    hints?: { readonly defaultToNo?: boolean; readonly suppressAlwaysAllowRule?: boolean },
  ) => Promise<{ behavior: string; message?: string; updatedInput?: Msg }>;
  readonly sleep: (ms: number) => Promise<void>;
  readonly aborted: () => boolean;
  // 중단될 때까지 대기
  readonly untilAborted: () => Promise<void>;
  // 파일을 쓰기 전 체크포인트 기록 (되감기, M4-08)
  readonly checkpoint?: (path: string) => Promise<void>;
  // 사용자가 이 도구 호출을 백그라운드로 옮길 때까지 대기 (M0-S15)
  readonly untilBackgrounded?: (toolUseId: string) => Promise<void>;
};

const emitAll = (ctx: ScenarioContext, messages: readonly Msg[]): void => messages.forEach(ctx.emit);

// 기본: 입력을 되돌려 주는 짧은 답
const echo = async (ctx: ScenarioContext, text: string): Promise<void> => {
  emitAll(ctx, [messageStart("m1"), ...streamBlock("m1", 0, "text", ["받은 메시지: ", text])]);
  ctx.emit(rateLimit());
  ctx.emit(resultMessage(`받은 메시지: ${text}`));
};

// Claude가 Bash로 커밋 (설계 4.9 Git 표식 "Claude"): 응답 중에 실제 git commit 후 잠시 머묾 (앱이 HEAD 변화를 보게)
const commitScenario = async (ctx: ScenarioContext): Promise<void> => {
  const git = (...args: string[]): void =>
    void execFileSync("git", ["-c", "user.email=fake@claude", "-c", "user.name=Claude", ...args], { cwd: ctx.cwd });
  writeFileSync(join(ctx.cwd, "claude-commit.txt"), `커밋 ${Date.now()}\n`);
  git("add", "claude-commit.txt");
  git("commit", "-qm", "[chore] Claude가 만든 커밋");
  emitAll(ctx, [messageStart("m1"), ...streamBlock("m1", 0, "text", ["커밋했습니다."])]);
  await ctx.sleep(1500);
  ctx.emit(resultMessage("커밋했습니다."));
};

// 표·코드가 있는 답 (목업 05-10 표·코드 블록): 오른쪽 정렬 숫자 열 + 코드 블록
const tableReply = async (ctx: ScenarioContext): Promise<void> => {
  const text = [
    "파일 크기입니다.",
    "",
    "| 파일 | 크기 |",
    "| --- | --: |",
    "| a.ts | 12 |",
    "| b.ts | 1,204 |",
    "",
    "```ts",
    "export const total = 1216;",
    "```",
  ].join("\n");
  emitAll(ctx, [messageStart("m1"), ...streamBlock("m1", 0, "text", [text])]);
  ctx.emit(rateLimit());
  ctx.emit(resultMessage(text));
};

// 제목이 있는 답 (목업 05-10 제목 위계): # · ### · #### 제목과 본문
const headingReply = async (ctx: ScenarioContext): Promise<void> => {
  const text = "# 큰 제목\n\n본문 문단입니다.\n\n### 원인\n\n원인 설명입니다.\n\n#### 세부 사항\n\n세부 내용입니다.";
  emitAll(ctx, [messageStart("m1"), ...streamBlock("m1", 0, "text", [text])]);
  ctx.emit(rateLimit());
  ctx.emit(resultMessage(text));
};

// 오래 생각하기 (목업 05-05 "N초 동안 생각함"): thinking 조각이 1.1초 간격으로 세 번 → 답
const longThinking = async (ctx: ScenarioContext): Promise<void> => {
  const [start, first, second, third, stop] = streamBlock("m1", 0, "thinking", [
    "요구 사항을 ",
    "하나씩 따져 ",
    "봅니다.",
  ]);
  emitAll(ctx, [messageStart("m1"), ...(start && first ? [start, first] : [])]);
  await ctx.sleep(1100);
  second && ctx.emit(second);
  await ctx.sleep(1100);
  emitAll(ctx, third && stop ? [third, stop] : []);
  emitAll(ctx, streamBlock("m1", 1, "text", ["다 생각했습니다."]));
  ctx.emit(rateLimit());
  ctx.emit(resultMessage("다 생각했습니다."));
};

// 160×100 PNG (체크무늬): 도구 결과 이미지 축소본·원본 확인용
const SAMPLE_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAKAAAABkCAIAAACO1KzYAAABD0lEQVR42u3csQkAIAxFwQzmHoKLuKIruE12SJEiHNh/eNcG499dfuu88rPbsxtCAxYasNCAAQO2C9guYLuAAQsNWGjAQgO2C9guYLuAAQsNWGjAQgMG3Aos1uxdwICFBiw0YMCA7QK2C9guYMBCAxYasNCA7QK2C9guYMBCAxYasNCAAfcCi+WqUmjAQgMGDNguYLuA7QIGLDRgoQELDdguYLuA7QIGLDRgoQELDRgwYLv+ybLrqtIuYMBCAxYasNCA7QK2C9guYMBCAxYasNCA7QK2C9guYMBCAxYasND+yYLkqtIuYLuA7QIGLDRgoQELDdguYLuA7QIGLDRgoQELDRgwYLuA7QIGLPTo3QT7kmHDeJNQhAAAAABJRU5ErkJggg==";

// 스크린샷 (도구 결과 이미지 · 블록마다 thinking 토큰 · 간결히 보기 묶음): 생각 → 명령 → 생각 → 캡처 → 생각 → 답
const screenshotScenario = async (ctx: ScenarioContext): Promise<void> => {
  const think = async (id: string, tokens: readonly number[]): Promise<void> => {
    emitAll(ctx, [messageStart(id), ...streamBlock(id, 0, "thinking", ["화면을 ", "확인합니다."])]);
    emitAll(ctx, tokens.map(thinkingTokens));
    await ctx.sleep(200);
  };
  await think("m1", [50, 120]);
  ctx.emit(
    assistantMessage("m1", [toolUse("tu-shot-cmd", "Bash", { command: "npm run dev", description: "앱 실행" })]),
  );
  ctx.emit(toolResult("tu-shot-cmd", "ready on :5173"));
  await think("m2", [40, 260]);
  ctx.emit(assistantMessage("m2", [toolUse("tu-shot", "mcp__browser__screenshot", {})]));
  await ctx.sleep(300);
  ctx.emit(imageToolResult("tu-shot", "캡처했습니다.", SAMPLE_PNG));
  await think("m3", [30, 80]);
  emitAll(ctx, streamBlock("m3", 1, "text", ["스크린샷을 확인했습니다."]));
  ctx.emit(rateLimit());
  ctx.emit(resultMessage("스크린샷을 확인했습니다."));
};

// 로그인 만료 (실제 녹화 logged-out과 같은 모양): assistant error + CLI 영어 안내, 오류 result
const authExpired = async (ctx: ScenarioContext): Promise<void> => {
  ctx.emit({
    ...assistantMessage("m1", [{ type: "text", text: "Not logged in · Please run /login" }]),
    error: "authentication_failed",
  });
  ctx.emit({
    type: "result",
    subtype: "success",
    is_error: true,
    result: "Not logged in · Please run /login",
    usage: {},
    total_cost_usd: 0,
  });
};

/**
 * M2 출구 시나리오: thinking·텍스트 스트림 → Read 한 줄 → Edit 승인(허용) → Bash 승인(거부) → 중단 대기
 */
const loginForm = async (ctx: ScenarioContext): Promise<void> => {
  emitAll(ctx, [messageStart("m1"), ...streamBlock("m1", 0, "thinking", ["폼 구조를 ", "먼저 확인합니다."])]);
  await ctx.sleep(30);
  emitAll(ctx, streamBlock("m1", 1, "text", ["로그인 폼을 ", "만들겠습니다. ", "먼저 기존 파일을 읽습니다."]));
  ctx.emit(rateLimit());
  const read = toolUse("tu-read", "Read", { file_path: `${ctx.cwd}/src/greet.ts` });
  ctx.emit(assistantMessage("m1", [read]));
  ctx.emit(toolResult("tu-read", "1\texport const greet = (name: string): string => `hello, ${name}`;"));

  const editInput = {
    file_path: `${ctx.cwd}/src/login.ts`,
    old_string: "",
    new_string: "export const LoginForm = () => null;\n",
  };
  emitAll(ctx, [messageStart("m2"), ...streamBlock("m2", 0, "text", ["로그인 폼 파일을 만듭니다."])]);
  ctx.emit(assistantMessage("m2", [toolUse("tu-edit", "Edit", editInput)]));
  const edit = await ctx.approve("Edit", editInput, "tu-edit");
  ctx.emit(
    edit.behavior === "allow"
      ? toolResult("tu-edit", "The file has been updated.")
      : toolResult("tu-edit", edit.message ?? "거부됨", true),
  );
  if (ctx.aborted()) return;

  const bashInput = { command: "npm test -- login", description: "로그인 테스트 실행" };
  emitAll(ctx, [messageStart("m3"), ...streamBlock("m3", 0, "text", ["테스트를 실행하겠습니다."])]);
  ctx.emit(assistantMessage("m3", [toolUse("tu-bash", "Bash", bashInput)]));
  const bash = await ctx.approve("Bash", bashInput, "tu-bash");
  ctx.emit(
    bash.behavior === "allow"
      ? toolResult("tu-bash", "1 passing")
      : toolResult("tu-bash", bash.message ?? "거부됨", true),
  );
  if (ctx.aborted()) return;

  emitAll(ctx, [
    messageStart("m4"),
    ...streamBlock("m4", 0, "text", [
      bash.behavior === "allow"
        ? "테스트가 통과했습니다."
        : `알겠습니다. ${bash.message ?? ""} 이어서 정리하겠습니다...`,
    ]),
  ]);
  // 사용자가 Esc로 중단할 때까지 진행 중 상태 유지
  await ctx.untilAborted();
};

// 긴 스트림 (중단·스크롤 확인용)
const longStream = async (ctx: ScenarioContext): Promise<void> => {
  ctx.emit(messageStart("m1"));
  emitAll(
    ctx,
    streamBlock(
      "m1",
      0,
      "text",
      Array.from({ length: 40 }, (_, index) => `문단 ${index + 1}. 긴 응답을 스트리밍합니다.\n\n`),
    ),
  );
  await ctx.untilAborted();
};

// 작업 목록 (TodoWrite, CH-11)
const todoScenario = async (ctx: ScenarioContext): Promise<void> => {
  const todos = [
    { content: "요구사항 정리", status: "completed", activeForm: "요구사항 정리 중" },
    { content: "로그인 폼 구현", status: "in_progress", activeForm: "로그인 폼 구현 중" },
    { content: "테스트 작성", status: "pending", activeForm: "테스트 작성 중" },
  ];
  ctx.emit(assistantMessage("m1", [toolUse("tu-todo", "TodoWrite", { todos })]));
  ctx.emit(toolResult("tu-todo", "Todos have been modified successfully."));
  emitAll(ctx, [messageStart("m2"), ...streamBlock("m2", 0, "text", ["계획을 세웠습니다."])]);
  ctx.emit(resultMessage("계획을 세웠습니다."));
};

const system = (subtype: string, fields: Msg): Msg => ({ type: "system", subtype, session_id: "fake", ...fields });

// 백그라운드 작업 (CH-14, M0-S9): dev 서버는 중지할 때까지 실행, sleep은 곧 끝나고 출력 파일을 남김
const backgroundScenario = async (ctx: ScenarioContext): Promise<void> => {
  const tasks = [
    { task_id: "bg-dev", task_type: "local_bash", description: "npm run dev" },
    { task_id: "bg-sleep", task_type: "local_bash", description: "sleep 1 && echo done-bg" },
  ];
  // 실제 CLI처럼 Bash 결과에 실행 중 출력 파일 (개발 서버 주소가 그 안에)
  const devOutput = join(tmpdir(), `ade-fake-dev-${Date.now()}.log`);
  await writeFile(devOutput, "> vite\n\n  Local:   http://localhost:5173/\n");
  ctx.emit(assistantMessage("m0", [toolUse("tu-dev", "Bash", { command: "npm run dev", run_in_background: true })]));
  ctx.emit(
    toolResult("tu-dev", `Command running in background with ID: bg-dev. Output is being written to: ${devOutput}`),
  );
  ctx.emit(system("background_tasks_changed", { tasks }));
  emitAll(ctx, [messageStart("m1"), ...streamBlock("m1", 0, "text", ["백그라운드로 실행했습니다."])]);
  ctx.emit(resultMessage("백그라운드로 실행했습니다."));
  // 턴이 끝난 뒤 완료 알림 (실제 SDK처럼 사용자 입력 없이 도착)
  await ctx.sleep(300);
  const outputFile = join(tmpdir(), `ade-fake-job-${Date.now()}.log`);
  await writeFile(outputFile, "done-bg\n");
  ctx.emit(system("background_tasks_changed", { tasks: [tasks[0]] }));
  ctx.emit(
    system("task_notification", {
      task_id: "bg-sleep",
      status: "completed",
      output_file: outputFile,
      summary: 'Background command "sleep 1 && echo done-bg" completed (exit code 0)',
    }),
  );
};

// 백그라운드 테스트 실패 (목업 14-08): 개발 서버는 계속 돌고, 백그라운드로 돌린 테스트는 종료 코드 1로 끝남
const backgroundFailScenario = async (ctx: ScenarioContext): Promise<void> => {
  const tasks = [
    { task_id: "bg-serve", task_type: "local_bash", description: "npm run serve" },
    { task_id: "bg-test", task_type: "local_bash", description: "npm test" },
  ];
  ctx.emit(
    assistantMessage("m0", [
      toolUse("tu-serve", "Bash", { command: "npm run serve", run_in_background: true }),
      toolUse("tu-test", "Bash", { command: "npm test", run_in_background: true }),
    ]),
  );
  ctx.emit(toolResult("tu-serve", "Command running in background with ID: bg-serve."));
  ctx.emit(toolResult("tu-test", "Command running in background with ID: bg-test."));
  ctx.emit(system("background_tasks_changed", { tasks }));
  emitAll(ctx, [messageStart("m1"), ...streamBlock("m1", 0, "text", ["서버와 테스트를 백그라운드로 실행했습니다."])]);
  ctx.emit(resultMessage("서버와 테스트를 백그라운드로 실행했습니다."));
  await ctx.sleep(300);
  const outputFile = join(tmpdir(), `ade-fake-test-${Date.now()}.log`);
  await writeFile(outputFile, "FAIL src/greet.test.ts\n");
  ctx.emit(system("background_tasks_changed", { tasks: [tasks[0]] }));
  ctx.emit(
    system("task_notification", {
      task_id: "bg-test",
      status: "failed",
      output_file: outputFile,
      summary: 'Background command "npm test" failed with exit code 1',
    }),
  );
};

// TaskCreate 결과: 실제 CLI처럼 구조화 결과에 작업 id
const taskCreated = (toolUseId: string, id: string, subject: string): Msg => ({
  ...toolResult(toolUseId, `Task #${id} created successfully: ${subject}`),
  tool_use_result: { task: { id, subject } },
});

const taskUpdate = (ctx: ScenarioContext, messageId: string, toolUseId: string, input: Msg): void => {
  ctx.emit(assistantMessage(messageId, [toolUse(toolUseId, "TaskUpdate", input)]));
  ctx.emit(toolResult(toolUseId, `Updated task #${String(input["taskId"])} status`));
};

/**
 * 질문 (AskUserQuestion, M0-S15): 작업 2개 만들기 → 질문 → 답에 따라 HTML 결과물 쓰기
 * 건너뛰면 질문 없이 기본값으로 진행
 */
// multi: 여러 개 고르는 질문을 하나 더 (질문 2개 카드)
const questionScenario = async (ctx: ScenarioContext, multi = false): Promise<void> => {
  const subjects = ["색 고르기", "결과 페이지 만들기"];
  subjects.forEach((subject, index) => {
    const id = `tu-task-${index + 1}`;
    ctx.emit(assistantMessage(`mt${index}`, [toolUse(id, "TaskCreate", { subject, description: subject })]));
    ctx.emit(taskCreated(id, String(index + 1), subject));
  });
  taskUpdate(ctx, "mu1", "tu-update-1", { taskId: "1", status: "in_progress" });
  const question = "어떤 색으로 만들까요?";
  const input = {
    questions: [
      {
        question,
        header: "색",
        multiSelect: false,
        options: [
          { label: "빨강", description: "따뜻한 느낌", preview: "## 빨강\n\n`#E5484D`" },
          { label: "파랑", description: "차분한 느낌" },
        ],
      },
      ...(multi
        ? [
            {
              question: "페이지에 무엇을 넣을까요?",
              header: "구성",
              multiSelect: true,
              options: [
                { label: "제목", description: "큰 제목 한 줄" },
                { label: "설명 문단", description: "색에 대한 짧은 설명" },
                { label: "색 견본", description: "선택한 색의 사각형" },
              ],
            },
          ]
        : []),
    ],
  };
  ctx.emit(assistantMessage("mq", [toolUse("tu-ask", "AskUserQuestion", input)]));
  const answer = await ctx.approve("AskUserQuestion", input, "tu-ask");
  if (ctx.aborted()) return;
  const answers = (answer.updatedInput?.["answers"] ?? {}) as Record<string, string>;
  const color = answers[question] ?? "기본색";
  ctx.emit(
    answer.behavior === "allow"
      ? toolResult("tu-ask", `Your questions have been answered: "${question}"="${color}".`)
      : toolResult("tu-ask", answer.message ?? "건너뜀", true),
  );
  taskUpdate(ctx, "mu2", "tu-update-2", { taskId: "1", status: "completed" });
  const path = join(ctx.cwd, "color.html");
  const content = `<!doctype html>\n<h1>${color}</h1>\n`;
  ctx.emit(assistantMessage("mw", [toolUse("tu-color", "Write", { file_path: path, content })]));
  await ctx.checkpoint?.(path);
  await writeFile(path, content);
  ctx.emit(toolResult("tu-color", `File created successfully at: ${path}`));
  taskUpdate(ctx, "mu3", "tu-update-3", { taskId: "2", status: "completed" });
  const text = `${color}으로 color.html을 만들었습니다.`;
  emitAll(ctx, [messageStart("m9"), ...streamBlock("m9", 0, "text", [text])]);
  ctx.emit(resultMessage(text));
};

/**
 * 서브에이전트 (M0-S15): 포그라운드로 시작 → 사용자가 "백그라운드로" → 턴은 끝나고 작업은 이어서 완료
 * 옮기지 않으면 잠시 뒤 포그라운드로 끝남
 */
const agentScenario = async (ctx: ScenarioContext): Promise<void> => {
  const taskId = "ag-1";
  const description = "코드 구조 조사";
  const input = { description, subagent_type: "Explore", prompt: "src 구조를 정리해 줘" };
  ctx.emit(assistantMessage("ma", [toolUse("tu-agent", "Agent", input)]));
  ctx.emit(
    system("task_started", {
      task_id: taskId,
      tool_use_id: "tu-agent",
      description,
      subagent_type: "Explore",
      task_type: "local_agent",
      is_backgrounded: false,
    }),
  );
  const usage = { total_tokens: 4200, tool_uses: 3, duration_ms: 1500 };
  ctx.emit(
    system("task_progress", {
      task_id: taskId,
      description,
      summary: "src 폴더 읽는 중",
      usage,
      last_tool_name: "Read",
    }),
  );
  const moved = await Promise.race([
    ctx.untilBackgrounded?.("tu-agent").then(() => true) ?? new Promise<boolean>(() => undefined),
    ctx.sleep(8000).then(() => false),
  ]);
  if (ctx.aborted()) return;
  const finish = (): void => {
    ctx.emit(system("task_updated", { task_id: taskId, patch: { status: "completed", end_time: Date.now() } }));
    ctx.emit(system("background_tasks_changed", { tasks: [] }));
    ctx.emit(
      system("task_notification", {
        task_id: taskId,
        tool_use_id: "tu-agent",
        status: "completed",
        output_file: null,
        summary: "src는 main·preload·renderer·hosts로 나뉩니다.",
        usage: { ...usage, total_tokens: 9800, tool_uses: 7 },
      }),
    );
  };
  if (!moved) {
    finish();
    ctx.emit(toolResult("tu-agent", "src는 main·preload·renderer·hosts로 나뉩니다."));
    ctx.emit(resultMessage("조사를 마쳤습니다."));
    return;
  }
  ctx.emit(system("task_updated", { task_id: taskId, patch: { is_backgrounded: true } }));
  ctx.emit(system("background_tasks_changed", { tasks: [{ task_id: taskId, task_type: "local_agent", description }] }));
  ctx.emit(toolResult("tu-agent", "Agent is running in the background."));
  const text = "조사는 백그라운드에서 이어집니다.";
  emitAll(ctx, [messageStart("mb"), ...streamBlock("mb", 0, "text", [text])]);
  ctx.emit(resultMessage(text));
  await ctx.sleep(400);
  ctx.emit(
    system("task_progress", {
      task_id: taskId,
      description,
      summary: "의존 관계 정리 중",
      usage,
      last_tool_name: "Grep",
    }),
  );
  await ctx.sleep(600);
  finish();
};

// 병렬 서브에이전트 (목업 14-16): 한 메시지에 셋을 띄우고 하나가 먼저 끝남 → 묶음 줄·진행 "3개 중 1개 완료"
const parallelAgentsScenario = async (ctx: ScenarioContext): Promise<void> => {
  const agents = [
    { id: "pa-1", description: "렌더러 구조 조사", subagentType: "Explore" },
    { id: "pa-2", description: "호스트 구조 조사", subagentType: "Explore" },
    { id: "pa-3", description: "테스트 현황 조사", subagentType: "general-purpose" },
  ];
  ctx.emit(
    assistantMessage(
      "mpa",
      agents.map((agent) =>
        toolUse(`tu-${agent.id}`, "Agent", {
          description: agent.description,
          subagent_type: agent.subagentType,
          prompt: `${agent.description}해 줘`,
        }),
      ),
    ),
  );
  agents.forEach((agent) =>
    ctx.emit(
      system("task_started", {
        task_id: agent.id,
        tool_use_id: `tu-${agent.id}`,
        description: agent.description,
        subagent_type: agent.subagentType,
        task_type: "local_agent",
        is_backgrounded: false,
      }),
    ),
  );
  // 서브에이전트 하나 끝내기: 상태·알림·도구 결과
  const finish = (agent: (typeof agents)[number]): void => {
    ctx.emit(system("task_updated", { task_id: agent.id, patch: { status: "completed", end_time: Date.now() } }));
    ctx.emit(
      system("task_notification", {
        task_id: agent.id,
        tool_use_id: `tu-${agent.id}`,
        status: "completed",
        output_file: null,
        summary: `${agent.description} 완료`,
        usage: { total_tokens: 3000, tool_uses: 4, duration_ms: 1000 },
      }),
    );
    ctx.emit(toolResult(`tu-${agent.id}`, `${agent.description}를 마쳤습니다.`));
  };
  await ctx.sleep(1500);
  if (ctx.aborted()) return;
  agents.slice(0, 1).forEach(finish);
  await ctx.sleep(5000);
  if (ctx.aborted()) return;
  agents.slice(1).forEach(finish);
  const text = "세 갈래 조사를 마쳤습니다.";
  emitAll(ctx, [messageStart("mpb"), ...streamBlock("mpb", 0, "text", [text])]);
  ctx.emit(resultMessage(text));
};

// 파일 만들기 (턴 변경 요약, M4-06): 실제 CLI처럼 파일을 쓰고 성공 결과
const writeFileScenario = async (ctx: ScenarioContext, text: string): Promise<void> => {
  const path = join(ctx.cwd, "src", "hello.ts");
  // "파일 만들기 v2" → version = "v2"
  const version = text.replace("파일 만들기", "").trim() || "v1";
  const content = `export const a = 1;\nexport const version = "${version}";\nexport const c = 3;\n`;
  ctx.emit(assistantMessage("m1", [toolUse("tu-write", "Write", { file_path: path, content })]));
  await ctx.checkpoint?.(path);
  await writeFile(path, content);
  ctx.emit(toolResult("tu-write", `File created successfully at: ${path}`));
  emitAll(ctx, [messageStart("m2"), ...streamBlock("m2", 0, "text", ["파일을 만들었습니다."])]);
  ctx.emit(resultMessage("파일을 만들었습니다."));
};

// 계획 모드 계획 파일: 실제 CLI처럼 프로젝트 안 계획 폴더(plansDirectory)에 씀
const planFileScenario = async (ctx: ScenarioContext): Promise<void> => {
  const path = join(ctx.cwd, ".claude", "plans", "quiet-fox.md");
  const content = "# 인사 기능 계획\n\n1. greet.ts에 인사말 추가\n2. 테스트 추가\n";
  ctx.emit(assistantMessage("m1", [toolUse("tu-plan", "Write", { file_path: path, content })]));
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
  ctx.emit(toolResult("tu-plan", `File created successfully at: ${path}`));
  emitAll(ctx, [messageStart("m2"), ...streamBlock("m2", 0, "text", ["계획을 세웠습니다."])]);
  ctx.emit(resultMessage("계획을 세웠습니다."));
};

// 사용량 (M5-01): 경고 기준을 넘거나 한도에 도달한 rate_limit_event
// utilization: 경고 86% · 위험 96%(모델 전환 제안, 목업 11-06)
const usageScenario = async (ctx: ScenarioContext, limited: boolean, utilization = 0.86): Promise<void> => {
  ctx.emit(rateLimit(limited ? 1 : utilization, limited ? "rejected" : "allowed"));
  emitAll(ctx, [
    messageStart("m1"),
    ...streamBlock("m1", 0, "text", [limited ? "한도에 도달했습니다." : "사용량이 많습니다."]),
  ]);
  ctx.emit(resultMessage("ok"));
};

// 코드 카드 (UX 1): 30줄 TS 펜스(줄 번호·접기) + 인라인 코드
const codeScenario = async (ctx: ScenarioContext): Promise<void> => {
  // 40줄: 24줄 + 16줄 접힘 (8줄 미만이면 접지 않는 규칙을 넘김)
  const body = Array.from({ length: 40 }, (_, index) => `export const value${index + 1} = ${index + 1};`).join("\n");
  const text = `\`value\` 상수를 만듭니다.\n\n\`\`\`ts\n${body}\n\`\`\`\n\n끝입니다.`;
  emitAll(ctx, [messageStart("m1"), ...streamBlock("m1", 0, "text", [text])]);
  ctx.emit(resultMessage(text));
};

// 도구가 많은 긴 턴 (성능 측정): "도구 많이 200" → Edit 200회 뒤 긴 본문을 조금씩 스트리밍
const manyToolsScenario = async (ctx: ScenarioContext, text: string): Promise<void> => {
  const count = Number(/\d+/.exec(text)?.[0] ?? 50);
  const body = (label: string): string =>
    Array.from({ length: 12 }, (_, line) => `export const ${label}${line} = ${line};`).join("\n");
  await Array.from({ length: count }, (_, index) => index).reduce<Promise<void>>(async (previous, index) => {
    await previous;
    const id = `tu-many-${index}`;
    const input = {
      file_path: `${ctx.cwd}/src/many-${index}.ts`,
      old_string: body("before"),
      new_string: body("after"),
    };
    emitAll(ctx, [
      messageStart(`mt-${index}`),
      ...streamBlock(`mt-${index}`, 0, "text", [`${index + 1}번째 파일을 고칩니다.`]),
    ]);
    ctx.emit(assistantMessage(`mt-${index}`, [toolUse(id, "Edit", input)]));
    ctx.emit(toolResult(id, "The file has been updated."));
    await ctx.sleep(2);
  }, Promise.resolve());
  // 도구가 쌓인 뒤의 본문 스트리밍: 프레임마다 턴 전체가 다시 그려지는 구간
  ctx.emit(messageStart("mt-final"));
  ctx.emit({
    type: "stream_event",
    parent_tool_use_id: null,
    event: { type: "content_block_start", index: 0, content_block: { type: "text" } },
  });
  await Array.from({ length: 400 }, (_, index) => index).reduce<Promise<void>>(async (previous, index) => {
    await previous;
    ctx.emit({
      type: "stream_event",
      parent_tool_use_id: null,
      event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: `정리 ${index + 1}. ` } },
    });
    await ctx.sleep(5);
  }, Promise.resolve());
  emitAll(ctx, streamBlock("mt-final", 1, "text", ["\n\n도구 턴 끝"]));
  ctx.emit(resultMessage("도구 턴 끝"));
};

// 긴 명령 (자동 스크롤): 화면을 채우는 본문 → Bash 결과가 늦게 도착 → 느린 스트리밍 (중간에 위로 올려 볼 시간)
const longCommandScenario = async (ctx: ScenarioContext): Promise<void> => {
  emitAll(ctx, [
    messageStart("m1"),
    ...streamBlock(
      "m1",
      0,
      "text",
      Array.from({ length: 30 }, (_, index) => `문단 ${index + 1}. 명령 전에 설명합니다.\n\n`),
    ),
  ]);
  const bashInput = { command: "npm run build", description: "빌드 실행" };
  ctx.emit(assistantMessage("m1", [toolUse("tu-long-bash", "Bash", bashInput)]));
  await ctx.sleep(300);
  ctx.emit(toolResult("tu-long-bash", Array.from({ length: 20 }, (_, index) => `build line ${index + 1}`).join("\n")));
  ctx.emit(messageStart("m2"));
  ctx.emit({
    type: "stream_event",
    parent_tool_use_id: null,
    event: { type: "content_block_start", index: 0, content_block: { type: "text" } },
  });
  await Array.from({ length: 60 }, (_, index) => index).reduce<Promise<void>>(async (previous, index) => {
    await previous;
    ctx.emit({
      type: "stream_event",
      parent_tool_use_id: null,
      event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: `정리 ${index + 1}.\n\n` } },
    });
    await ctx.sleep(50);
  }, Promise.resolve());
  emitAll(ctx, streamBlock("m2", 1, "text", ["명령 턴 끝"]));
  ctx.emit(resultMessage("명령 턴 끝"));
};

// 긴 답변 (고정 헤더): 화면보다 긴 본문을 바로 끝냄. 프롬프트마다 문단에 번호를 붙여 어느 턴인지 구분
const longAnswerScenario = async (ctx: ScenarioContext, text: string): Promise<void> => {
  const label = text.trim();
  const paragraphs = Array.from({ length: 30 }, (_, index) => `${label} 답 ${index + 1}.\n\n`);
  emitAll(ctx, [messageStart("m1"), ...streamBlock("m1", 0, "text", paragraphs)]);
  ctx.emit(resultMessage(paragraphs.join("")));
};

// HTML 만들기 (백로그 7): 프로젝트에 demo.html을 쓰고 본문에 상대 경로 링크
const htmlScenario = async (ctx: ScenarioContext): Promise<void> => {
  const path = join(ctx.cwd, "demo.html");
  const content = "<!doctype html>\n<h1>demo</h1>\n";
  ctx.emit(assistantMessage("m1", [toolUse("tu-html", "Write", { file_path: path, content })]));
  await ctx.checkpoint?.(path);
  await writeFile(path, content);
  ctx.emit(toolResult("tu-html", `File created successfully at: ${path}`));
  const text = "[demo.html](demo.html) 페이지를 만들었습니다.";
  emitAll(ctx, [messageStart("m2"), ...streamBlock("m2", 0, "text", [text])]);
  ctx.emit(resultMessage(text));
};

/**
 * 한참 일하다 승인을 요청 (사용자가 다른 곳에서 입력 중일 때 카드가 나타나는 경우)
 */
const delayedApproval = async (ctx: ScenarioContext): Promise<void> => {
  emitAll(ctx, [messageStart("m1"), ...streamBlock("m1", 0, "text", ["작업을 진행합니다."])]);
  await ctx.sleep(1500);
  const editInput = { file_path: `${ctx.cwd}/src/later.ts`, old_string: "", new_string: "export {};\n" };
  ctx.emit(assistantMessage("m1", [toolUse("tu-late", "Edit", editInput)]));
  const edit = await ctx.approve("Edit", editInput, "tu-late");
  ctx.emit(
    edit.behavior === "allow"
      ? toolResult("tu-late", "The file has been updated.")
      : toolResult("tu-late", edit.message ?? "거부됨", true),
  );
};

// MCP 도구 승인: 앱 밖(GitHub)에서 일을 하므로 무엇을 어떤 인자로 하는지 카드에서 판단
const mcpApproval = async (ctx: ScenarioContext): Promise<void> => {
  const input = { repo: "acme/web", title: "로그인 버그", body: "토큰 만료 시 로그인 화면으로 돌아가지 않음" };
  ctx.emit(assistantMessage("m1", [toolUse("tu-mcp", "mcp__github__create_issue", input)]));
  const decision = await ctx.approve("mcp__github__create_issue", input, "tu-mcp");
  ctx.emit(
    toolResult("tu-mcp", decision.behavior === "allow" ? "Issue #42 created" : "거부됨", decision.behavior !== "allow"),
  );
  ctx.emit(resultMessage("끝"));
};

// 위험 명령 승인 (R3, 목업 06-03): 체인 안 파괴 조각 밑줄 + 결과 경고. 결정만 받고 실행하지 않음
const destructiveApproval = async (ctx: ScenarioContext): Promise<void> => {
  const input = {
    command: "npm run build && rm -rf dist && git push --force",
    description: "빌드 결과 정리 후 강제 푸시",
  };
  ctx.emit(assistantMessage("m1", [toolUse("tu-r3", "Bash", input)]));
  const decision = await ctx.approve("Bash", input, "tu-r3");
  ctx.emit(
    decision.behavior === "allow"
      ? toolResult("tu-r3", "done")
      : toolResult("tu-r3", decision.message ?? "거부됨", true),
  );
  ctx.emit(resultMessage("끝"));
};

// 자동 거부(permission_denied) 한 건 뒤, 한 키로 승인되면 안 되는 승인 한 건. 결정만 받고 실행하지 않음
const guardedApproval = async (ctx: ScenarioContext): Promise<void> => {
  const denied = { command: "whoami", description: "사용자 확인" };
  const asked = { command: "npm publish", description: "패키지 배포" };
  ctx.emit(assistantMessage("m1", [toolUse("tu-denied", "Bash", denied)]));
  ctx.emit({
    type: "system",
    subtype: "permission_denied",
    tool_name: "Bash",
    tool_use_id: "tu-denied",
    decision_reason_type: "classifier",
    decision_reason: "계정 정보를 읽는 명령",
    message: "denied",
  });
  ctx.emit(toolResult("tu-denied", "denied", true));
  ctx.emit(assistantMessage("m2", [toolUse("tu-asked", "Bash", asked)]));
  const decision = await ctx.approve("Bash", asked, "tu-asked", { defaultToNo: true });
  ctx.emit(toolResult("tu-asked", decision.behavior === "allow" ? "done" : "거부됨", decision.behavior !== "allow"));
  ctx.emit(resultMessage("끝"));
};

// 병렬 도구 승인 두 건 (목업 06-06): canUseTool이 연달아 두 번 — 결정만 받고 실행하지 않음
const parallelApprovals = async (ctx: ScenarioContext): Promise<void> => {
  const write = { file_path: `${ctx.cwd}/src/form.css`, content: ".form { display: flex; }\n" };
  const bash = { command: "npm install zod --save", description: "폼 검증 라이브러리 설치" };
  ctx.emit(assistantMessage("m1", [toolUse("tu-pa-write", "Write", write), toolUse("tu-pa-bash", "Bash", bash)]));
  // 둘 다 대기 중이 되게 함께 기다리되, 호스트 처리 시간(Write는 파일 확인)과 상관없이 호출 순서를 고정
  const first = ctx.approve("Write", write, "tu-pa-write");
  await ctx.sleep(300);
  const decisions = await Promise.all([first, ctx.approve("Bash", bash, "tu-pa-bash")]);
  ["tu-pa-write", "tu-pa-bash"].forEach((id, index) =>
    ctx.emit(
      toolResult(
        id,
        decisions[index]?.behavior === "allow" ? "done" : "거부됨",
        decisions[index]?.behavior !== "allow",
      ),
    ),
  );
  ctx.emit(resultMessage("끝"));
};

// 열린 파일 편집 승인 (목업 06-01 에디터 배너): src/form.tsx의 한 줄을 세 줄로 — 결정만 받고 쓰지 않음
const editApproval = async (ctx: ScenarioContext): Promise<void> => {
  const input = {
    file_path: `${ctx.cwd}/src/form.tsx`,
    old_string: "  return null;",
    new_string: "  return (\n    <form />\n  );",
  };
  ctx.emit(assistantMessage("m1", [toolUse("tu-ea", "Edit", input)]));
  const decision = await ctx.approve("Edit", input, "tu-ea");
  ctx.emit(
    decision.behavior === "allow"
      ? toolResult("tu-ea", "The file has been updated.")
      : toolResult("tu-ea", decision.message ?? "거부됨", true),
  );
  ctx.emit(resultMessage("끝"));
};

// 승인 없이 실행된 위험 명령 (목업 06-10b, 전체 허용 모드처럼): 승인을 묻지 않고 바로 결과
const unapprovedDestructive = (ctx: ScenarioContext): Promise<void> => {
  ctx.emit(
    assistantMessage("m1", [toolUse("tu-bypass", "Bash", { command: "rm -rf dist", description: "빌드 결과 정리" })]),
  );
  ctx.emit(toolResult("tu-bypass", ""));
  ctx.emit(resultMessage("끝"));
  return Promise.resolve();
};

// Plan 모드의 계획 승인 (ExitPlanMode): 허용하면 실제 CLI처럼 Plan을 나가 기본 모드로
const planApproval = async (ctx: ScenarioContext): Promise<void> => {
  const input = { plan: "## 계획\n1. 로그인 폼 만들기\n2. 테스트 추가" };
  ctx.emit(assistantMessage("m1", [toolUse("tu-plan", "ExitPlanMode", input)]));
  const decision = await ctx.approve("ExitPlanMode", input, "tu-plan");
  decision.behavior === "allow" && ctx.setMode("default");
  ctx.emit(
    toolResult(
      "tu-plan",
      decision.behavior === "allow" ? "User has approved your plan." : "거부됨",
      decision.behavior !== "allow",
    ),
  );
  ctx.emit(resultMessage("계획을 시작합니다."));
};

// 승인이 필요한 Write (덮어쓰기/새 파일 구분 확인용): 결정만 받고 파일은 쓰지 않음
const writeApproval = async (ctx: ScenarioContext, relative: string): Promise<void> => {
  const input = { file_path: `${ctx.cwd}/${relative}`, content: "export const replaced = true;\n" };
  ctx.emit(assistantMessage("m1", [toolUse("tu-wa", "Write", input)]));
  const decision = await ctx.approve("Write", input, "tu-wa");
  ctx.emit(
    decision.behavior === "allow"
      ? toolResult("tu-wa", "The file has been written.")
      : toolResult("tu-wa", decision.message ?? "거부됨", true),
  );
  ctx.emit(resultMessage("끝"));
};

// API 재시도 (목업 05-08): 과부하 두 번 뒤 연결 — 재시도 안내가 "연결됨" 한 줄로 바뀌는지
const retryScenario = async (ctx: ScenarioContext): Promise<void> => {
  const retry = (attempt: number, delayMs: number) => ({
    type: "system",
    subtype: "api_retry",
    session_id: ctx.sessionId,
    attempt,
    max_retries: 10,
    retry_delay_ms: delayMs,
    error_status: 529,
    error: "overloaded",
  });
  ctx.emit(retry(1, 1000));
  await ctx.sleep(1200);
  ctx.emit(retry(2, 3000));
  await ctx.sleep(2000);
  emitAll(ctx, [messageStart("m1"), ...streamBlock("m1", 0, "text", ["연결되어 답합니다."])]);
  await ctx.sleep(1500);
  ctx.emit(resultMessage("연결되어 답합니다."));
};

// 자동 대화 압축: compact_boundary 뒤 응답
const compactScenario = async (ctx: ScenarioContext): Promise<void> => {
  ctx.emit({
    type: "system",
    subtype: "compact_boundary",
    session_id: ctx.sessionId,
    compact_metadata: { trigger: "auto", pre_tokens: 185_000, post_tokens: 12_000 },
  });
  emitAll(ctx, [messageStart("m1"), ...streamBlock("m1", 0, "text", ["요약한 대화로 이어갑니다."])]);
  ctx.emit(resultMessage("요약한 대화로 이어갑니다."));
};

// 한도 도달 후 6초 뒤 재개 (목업 11-07: 재개 시각이 지나면 배너·전송 막힘이 저절로 풀림)
const limitBriefly = async (ctx: ScenarioContext): Promise<void> => {
  ctx.emit(rateLimit(1, "rejected", Math.floor(Date.now() / 1000) + 6));
  emitAll(ctx, [messageStart("m1"), ...streamBlock("m1", 0, "text", ["한도에 도달했습니다."])]);
  ctx.emit(resultMessage("ok"));
};

// 컨텍스트가 거의 참 (92%) · 높음 (78%): 결과의 사용 토큰만 크게
const contextFilled = async (ctx: ScenarioContext, cacheRead: number): Promise<void> => {
  emitAll(ctx, [messageStart("m1"), ...streamBlock("m1", 0, "text", ["긴 대화입니다."])]);
  const result = resultMessage("긴 대화입니다.") as { usage: Record<string, unknown> };
  ctx.emit({
    ...result,
    usage: {
      ...result.usage,
      iterations: [{ input_tokens: 120, cache_read_input_tokens: cacheRead, cache_creation_input_tokens: 0 }],
    },
  });
};

// 사용자가 보낸 /compact (목업 05-13): 수동 압축 구분선 뒤 짧은 응답, 사용량은 평소로
const manualCompact = async (ctx: ScenarioContext): Promise<void> => {
  // 실제 CLI처럼 요약하는 동안 status compacting
  ctx.emit({ type: "system", subtype: "status", status: "compacting", session_id: ctx.sessionId });
  await ctx.sleep(1200);
  ctx.emit({ type: "system", subtype: "status", status: null, session_id: ctx.sessionId });
  ctx.emit({
    type: "system",
    subtype: "compact_boundary",
    session_id: ctx.sessionId,
    compact_metadata: { trigger: "manual", pre_tokens: 156_000, post_tokens: 20_000 },
  });
  emitAll(ctx, [messageStart("m1"), ...streamBlock("m1", 0, "text", ["대화를 요약했습니다."])]);
  ctx.emit(resultMessage("대화를 요약했습니다."));
};

// 훅 (CH-15): Bash 앞뒤 훅 통과 → 다음 Bash는 PreToolUse 훅이 종료 코드 2로 막음 (실제 CLI hook_started·hook_response 모양)
const hook = (phase: "started" | "response", id: string, name: string, extra: Record<string, unknown> = {}) => ({
  type: "system",
  subtype: phase === "started" ? "hook_started" : "hook_response",
  hook_id: id,
  hook_name: name,
  hook_event: name.split(":")[0],
  ...(phase === "response" ? { output: "", stdout: "", stderr: "", exit_code: 0, outcome: "success", ...extra } : {}),
});
const hookScenario = async (ctx: ScenarioContext): Promise<void> => {
  ctx.emit(messageStart("m1"));
  ctx.emit(assistantMessage("m1", [toolUse("tu-hook-ok", "Bash", { command: "npm run lint", description: "린트" })]));
  ctx.emit(hook("started", "h1", "PreToolUse:Bash"));
  ctx.emit(hook("response", "h1", "PreToolUse:Bash"));
  ctx.emit(toolResult("tu-hook-ok", "0 problems"));
  ctx.emit(hook("started", "h2", "PostToolUse:Bash"));
  ctx.emit(hook("response", "h2", "PostToolUse:Bash"));
  await ctx.sleep(50);
  ctx.emit(messageStart("m2"));
  ctx.emit(assistantMessage("m2", [toolUse("tu-hook-block", "Bash", { command: "rm -rf dist", description: "정리" })]));
  ctx.emit(hook("started", "h3", "PreToolUse:Bash"));
  ctx.emit(
    hook("response", "h3", "PreToolUse:Bash", {
      exit_code: 2,
      outcome: "error",
      stderr: "rm -rf는 이 저장소에서 막혀 있습니다.\n대신 npm run clean을 쓰세요.",
    }),
  );
  ctx.emit(toolResult("tu-hook-block", "PreToolUse:Bash hook error: rm -rf는 이 저장소에서 막혀 있습니다.", true));
  emitAll(ctx, [messageStart("m3"), ...streamBlock("m3", 0, "text", ["훅이 막아 다른 방법을 쓰겠습니다."])]);
  ctx.emit(resultMessage("훅 턴 끝"));
};

// 서브에이전트 안 도구 여럿 (목업 05-06): 실행 중엔 최근 5개 + "이전 도구 N개", 끝나면 자식 목록은 접힘
const subagentToolsScenario = async (ctx: ScenarioContext): Promise<void> => {
  const input = { description: "구조 조사", subagent_type: "Explore", prompt: "src 구조를 정리해 줘" };
  ctx.emit(assistantMessage("ms", [toolUse("tu-sub", "Agent", input)]));
  const child = (index: number): Msg => ({
    ...assistantMessage(`mc${index}`, [
      toolUse(`tu-child-${index}`, "Read", { file_path: `${ctx.cwd}/src/f${index}.ts` }),
    ]),
    parent_tool_use_id: "tu-sub",
  });
  await [0, 1, 2, 3, 4, 5, 6].reduce<Promise<void>>(async (previous, index) => {
    await previous;
    ctx.emit(child(index));
    ctx.emit({ ...toolResult(`tu-child-${index}`, "export {};"), parent_tool_use_id: "tu-sub" });
    await ctx.sleep(30);
  }, Promise.resolve());
  await ctx.sleep(3_000);
  if (ctx.aborted()) return;
  ctx.emit(toolResult("tu-sub", "src는 main·preload·renderer·hosts로 나뉩니다."));
  emitAll(ctx, [messageStart("mt"), ...streamBlock("mt", 0, "text", ["조사를 마쳤습니다."])]);
  ctx.emit(resultMessage("조사를 마쳤습니다."));
};

// 멈추지 않는 명령 (목업 05-09): 감시 명령이 도는 중 사용자가 중단 — 결과 없이 턴이 끝남
const endlessCommandScenario = async (ctx: ScenarioContext): Promise<void> => {
  emitAll(ctx, [messageStart("m1"), ...streamBlock("m1", 0, "text", ["감시를 시작합니다."])]);
  ctx.emit(assistantMessage("m1", [toolUse("tu-watch", "Bash", { command: "npm run watch", description: "감시" })]));
  await ctx.untilAborted();
};

// 느린 훅 (목업 14-10): PreToolUse는 바로, PostToolUse 포매터는 1.2초 — 도구마다 기다리게 되는 시간을 카드에서 알게
const slowHookScenario = async (ctx: ScenarioContext): Promise<void> => {
  ctx.emit(messageStart("m1"));
  ctx.emit(
    assistantMessage("m1", [toolUse("tu-hook-slow", "Bash", { command: "npm run build", description: "빌드" })]),
  );
  ctx.emit(hook("started", "s1", "PreToolUse:Bash"));
  ctx.emit(hook("response", "s1", "PreToolUse:Bash"));
  ctx.emit(toolResult("tu-hook-slow", "built"));
  ctx.emit(hook("started", "s2", "PostToolUse:Bash"));
  await ctx.sleep(1_200);
  ctx.emit(hook("response", "s2", "PostToolUse:Bash"));
  emitAll(ctx, [messageStart("m2"), ...streamBlock("m2", 0, "text", ["빌드했습니다."])]);
  ctx.emit(resultMessage("빌드했습니다."));
};

// 작업 계획 단계 채팅 (목업 24-06): 끝났다는 ade-step 블록으로 답 (계획표에 Claude 제안)
const stepDoneScenario = (ctx: ScenarioContext): Promise<void> => {
  const text = '절차를 조사했어요.\n\n```ade-step\n{"done":true,"summary":"조사 끝"}\n```';
  emitAll(ctx, [messageStart("m1"), ...streamBlock("m1", 0, "text", [text])]);
  ctx.emit(resultMessage(text));
  return Promise.resolve();
};

// 작업 리뷰 (R2, 목업 23-G-07): 리뷰어 Claude가 지적 3개를 블록으로
const FAKE_FINDINGS = [
  { severity: "important", title: "인사 문구가 하드코딩됨", where: "src/greet.ts:1", skill: "직접 리뷰", criterion: 1, kind: "hardcoded-text" },
  { severity: "normal", title: "빈 이름 처리 없음", where: "src/greet.ts:1", skill: "직접 리뷰", criterion: null, kind: "missing-empty-check" },
  { severity: "minor", title: "함수 이름이 모호함", where: "src/greet.ts:1", skill: "직접 리뷰", criterion: null },
];
const findingsScenario = (ctx: ScenarioContext): Promise<void> => {
  emitAll(ctx, [
    messageStart("m1"),
    ...streamBlock("m1", 0, "text", [
      "기준 브랜치 대비 변경을 리뷰했습니다.\n\n```ade-findings\n",
      JSON.stringify(FAKE_FINDINGS),
      "\n```",
    ]),
  ]);
  ctx.emit(resultMessage("리뷰 끝"));
  return Promise.resolve();
};

const reviewFixScenario = (ctx: ScenarioContext): Promise<void> => {
  emitAll(ctx, [messageStart("m1"), ...streamBlock("m1", 0, "text", ["리뷰 지적을 고쳤습니다."])]);
  ctx.emit(resultMessage("고침"));
  return Promise.resolve();
};

// 낡은 진단 (TS-06, 시나리오 D 1단계): Claude가 tsc를 돌려 오류 0개 — 에디터에 남은 빨간 줄과 비교됨
const typecheckScenario = (ctx: ScenarioContext): Promise<void> => {
  ctx.emit(messageStart("m1"));
  ctx.emit(
    assistantMessage("m1", [toolUse("tu-tsc", "Bash", { command: "npx tsc --noEmit", description: "타입 검사" })]),
  );
  ctx.emit(toolResult("tu-tsc", ""));
  emitAll(ctx, [messageStart("m2"), ...streamBlock("m2", 0, "text", ["tsc 검사에서 타입 오류가 없습니다."])]);
  ctx.emit(resultMessage("타입 검사 끝"));
  return Promise.resolve();
};

// 낡은 진단 (TS-06, 30초 트리거): Claude가 broken.ts를 고쳤다고 보고하지만 파일은 그대로 → tsserver 진단이 갱신되지 않음
const editNoRefreshScenario = (ctx: ScenarioContext): Promise<void> => {
  const input = {
    file_path: `${ctx.cwd}/src/broken.ts`,
    old_string: '"text"',
    new_string: "1",
    replace_all: false,
  };
  ctx.emit(messageStart("m1"));
  ctx.emit(assistantMessage("m1", [toolUse("tu-stale-edit", "Edit", input)]));
  ctx.emit(toolResult("tu-stale-edit", "The file has been updated."));
  emitAll(ctx, [messageStart("m2"), ...streamBlock("m2", 0, "text", ["broken.ts의 타입을 고쳤습니다."])]);
  ctx.emit(resultMessage("수정 끝"));
  return Promise.resolve();
};

// 패키지 설치 (TS-05, 목업 15-08): npm install이 package.json을 바꾸고 조금 뒤 끝남 → TS 서버 자동 재시작이 이 카드에 붙음
const installScenario = async (ctx: ScenarioContext): Promise<void> => {
  const bash = { command: "npm install zod", description: "폼 검증 라이브러리 설치" };
  ctx.emit(messageStart("m1"));
  ctx.emit(assistantMessage("m1", [toolUse("tu-install", "Bash", bash)]));
  await writeFile(
    join(ctx.cwd, "package.json"),
    `${JSON.stringify({ name: "fixture", private: true, dependencies: { zod: "^3.25.0" } }, null, 2)}\n`,
  );
  await ctx.sleep(2_500);
  ctx.emit(toolResult("tu-install", "added 1 package, and audited 2 packages in 4s\n\nfound 0 vulnerabilities"));
  emitAll(ctx, [messageStart("m2"), ...streamBlock("m2", 0, "text", ["zod를 설치했습니다."])]);
  ctx.emit(resultMessage("zod를 설치했습니다."));
};

// ponytail (PT-08·09): `/ponytail <레벨>`이면 mode tracker 훅 출력 모양으로 확정 레벨을 알림
const ponytailLevelScenario = async (ctx: ScenarioContext, text: string): Promise<void> => {
  const level = text.trim().split(/\s+/)[1] ?? "full";
  ctx.emit(hook("started", "hp", "UserPromptSubmit"));
  ctx.emit(
    hook("response", "hp", "UserPromptSubmit", {
      stdout: JSON.stringify({
        hookSpecificOutput: {
          hookEventName: "UserPromptSubmit",
          additionalContext: level === "off" ? "PONYTAIL MODE OFF" : `PONYTAIL MODE CHANGED — level: ${level}`,
        },
      }),
    }),
  );
  emitAll(ctx, [messageStart("m1"), ...streamBlock("m1", 0, "text", [`ponytail ${level}.`])]);
  ctx.emit(resultMessage(`ponytail ${level}.`));
};

// ponytail 작업 띠 테스트 상태 (PT-16): npm test 통과
const ponytailTestScenario = async (ctx: ScenarioContext): Promise<void> => {
  ctx.emit(messageStart("m1"));
  ctx.emit(assistantMessage("m1", [toolUse("tu-pt-test", "Bash", { command: "npm test", description: "테스트" })]));
  ctx.emit(toolResult("tu-pt-test", " Test Files  3 passed (3)\n      Tests  12 passed (12)"));
  emitAll(ctx, [messageStart("m2"), ...streamBlock("m2", 0, "text", ["테스트를 통과했습니다."])]);
  ctx.emit(resultMessage("테스트를 통과했습니다."));
};

// ponytail 재사용·열린 호출자 (PT-17·18): greet → welcome 이름 변경(다른 파일의 greet 호출이 남음) + greet를 부르는 새 함수
const ponytailRefactorScenario = async (ctx: ScenarioContext): Promise<void> => {
  const greet = join(ctx.cwd, "src", "greet.ts");
  const format = join(ctx.cwd, "src", "format.ts");
  const renamed = "export const welcome = (name: string): string => `hello, ${name}`;\n";
  const added = "export const formatName = (name: string): string => greet(name).toUpperCase();\n";
  ctx.emit(messageStart("m1"));
  ctx.emit(
    assistantMessage("m1", [
      toolUse("tu-pt-rename", "Write", { file_path: greet, content: renamed }),
      toolUse("tu-pt-add", "Write", { file_path: format, content: added }),
    ]),
  );
  // 실제 CLI처럼 도구 호출을 받은 뒤 실행 (Host가 이전 내용을 먼저 읽음)
  await ctx.sleep(100);
  await writeFile(greet, renamed);
  ctx.emit(toolResult("tu-pt-rename", `File updated: ${greet}`));
  await writeFile(format, added);
  ctx.emit(toolResult("tu-pt-add", `File created successfully at: ${format}`));
  emitAll(ctx, [messageStart("m2"), ...streamBlock("m2", 0, "text", ["이름을 바꿨습니다."])]);
  ctx.emit(resultMessage("이름을 바꿨습니다."));
};

/**
 * 보낸 텍스트로 시나리오 선택 (M2-06)
 */
export const playScenario = (ctx: ScenarioContext, text: string): Promise<void> =>
  text.includes("단계 마침 확인")
    ? stepDoneScenario(ctx)
    : text.startsWith("리뷰 결과를 지적 목록으로 정리해 주세요.")
      ? findingsScenario(ctx)
      : text.startsWith("리뷰 지적을 고쳐 주세요.")
        ? reviewFixScenario(ctx)
        : text.includes("안전 힌트 승인")
          ? guardedApproval(ctx)
          : playOther(ctx, text);

const playOther = (ctx: ScenarioContext, text: string): Promise<void> =>
  text.trim().startsWith("/ponytail ")
    ? ponytailLevelScenario(ctx, text)
    : text.includes("ponytail 테스트")
      ? ponytailTestScenario(ctx)
      : text.includes("ponytail 리팩터")
        ? ponytailRefactorScenario(ctx)
        : text.includes("표 있는 답")
          ? tableReply(ctx)
          : text.includes("제목 있는 답")
            ? headingReply(ctx)
            : text.includes("오래 생각해")
              ? longThinking(ctx)
              : text.includes("스크린샷 찍어")
                ? screenshotScenario(ctx)
                : text.includes("서브에이전트 도구 많이")
                  ? subagentToolsScenario(ctx)
                  : text.includes("멈추지 않는 명령")
                    ? endlessCommandScenario(ctx)
                    : text.includes("느린 훅")
                      ? slowHookScenario(ctx)
                      : text.includes("패키지 설치")
                        ? installScenario(ctx)
                        : text.includes("훅 실행")
                          ? hookScenario(ctx)
                          : text.includes("타입 검사 해줘")
                            ? typecheckScenario(ctx)
                            : text.includes("타입 고쳐줘")
                              ? editNoRefreshScenario(ctx)
                              : text.includes("MCP 승인")
                                ? mcpApproval(ctx)
                                : text.includes("재시도 보여줘")
                                  ? retryScenario(ctx)
                                  : text.includes("승인 없이 지워")
                                    ? unapprovedDestructive(ctx)
                                    : text.includes("편집 승인")
                                      ? editApproval(ctx)
                                      : text.includes("승인 두 건")
                                        ? parallelApprovals(ctx)
                                        : text.includes("위험 명령 승인")
                                          ? destructiveApproval(ctx)
                                          : text.includes("계획 승인")
                                            ? planApproval(ctx)
                                            : text.includes("덮어쓰기 승인") || text.includes("새 파일 승인")
                                              ? writeApproval(
                                                  ctx,
                                                  text.includes("덮어쓰기") ? "src/greet.ts" : "src/brand-new.ts",
                                                )
                                              : text.includes("대화 압축")
                                                ? compactScenario(ctx)
                                                : text.includes("컨텍스트 거의")
                                                  ? contextFilled(ctx, 183_880)
                                                  : text.includes("컨텍스트 높음")
                                                    ? contextFilled(ctx, 155_880)
                                                    : text.trim() === "/compact"
                                                      ? manualCompact(ctx)
                                                      : text.includes("세션 확인")
                                                        ? echo(ctx, `세션 ${ctx.sessionId}`)
                                                        : text.includes("도구 많이")
                                                          ? manyToolsScenario(ctx, text)
                                                          : text.includes("긴 답변")
                                                            ? longAnswerScenario(ctx, text)
                                                            : text.includes("긴 명령")
                                                              ? longCommandScenario(ctx)
                                                              : text.includes("HTML 만들기")
                                                                ? htmlScenario(ctx)
                                                                : text.includes("로그인 폼")
                                                                  ? loginForm(ctx)
                                                                  : text.includes("긴 응답")
                                                                    ? longStream(ctx)
                                                                    : text.includes("작업 목록")
                                                                      ? todoScenario(ctx)
                                                                      : text.includes("백그라운드 테스트 실패")
                                                                        ? backgroundFailScenario(ctx)
                                                                        : text.includes("백그라운드")
                                                                          ? backgroundScenario(ctx)
                                                                          : text.includes("질문해 줘")
                                                                            ? questionScenario(
                                                                                ctx,
                                                                                text.includes("여러"),
                                                                              )
                                                                            : text.includes("에이전트 여러 개")
                                                                              ? parallelAgentsScenario(ctx)
                                                                              : text.includes("에이전트 실행")
                                                                                ? agentScenario(ctx)
                                                                                : text.includes("계획 세우기")
                                                                                  ? planFileScenario(ctx)
                                                                                  : text.includes("파일 만들기")
                                                                                    ? writeFileScenario(ctx, text)
                                                                                    : text.includes("사용량 경고") ||
                                                                                        text.includes("한도 도달")
                                                                                      ? usageScenario(
                                                                                          ctx,
                                                                                          text.includes("한도 도달"),
                                                                                        )
                                                                                      : text.includes("한도 잠깐")
                                                                                        ? limitBriefly(ctx)
                                                                                        : text.includes("사용량 위험")
                                                                                          ? usageScenario(
                                                                                              ctx,
                                                                                              false,
                                                                                              0.96,
                                                                                            )
                                                                                          : text.includes("코드 예시")
                                                                                            ? codeScenario(ctx)
                                                                                            : text.includes("커밋해 줘")
                                                                                              ? commitScenario(ctx)
                                                                                              : text.includes(
                                                                                                    "늦은 승인",
                                                                                                  )
                                                                                                ? delayedApproval(ctx)
                                                                                                : text.includes(
                                                                                                      "로그인 만료",
                                                                                                    )
                                                                                                  ? authExpired(ctx)
                                                                                                  : echo(ctx, text);
