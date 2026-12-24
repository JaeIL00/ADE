import { randomUUID } from "node:crypto";
import { existsSync, watch } from "node:fs";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { mergeSkills } from "#shared/domain/skill.mts";
import { forkSession, getSessionInfo, getSessionMessages, listSessions, query } from "@anthropic-ai/claude-agent-sdk";
import type { AgentEvent } from "#shared/domain/agent.mts";
import type { RequestId } from "#shared/domain/brand.mts";
import { agentCommands } from "#shared/ipc/agent.contract.mts";
import { ok } from "#shared/result.mts";
import { detectCli } from "../../main/cli-info.mts";
import { createCliResolver } from "./cli-resolver.mts";

import { createEventHub, pingHandler, startHost } from "../rpc/host.mts";
import { runGit } from "../workspace/git/run.mts";
import { type QueryFn, createClaudeService } from "./claude-service.mts";
import { pageReplay, promptList, replaySession } from "./replay.mts";
import { scanSkills } from "./skills.mts";
import { readTail } from "./read-tail.mts";
import { type OneShotQuery, generateCommitMessage } from "./commit-message.mts";
import { type SessionsSdk, createSessionsService } from "./sessions.mts";
import { createSessionWatch } from "./session-watch.mts";
import { createUsageScanner } from "./usage-scan.mts";
import { aggregateUsage, periodStart } from "#shared/domain/usage-report.mts";
import { projectDirNameOf } from "#shared/domain/session.mts";
import { createTrustGate } from "./trust-gate.mts";

// 신뢰 루트는 Main이 제어 메시지로 알려줌 (D8). chat.start가 확인
export const trustGate = createTrustGate();
const events = createEventHub<AgentEvent>();

// E2E: 가짜 SDK query (e2e 빌드에서만 번들, 일반 빌드는 이 분기와 모듈이 제거됨)
const fakeRequested = process.env["ADE_FAKE_AGENT"] === "1";
const fake = import.meta.env.MODE === "e2e" && fakeRequested ? await import("./fake/fake-query.mts") : null;
const queryFn: QueryFn = fake ? fake.fakeQuery : (query as unknown as QueryFn);
const oneShotFn: OneShotQuery = fake ? fake.fakeOneShot : (query as unknown as OneShotQuery);

// claude 경로: 설정의 수동 경로(cli-config 제어 메시지) → 로그인 셸 PATH·알려진 위치 (UX 3, 캐시는 cli-resolver)
// 가짜 Agent Host(E2E)는 claude를 실행하지 않으므로 탐지하지 않음 (실제 CLI가 테스트 설정 폴더에 쓰지 않게)
const cli = createCliResolver(
  async (manualPath) => (await detectCli(process.env as Record<string, string>, manualPath)).path,
  { disabled: fake !== null },
);
const cliPath = cli.path;

// 대화 기록 감시 (목업 10-12): 앱 자신의 스트림 활동을 알려 바깥 기록과 구분
const sessionWatch = createSessionWatch({
  watch: (dir, listener) => {
    // 폴더가 아직 없으면(첫 대화 전) null → 다음 목록 조회 때 다시 시도
    try {
      return watch(dir, listener);
    } catch {
      return null;
    }
  },
  emit: events.emit,
});

const service = createClaudeService({
  query: queryFn,
  emit: (event) => {
    sessionWatch.own(event.type === "session.init" ? event.sessionId : null);
    events.emit(event);
  },
  isTrusted: trustGate.isTrusted,
  // 로그인 셸 PATH의 사용자 claude (없으면 SDK 번들 CLI, M0-S7)
  cliPath,
  env: process.env,
  // 첨부 업로드 폴더 (Main이 ADE_UPLOADS_DIR로 알려줌, M3-04)
  ...(process.env["ADE_UPLOADS_DIR"] ? { additionalDirectories: [process.env["ADE_UPLOADS_DIR"]] } : {}),
  readTail,
  fileExists: (path) =>
    access(path).then(
      () => true,
      () => false,
    ),
  now: Date.now,
  newId: randomUUID,
  log: (message) => console.info(`[agent-host] ${message}`),
  // 보호 브랜치 경고용 읽기 전용 조회 (Git 상태의 원천은 Workspace Host, 이 한 줄만 직접 실행)
  currentBranch: async (cwd) => {
    const result = await runGit(cwd, ["symbolic-ref", "--short", "HEAD"]);
    return result.ok ? result.value.stdout.trim() || null : null;
  },
});

// CLI 경로가 바뀌거나 업데이트됨: 경로를 다시 찾고 모델 목록을 새로 받게 함
const onCliConfig = (path: string | null): void => {
  cli.configure(path);
  service.resetModels();
};

// E2E: 설정 폴더에 표시 파일이 있으면 대화 목록 읽기 실패 (오류·다시 시도 화면 확인용, 가짜 Agent Host에서만)
const failListForE2e = (options: { readonly dir?: string }): ReturnType<typeof listSessions> =>
  existsSync(join(process.env["CLAUDE_CONFIG_DIR"] ?? join(homedir(), ".claude"), "ade-fail-sessions"))
    ? Promise.reject(new Error("대화 기록 폴더를 읽을 수 없습니다 (e2e)"))
    : listSessions(options);

const sessions = createSessionsService({
  listSessions: fake ? failListForE2e : listSessions,
  getSessionInfo,
  getSessionMessages,
  forkSession,
} as unknown as SessionsSdk);

// Claude 설정 폴더 (CLI와 같은 규칙)
const configDir = process.env["CLAUDE_CONFIG_DIR"] ?? join(homedir(), ".claude");

// 사용량 대시보드용 기록 읽기 (바뀐 파일만 다시 읽음)
const scanAll = createUsageScanner(join(configDir, "projects"));
// E2E: 설정 폴더에 표시 파일이 있으면 집계를 늦춤 (처음 집계 중 스켈레톤 확인용, 가짜 Agent Host에서만)
const scanUsage: typeof scanAll = (since) =>
  fake && existsSync(join(configDir, "ade-slow-usage"))
    ? new Promise((resolve) => setTimeout(resolve, 1500)).then(() => scanAll(since))
    : scanAll(since);

// E2E: 설정 폴더에 표시 파일이 있으면 지난 대화 불러오기를 늦춤 (불러오는 중 화면 확인용, 가짜 Agent Host에서만)
const slowReplayForE2e = (): Promise<void> =>
  fake && existsSync(join(configDir, "ade-slow-replay"))
    ? new Promise((resolve) => setTimeout(resolve, 1500))
    : Promise.resolve();

// agent Host 진입점 (utilityProcess)
startHost({
  name: "agent",
  commands: agentCommands,
  handlers: {
    "host.ping": pingHandler("agent"),
    "chat.start": ({ config, resumeSessionId, protectedBranches, outputStyle }) =>
      service.start(config, resumeSessionId, protectedBranches ?? [], undefined, outputStyle),
    "chat.send": async ({ message }) => service.send(message),
    "chat.interrupt": () => service.interrupt(),
    "chat.clearSessionRules": () => service.clearSessionRules(),
    "chat.mcpReconnect": ({ name }) => service.reconnectMcp(name),
    "chat.setConfig": (patch) => service.setConfig(patch),
    "chat.approve": async ({ requestId, decision }) => service.respondApproval(requestId as RequestId, decision),
    "chat.answer": async ({ requestId, answer }) =>
      service.answerQuestion(
        requestId as RequestId,
        "skip" in answer
          ? { skip: true }
          : {
              answers: answer.answers,
              ...(answer.annotations
                ? {
                    annotations: Object.fromEntries(
                      Object.entries(answer.annotations).map(([question, note]) => [
                        question,
                        note.notes ? { notes: note.notes } : {},
                      ]),
                    ),
                  }
                : {}),
            },
      ),
    "chat.contextUsage": async () => ok(await service.contextUsage()),
    "chat.stop": () => service.stop(),
    "chat.models": async ({ cwd }) => (cwd ? service.loadModels(cwd) : ok(service.models())),
    "chat.outputStyles": async () => ok(service.outputStyles()),
    "sessions.list": async ({ cwd }) => {
      sessionWatch.watchDir(join(configDir, "projects", projectDirNameOf(cwd)));
      return ok(await sessions.list(cwd));
    },
    "sessions.info": async ({ cwd, sessionId }) => ok(await sessions.info(cwd, sessionId)),
    "usage.report": async ({ days, cwd }) => {
      const now = Date.now();
      // 직전 같은 기간까지 읽어 증감을 셈
      return ok(aggregateUsage(await scanUsage(periodStart(now, days * 2)), { days, now, cwd: cwd ?? null }));
    },
    "sessions.fork": async ({ cwd, sessionId, title }) => {
      const result = await sessions.fork(cwd, sessionId, title);
      // 분기로 생긴 새 기록은 앱이 만든 것 (바로 열 때 "바깥에서 이어짐"으로 보이지 않게)
      result.ok && sessionWatch.own(result.value.sessionId);
      return result;
    },
    "commit.generate": (request) =>
      generateCommitMessage(
        {
          query: oneShotFn,
          cliPath,
          env: process.env,
          onPartial: (text) => events.emit({ type: "commit.partial", text }),
        },
        request,
      ),
    "chat.rewindPreview": ({ messageId }) => service.rewindPreview(messageId),
    "chat.rewind": ({ messageId, mode }) => service.rewind(messageId, mode),
    "jobs.stop": ({ taskId }) => service.stopTask(taskId),
    "jobs.output": ({ taskId }) => service.jobOutput(taskId),
    "jobs.background": ({ toolUseId }) => service.backgroundTask(toolUseId),
    "skills.list": async ({ cwd }) => ok(mergeSkills(await scanSkills({ configDir, cwd }), await service.commands())),
    "sessions.replay": async ({ cwd, sessionId, range }) => (
      await slowReplayForE2e(),
      ok(pageReplay(replaySession(await sessions.messages(cwd, sessionId), cwd), range))
    ),
    "sessions.prompts": async ({ cwd, sessionId }) => ok(promptList(await sessions.messages(cwd, sessionId))),
  },
  events,
  onControl: (message) => {
    message.type === "trusted-roots" && trustGate.set(message.roots);
    message.type === "cli-config" && onCliConfig(message.path);
  },
});
