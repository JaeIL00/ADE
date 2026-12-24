# 작업 계획표 (v3) 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** v2 작업 틀(채팅마다 씌우는 고정 단계)을 걷어내고, 작업 공간마다 사용자가 소유하는 계획표(목표 · 단계 · 확정 사항 + 마무리 검증·리뷰·PR·병합)를 만들어 채팅과 Git 패널 버튼을 그 계획에 잇는다.

**Architecture:** 순수 도메인(`src/shared/domain/plan.mts`)이 계획 상태와 모든 변환·문구를 갖고, 렌더러 스토어(`stores/plans.mts`, localStorage)가 저장한다. 화면은 대화 열 위쪽 `PlanFrame`(접힌 한 줄 + 펼친 계획표)이고, 채팅은 탭 id → 세션 id로 단계에 붙는다. 검사 명령은 Workspace Host의 새 `checks.run`이 직접 실행하고, 단계 초안은 Agent Host의 새 `plan.draft`(Haiku 일회성)가 쓴다. 리뷰·병합은 v2의 `task-review.mts` · `merge-gate.mts` · `MergeSheet` · `ReviewPanels` · 원장을 계획 입력으로 옮겨 쓴다.

**Tech Stack:** Electron, React, TypeScript(.mts/.tsx), zod, zustand, Vitest, Playwright, Claude Agent SDK

**Spec:** [docs/plans/ade-task-plan.md](ade-task-plan.md) · 목업 [mockups/24-task-plan.html](../../mockups/24-task-plan.html) (프레임 id는 아래에서 `24-xx`로 인용)

## Global Constraints

- 모든 함수는 화살표 함수, `function` 금지. `for`·`while` 금지 → `.map/.filter/.reduce`. 불변 갱신만.
- 새 TS 파일은 `.mts`(모듈) / `.tsx`(컴포넌트). 주석은 한국어, 무엇·왜만 한 줄.
- 보이는 글은 모두 한국어 평문. 기호(■▲◆●◌✓) 없음. 상태는 글자+색 함께.
- 계획 UI는 대화 열 위쪽에만. 옆 패널(파일·Git)에 계획 정보를 두지 않는다 (Git 패널에는 버튼과 한 줄 캡션만, 24-10).
- 상태를 바꾸는 것은 사람뿐. ADE·Claude는 제안만. 모르는 사실은 표시하지 않는다.
- 계획 밖 채팅(계획 없음 포함)은 지금 동작과 같아야 한다 (PR 만들기·리뷰·충돌 해결 경로 그대로).
- 저장 키 `ade.plan:${root}#${branch}`. v2 키 `ade.task:*`는 읽지 않는다(옮기지 않음).
- 타입 검사는 `npm run typecheck`만 실제 검사다 (`tsc -p .`는 아무것도 안 봄).
- 단위 테스트: `npx vitest run <경로>`. e2e는 **마지막 Task 14에서 한 번만**, 창을 띄우지 않는 모드로.
- 커밋 메시지: `[타입] 한국어 제목` + 끝에 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **탭을 닫거나 앱을 다시 연 뒤 지난 대화를 이어 열면** 그 대화는 여전히 같은 단계로 보여야 한다 (탭은 복원되지 않으므로 세션 id로 찾음) → Task 1 `chatStepOf` 세션 테스트.
2. **채팅이 붙은 단계를 사람이 지우면** 그 채팅은 오류 없이 "계획 밖"이 된다 → Task 1 `removeStep` 테스트.
3. **검사 명령이 멈추거나 출력이 아주 크면** 제한 시간 뒤 실패로 끝나고 출력은 끝부분만 남는다 → Task 3 시간 초과·잘라내기 테스트.
4. **Claude가 `ade-step` 블록을 깨진 JSON으로 쓰거나 계획 밖 채팅에서 쓰면** 무시한다(제안 없음) → Task 1 `parseStepBlock` 테스트, Task 7 기록기는 붙은 채팅에서만 읽음.
5. **검사 뒤 파일이 바뀐 상태에서 PR을 만들면** "검사를 먼저 돌릴까요?"가 뜬다 → Task 1 `checksFreshness` 테스트, Task 9 확인 단계.

---

## 파일 구조

| 파일 | 책임 | 상태 |
|---|---|---|
| `src/shared/domain/plan.mts` (+`.test.mts`) | 계획 스키마, 변환, 맥락 문구, `ade-step` 파서, 검사 결과 신선도 | 새로 |
| `src/renderer/stores/plans.mts` | 계획 저장·구독 (`tasks.mts` 패턴) | 새로 (Task 6) |
| `src/hosts/workspace/checks.mts` (+`.test.mts`) | 검사 명령 실행 | 새로 |
| `src/hosts/agent/plan-draft.mts` (+`.test.mts`) | 단계 초안 Haiku 호출·파싱 | 새로 |
| `src/renderer/features/plan/plan-view.mts` (+`.test.mts`) | 접힌 줄·행 표시 모델 | 새로 |
| `src/renderer/features/plan/PlanFrame.tsx` | 계획 줄 + 펼친 계획표 + 마무리 행 | 새로 (`TaskFrame` 대체) |
| `src/renderer/features/plan/PlanEditor.tsx` | 계획 만들기·초안·단계 고치기 | 새로 |
| `src/renderer/features/plan/PlanChatBar.tsx` | 탭 머리의 "이 채팅: …" 줄 + 단계에 붙이기 메뉴 | 새로 |
| `src/renderer/features/plan/PlanStepRecorder.tsx` | 붙은 채팅의 `ade-step` 제안·세션 id 기록 (화면 없음) | 새로 |
| `src/renderer/features/plan/plan-chat.mts` | 단계에 붙은 새 채팅 열기 (`openPlanChat`) | 새로 |
| `src/renderer/features/task/{MergeSheet,ReviewPanels}.tsx` | 재사용 (입력만 계획으로) | 수정 |
| `src/shared/domain/merge-gate.mts` | 입력을 기준·증거 → 검사 결과로 | 수정 |
| `src/shared/domain/pr-request.mts` | 계획 재료 절 추가 | 수정 |
| v2 전용 파일 (Task 13 목록) | 삭제 | 삭제 |

---

### Task 1: 계획 도메인 모델

**Files:**
- Create: `src/shared/domain/plan.mts`
- Test: `src/shared/domain/plan.test.mts`

**Interfaces:**
- Consumes: `TaskReviewSchema` (`task-review.mts`)
- Produces:
  ```ts
  export const STEP_STATUSES = ["waiting", "active", "done", "skipped"] as const; // 대기·진행·끝·건너뜀
  export const STEP_STATUS_TEXT: Record<StepStatus, string>; // { waiting:"대기", active:"진행", done:"끝", skipped:"건너뜀" }
  export const FINISH_STEPS = ["verify", "review", "ship"] as const; // 검증 · 리뷰 · PR·병합
  export const FINISH_STEP_TEXT: Record<FinishStep, string>; // { verify:"검증", review:"리뷰", ship:"PR·병합" }
  export type StepId = string;           // 사용자 단계 "s1".., 마무리는 FinishStep 그대로
  export const PlanStepSchema;  // { id, name(1..80), status, summary: string|null(≤200) }
  export const ChatLinkSchema;  // { tab: string, session: string|null, step: StepId, brief: string|null(≤4000), sentAt: number|null }
  export const CheckResultSchema; // { command, passed, exitCode: number|null, tail(≤4000), ms }
  export const PlanChecksSchema;  // { results: CheckResult[], tree: string|null, head: string|null, at: number }
  export const SuggestionSchema;  // { id, chat: string, kind: "done"|"decision", step: StepId|null, text(≤300) }
  export const PlanSchema;        // { goal(≤2000), steps(≤12), decisions: string[](≤20), chats: ChatLink[], suggestions(≤10),
                                  //   checks: PlanChecks|null, extraChecks: string[](≤10), review: TaskReview|null,
                                  //   pr: number|null, hiddenFinish: FinishStep[], createdAt, closedAt: number|null, draft: boolean,
                                  //   viewed: { tree: string, paths: string[] } | null }  // 병합 전 직접 연 고위험 파일 (v2 Task.viewed와 같음)
  export type Plan = z.infer<typeof PlanSchema>;
  export const parsePlan: (value: unknown) => Plan | null;
  export const newPlan: (goal: string, now: number) => Plan;              // draft: true, steps []
  export const withDraft: (plan: Plan, steps: readonly string[], decisions: readonly string[]) => Plan; // id s1.., 첫 단계만 active
  export const startPlan: (plan: Plan) => Plan;                             // draft: false
  export const setStepStatus: (plan: Plan, step: StepId, status: StepStatus, summary?: string) => Plan;
  export const renameStep / moveStep / addStep / removeStep;                // removeStep: 그 단계 링크 삭제
  export const attachChat: (plan: Plan, tab: string, step: StepId) => Plan; // 같은 tab 링크는 교체(한 채팅 한 단계)
  export const detachChat: (plan: Plan, tab: string) => Plan;
  export const linkSession: (plan: Plan, tab: string, session: string) => Plan;
  export const chatStepOf: (plan: Plan | null, ref: { tab: string; session: string | null }) => StepId | null;
  export const suggest: (plan: Plan, s: Omit<Suggestion, "id">) => Plan;   // 같은 chat+kind+step 제안은 교체
  export const acceptSuggestion / dismissSuggestion: (plan: Plan, id: string) => Plan;
  export const closePlan: (plan: Plan, now: number) => Plan;
  export const isOpenPlan: (plan: Plan | null) => plan is Plan;            // !draft || steps>0, closedAt===null
  export const currentStepOf: (plan: Plan) => PlanStep | null;              // 첫 active, 없으면 첫 waiting
  export const PLAN_STEP_FENCE = "ade-step";
  export const PLAN_ATTACH_TITLE = "이 대화를 작업 계획의 한 단계로 이어 갑니다.";
  export const briefOf: (plan: Plan, step: StepId, kind: "step" | "review") => string;
  export const parseStepBlock: (text: string) => { readonly done: true; readonly summary: string } | { readonly decision: string } | null;
  export const checksFreshness: (checks: PlanChecks | null, tree: string | null) => "none" | "fresh" | "stale";
  export const checkCandidatesOf: (scripts: readonly string[]) => readonly string[];
  ```

- [ ] **Step 1: 실패하는 테스트 작성** — `plan.test.mts`에 아래 케이스를 쓴다.

```ts
const base = withDraft(newPlan("검사 성능 로깅", 1), ["절차 조사", "task별 md", "perf-*.log 구현"], ["커밋 금지"]);
it("초안: 단계 id s1~, 첫 단계만 진행", () => {
  expect(base.steps.map((s) => [s.id, s.status])).toEqual([["s1", "active"], ["s2", "waiting"], ["s3", "waiting"]]);
  expect(isOpenPlan(base)).toBe(true);
});
it("한 채팅은 한 단계에만 붙음", () => {
  const p = attachChat(attachChat(base, "t1", "s1"), "t1", "s2");
  expect(p.chats.filter((c) => c.tab === "t1").map((c) => c.step)).toEqual(["s2"]);
});
it("세션 id로도 단계를 찾음 (탭이 닫힌 뒤 이어 열기)", () => {
  const p = linkSession(attachChat(base, "t1", "s2"), "t1", "sess-1");
  expect(chatStepOf(p, { tab: "다른탭", session: "sess-1" })).toBe("s2");
  expect(chatStepOf(p, { tab: "t9", session: null })).toBeNull();
});
it("단계를 지우면 붙은 채팅은 계획 밖", () => {
  const p = removeStep(attachChat(base, "t1", "s2"), "s2");
  expect(chatStepOf(p, { tab: "t1", session: null })).toBeNull();
});
it("제안은 수락해야 상태가 바뀜", () => {
  const p = suggest(base, { chat: "t1", kind: "done", step: "s1", text: "절차 문서 3개 정리" });
  expect(p.steps[0]?.status).toBe("active");
  const q = acceptSuggestion(p, p.suggestions[0]!.id);
  expect([q.steps[0]?.status, q.steps[0]?.summary, q.suggestions]).toEqual(["done", "절차 문서 3개 정리", []]);
});
it("ade-step 블록 읽기", () => {
  expect(parseStepBlock('끝\n```ade-step\n{"done":true,"summary":"한 줄"}\n```')).toEqual({ done: true, summary: "한 줄" });
  expect(parseStepBlock('```ade-step\n{"decision":"형식=JSON"}\n```')).toEqual({ decision: "형식=JSON" });
  expect(parseStepBlock("```ade-step\n{깨짐\n```")).toBeNull();
  expect(parseStepBlock("블록 없음")).toBeNull();
});
it("맥락 문구: 단계 채팅은 앞 단계 요약까지, 리뷰는 목표·확정 사항만", () => {
  const p = setStepStatus(base, "s1", "done", "절차 문서 3개 정리");
  const step = briefOf(p, "s3", "step");
  expect(step).toContain("목표: 검사 성능 로깅");
  expect(step).toContain("확정 사항: 커밋 금지");
  expect(step).toContain("1 절차 조사(끝: 절차 문서 3개 정리)");
  expect(step).toContain("[3 perf-*.log 구현 ← 이 대화]");
  expect(step).toContain("```ade-step");
  const review = briefOf(p, "review", "review");
  expect(review).toContain("목표: 검사 성능 로깅");
  expect(review).not.toContain("절차 조사");
});
it("검사 결과 신선도", () => {
  const checks = { results: [], tree: "t1", head: null, at: 1 };
  expect(checksFreshness(null, "t1")).toBe("none");
  expect(checksFreshness(checks, "t1")).toBe("fresh");
  expect(checksFreshness(checks, "t2")).toBe("stale");
});
it("검사 명령 후보", () => {
  expect(checkCandidatesOf(["build", "lint", "test", "typecheck"])).toEqual(["npm run typecheck", "npm test", "npm run lint"]);
});
```

- [ ] **Step 2: 실패 확인** — Run: `npx vitest run src/shared/domain/plan.test.mts` → Expected: FAIL (모듈 없음)
- [ ] **Step 3: `plan.mts` 구현** — 위 Interfaces 그대로. `briefOf`의 문구는 설계 §6 블록을 따른다(단계 채팅: 목표·확정 사항·단계 목록(`n 이름(끝: 요약)` · 이 대화 표시)·범위 안내·`ade-step` 규칙 두 줄 / 리뷰: 목표·확정 사항·"구현 대화 내용 없이 변경 전체를 보세요"). `parseStepBlock`은 v2 `parseCriteriaDraft`처럼 정규식으로 블록을 찾고 zod로 검증. 제안 id는 `${chat}:${kind}:${step ?? ""}`.
- [ ] **Step 4: 통과 확인** — Run: `npx vitest run src/shared/domain/plan.test.mts` → Expected: PASS
- [ ] **Step 5: 커밋** — `git add src/shared/domain/plan.mts src/shared/domain/plan.test.mts && git commit -m "[feat] 작업 계획표 도메인 모델 추가"`

---

### Task 2: 단계 초안 (Agent Host `plan.draft`)

**Files:**
- Create: `src/hosts/agent/plan-draft.mts`, `src/hosts/agent/plan-draft.test.mts`
- Modify: `src/shared/ipc/agent.contract.mts` (`"review.suggestSkills"` 옆), `src/hosts/agent/index.mts:299` 근처 핸들러

**Interfaces:**
- Produces:
  ```ts
  // agent.contract
  "plan.draft": { input: { cwd: CwdSchema, goal: string(1..2000) }, output: { steps: string[] (≤7, 각 ≤80), decisions: string[] (≤10, 각 ≤200) } }
  // plan-draft.mts
  export const DRAFT_MODEL = "haiku";
  export const buildDraftPrompt: (goal: string) => string;
  export const parseDraft: (text: string) => { readonly steps: readonly string[]; readonly decisions: readonly string[] };
  export const draftPlan: (input: { cwd: string; goal: string }, deps: { query: ... }) => Promise<{ steps; decisions }>;
  ```

- [ ] **Step 1: 실패하는 테스트** — `parseDraft`:
```ts
expect(parseDraft('```json\n{"steps":["절차 조사","구현"],"decisions":["커밋 금지"]}\n```')).toEqual({ steps: ["절차 조사", "구현"], decisions: ["커밋 금지"] });
expect(parseDraft("모르겠어요")).toEqual({ steps: [], decisions: [] });
expect(parseDraft(`{"steps":${JSON.stringify(Array.from({ length: 9 }, (_, i) => `s${i}`))},"decisions":[]}`).steps).toHaveLength(7);
```
- [ ] **Step 2: 실패 확인** — `npx vitest run src/hosts/agent/plan-draft.test.mts` → FAIL
- [ ] **Step 3: 구현** — `review-skills.mts`의 `suggestReviewSkills`와 같은 길(일회성 `query`, `SUGGEST_MODEL`과 같은 Haiku, 도구 없음). 프롬프트: 목표를 주고 "사용자가 확인할 수 있는 단계 3~7개와 지켜야 할 확정 사항 0~5개를 JSON 한 블록으로". 실패·형식 오류는 빈 초안(사람이 직접 씀). 핸들러 등록.
- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS, `npm run typecheck` → 오류 0
- [ ] **Step 5: 커밋** — `[feat] 작업 계획 단계 초안 생성 추가`

---

### Task 3: 검사 명령 실행 (Workspace Host `checks.run`)

**Files:**
- Create: `src/hosts/workspace/checks.mts`, `src/hosts/workspace/checks.test.mts`
- Modify: `src/shared/ipc/workspace.contract.mts` (`"git.taskState"` 아래), `src/hosts/workspace/handlers.mts:306` 근처

**Interfaces:**
- Consumes: `gitTaskState(root, base)` (`git/task-state.mts`)의 `tree`, `head`
- Produces:
  ```ts
  "checks.run": { input: { commands: string[] (1..10, 각 1..500) }, output: PlanChecks (Task 1 스키마, at 포함) }
  export const CHECK_TIMEOUT_MS = 600_000;
  export const TAIL_CHARS = 4000;
  export const runChecks: (root: string, commands: readonly string[], deps?: { timeoutMs?: number; now?: () => number }) => Promise<PlanChecks>;
  ```

- [ ] **Step 1: 실패하는 테스트** (임시 git 저장소 fixture는 `git/__fixtures__` 기존 헬퍼 사용)
```ts
it("명령마다 종료 코드로 통과 판정, 순서대로", async () => {
  const r = await runChecks(repo, ["true", "sh -c 'exit 3'"]);
  expect(r.results.map((x) => [x.command, x.passed, x.exitCode])).toEqual([["true", true, 0], ["sh -c 'exit 3'", false, 3]]);
  expect(r.tree).not.toBeNull();
});
it("출력은 끝 4000자만", async () => {
  const r = await runChecks(repo, ["node -e \"process.stdout.write('x'.repeat(10000)+'END')\""]);
  expect(r.results[0]!.tail.length).toBeLessThanOrEqual(TAIL_CHARS);
  expect(r.results[0]!.tail.endsWith("END")).toBe(true);
});
it("제한 시간이 지나면 실패, exitCode null", async () => {
  const r = await runChecks(repo, ["sleep 5"], { timeoutMs: 200 });
  expect([r.results[0]!.passed, r.results[0]!.exitCode]).toEqual([false, null]);
});
```
- [ ] **Step 2: 실패 확인** — `npx vitest run src/hosts/workspace/checks.test.mts` → FAIL
- [ ] **Step 3: 구현** — `execFile("/bin/sh", ["-c", command], { cwd: root, timeout, maxBuffer: 64MB, env: { ...process.env, CI: "1", FORCE_COLOR: "0" } })`를 `reduce`로 순서대로(앞 명령이 실패해도 다음 명령 실행). stdout+stderr를 합친 끝 `TAIL_CHARS`. 실행 전후가 아니라 **실행 전** `gitTaskState`의 `tree`·`head`를 기록(검사한 코드). 명령 문자열은 렌더러가 저장소 설정에서 읽은 값만 보낸다(입력 길이·개수는 계약에서 검증).
- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS
- [ ] **Step 5: 커밋** — `[feat] 검사 명령을 Host에서 직접 실행`

---

### Task 4: 저장소 설정 › 검사 명령

**Files:**
- Modify: `src/shared/domain/workspace.mts:71-94` (`RepoSettingsSchema`), `src/renderer/features/settings/RepoSections.tsx`, `src/renderer/features/settings/settings-model.mts`
- Test: `src/renderer/features/settings/settings-model.test.mts` (있으면 추가, 없으면 생성)

**Interfaces:**
- Consumes: `checkCandidatesOf` (Task 1), `git.taskState`의 `scripts`
- Produces: `RepoSettings.checkCommands: readonly string[]` (`z.array(z.string().min(1).max(500)).max(10).readonly().default([])`). `autoRunMissingEvidence` 키는 삭제.

- [ ] **Step 1: 실패하는 테스트** — `RepoSettingsSchema.parse({}).checkCommands`가 `[]`, 옛 값 `{ autoRunMissingEvidence: false }`를 파싱해도 오류 없음.
- [ ] **Step 2: 실패 확인** — 해당 테스트 FAIL
- [ ] **Step 3: 구현** — 스키마 변경. 리뷰 그룹에 "검사 명령" 줄(24-15): 감지된 후보(체크박스) + 직접 입력 추가 + 순서대로 실행 안내 한 줄. "빠진 증거 자동 실행" 스위치 삭제.
- [ ] **Step 4: 통과 확인** — 테스트 PASS, `npm run typecheck` 오류 0
- [ ] **Step 5: 커밋** — `[feat] 저장소 설정에 검사 명령 추가`

---

### Task 5: 병합 판정 입력을 검사 결과로

**Files:**
- Modify: `src/shared/domain/merge-gate.mts`, `src/shared/domain/merge-gate.test.mts`

**Interfaces:**
- Consumes: `PlanChecks`, `checksFreshness` (Task 1), `TaskReview`
- Produces:
  ```ts
  export const mergeGateOf: (input: {
    readonly checks: PlanChecks | null; readonly tree: string | null; readonly risk: Risk;
    readonly review: TaskReview | null; readonly reviewExpected: boolean; readonly reviewTarget: string | null;
    readonly scriptsChanged: boolean; readonly unshipped: boolean;
    readonly viewed: { readonly tree: string; readonly paths: readonly string[] } | null;
  }) => MergeGate;
  ```
  (`MergeGate`, `canMerge`, `canBypass`는 그대로)

- [ ] **Step 1: 테스트 고치기** — 기존 기준·증거 케이스를 검사 결과 케이스로 바꾼다:
  - 실패한 검사 → `blocks`에 `"검사 실패: npm run lint"`
  - 검사 없음 → `blocks`에 `"검사를 아직 돌리지 않았어요"`
  - 검사 뒤 파일 바뀜(stale) → `blocks`에 `"검사 뒤 파일이 바뀌었어요"`
  - 모두 통과·fresh → `passed`에 `"검사 3개 통과"`
  - 고치지 않은 중요 지적·고위험 파일 미열람 규칙은 기존 기대값 유지
- [ ] **Step 2: 실패 확인** — `npx vitest run src/shared/domain/merge-gate.test.mts` → FAIL
- [ ] **Step 3: 구현** — 기준·증거 계산을 검사 결과로 교체. 문구는 위 그대로.
- [ ] **Step 4: 통과 확인** — PASS
- [ ] **Step 5: 커밋** — `[refactor] 병합 판정을 검사 결과 기준으로 변경`

---

### Task 6: 계획 저장소 + 계획 줄 · 펼친 계획표 · 계획 만들기

**Files:**
- Create: `src/renderer/stores/plans.mts`, `src/renderer/features/plan/plan-view.mts`, `plan-view.test.mts`, `PlanFrame.tsx`, `PlanEditor.tsx`
- Modify: `src/renderer/app/Workspace.tsx:796-830` (`TaskFrame` 자리 → `PlanFrame`), `src/renderer/features/chat/ChatHeader.tsx` (`onCreatePlan`)

**Interfaces:**
- Consumes: Task 1 전부, `plan.draft` (Task 2)
- Produces:
  ```ts
  // stores/plans.mts — tasks.mts와 같은 모양
  export const planKeyOf: (root: string, branch: string) => string; // `ade.plan:${root}#${branch}`
  export const usePlans; export const readPlan: (key: string) => Plan | null; export const usePlan: (key: string | null) => Plan | null;
  export const updatePlan: (key: string, change: (plan: Plan | null) => Plan | null) => void;
  // plan-view.mts
  export const planLineOf: (plan: Plan, chatStep: StepId | null) => { readonly goal: string; readonly where: string; readonly chat: string; readonly suggestions: number };
  //   where 예 "3/5 perf-*.log 구현", 사용자 단계가 다 끝나면 "마무리 · PR·병합" / chat: "이 채팅" | "이 채팅: 3 perf-*.log 구현" | "이 채팅: 계획 밖"
  export const stepRowsOf: (plan: Plan, here: { tab: string; session: string | null }) => readonly StepRow[];
  //   StepRow = { id, number, name, statusText, chats: string ("채팅 1 · 이 채팅"), summary, canOpenChat: boolean }
  ```
  `PlanFrame` props: `{ client, agentClient, root, branch, base, isWorkspace, workspaceId, onOpenDiff, onMergeLocal, showError }` (TaskFrame에서 쓰던 것 중 남는 것).

- [ ] **Step 1: 실패하는 테스트** (`plan-view.test.mts`)
```ts
const p = attachChat(withDraft(newPlan("검사 성능 로깅", 1), ["절차 조사", "task별 md", "perf-*.log 구현", "계측", "테스트"], []), "t2", "s3");
const q = setStepStatus(setStepStatus(setStepStatus(p, "s1", "done"), "s2", "done"), "s3", "active");
expect(planLineOf(q, "s3")).toEqual({ goal: "검사 성능 로깅", where: "3/5 perf-*.log 구현", chat: "이 채팅", suggestions: 0 });
expect(planLineOf(q, null).chat).toBe("이 채팅: 계획 밖");
expect(stepRowsOf(q, { tab: "t2", session: null })[2]).toMatchObject({ statusText: "진행", chats: "채팅 1 · 이 채팅", canOpenChat: false });
expect(stepRowsOf(q, { tab: "t2", session: null })[3]?.canOpenChat).toBe(true);
```
- [ ] **Step 2: 실패 확인** — `npx vitest run src/renderer/features/plan/plan-view.test.mts` → FAIL
- [ ] **Step 3: 스토어 + 표시 모델 구현** — `plans.mts`는 `tasks.mts`를 그대로 본떠 키·스키마만 바꾼다.
- [ ] **Step 4: 화면 구현** (목업 24-01~06, 24-13)
  - 계획 없음: `ChatHeader`에 작은 [계획 만들기]만 (24-01). 대화 열에 다른 것은 없음.
  - [계획 만들기] → `PlanEditor`(목표 입력 → `plan.draft` 호출 동안 "단계 초안을 쓰는 중" · 채팅은 막지 않음 → 단계·확정 사항 편집 → [이대로 시작] = `startPlan`). "이 대화를 계획으로"는 그 탭 첫 요청을 목표로 채우고 그 탭을 첫 단계에 붙임 (24-02, 24-03).
  - 접힌 한 줄(`--bar-sm`): 목표 · where · chat, 제안이 있으면 글자 칩 "Claude 제안 n" (강조 버튼 없음) (24-04).
  - 펼침(대화 열 높이 45% 상한, 안에서 스크롤): 단계 행(상태 글자+색, 채팅, 요약, 대기 단계에 [이 단계로 새 채팅]), 제안 행 [끝으로]/[아니요], "마무리" 구역(Task 8·10·11이 채움), 확정 사항 [고치기], [단계 고치기] [계획 닫기] (24-05, 24-06).
  - 닫기: main(`!isWorkspace`)은 [계획 닫기]로만. 작업 공간은 Task 11이 병합 확인 시 `closePlan` 후 "새 계획을 만들까요?" (24-13).
  - 펼침 여부는 사람이 연 상태를 따르고 자동으로 펼치지 않는다.
  - [단계 고치기]에서 마무리 행(검증·리뷰·PR·병합)을 하나씩 숨기거나 다시 보일 수 있다 (`hiddenFinish`).
- [ ] **Step 5: 확인** — 테스트 PASS, `npm run typecheck` 오류 0, `npm run dev:debug`로 앱을 띄워 24-01→04 흐름을 손으로 확인
- [ ] **Step 6: 커밋** — `[feat] 작업 계획 줄·계획표·계획 만들기 화면 추가`

---

### Task 7: 채팅을 단계에 붙이기 · 작업 맥락 · Claude 제안

**Files:**
- Create: `src/renderer/features/plan/plan-chat.mts`, `PlanChatBar.tsx`, `PlanStepRecorder.tsx`
- Modify: `src/renderer/stores/chat-actions.mts:30-34` (`useTaskStart` → `usePlanStart`), `src/renderer/features/chat/use-chat-controller.mts:196-201`, `src/renderer/app/ChatTabView.tsx:392-430`, `src/renderer/features/chat/auto-request.mts`, `auto-request.test.mts`

**Interfaces:**
- Consumes: `attachChat`, `linkSession`, `chatStepOf`, `briefOf`, `parseStepBlock`, `suggest`, `PLAN_ATTACH_TITLE` (Task 1), `updatePlan`/`usePlan` (Task 6), `openConnectedChat` (`chat-tabs.mts`)
- Produces:
  ```ts
  export const usePlanStart = createChatScoped<{ readonly prepare: (() => string | null) | null }>(...); // 이 탭이 붙은 단계면 briefOf(…, "step"), 아니면 null
  export const openPlanChat: (scope: WorkspaceScope, key: string, step: StepId, kind: "step" | "review") =>
    Promise<{ readonly id: string; readonly commands: ChatCommands } | null>;
  //   탭을 열고 → attachChat(tab, step) + brief 기록 → 연결되면 반환. 첫 메시지에서 usePlanStart.prepare가 brief를 systemPromptAppend로 붙임
  export const attachStartedChat: (key: string, tab: string, step: StepId, send: (text: string) => Promise<void>) => Promise<void>;
  //   이미 시작한 채팅: attachChat 후 `${PLAN_ATTACH_TITLE}\n\n${briefOf(...)}`를 한 번 보냄
  ```

- [ ] **Step 1: 실패하는 테스트** (`auto-request.test.mts`)
```ts
expect(autoRequestOf(`${PLAN_ATTACH_TITLE}\n\n목표: 검사 성능 로깅`)?.source).toBe("작업 계획 · 단계에 붙임");
```
- [ ] **Step 2: 실패 확인** — `npx vitest run src/renderer/features/chat/auto-request.test.mts` → FAIL
- [ ] **Step 3: 구현**
  - `use-chat-controller`: `taskPrompt` 자리를 `usePlanStart.of(scope).getState().prepare?.()`로. resume·리버스 SSH 제외 조건은 유지.
  - `ChatTabView`: 탭마다 `PlanStepRecorder`(세션이 생기면 `linkSession`, 붙은 채팅의 마지막 완료 턴에서 `parseStepBlock` → `suggest`; 계획 밖 채팅은 읽지 않음)와, 붙은 채팅이면 첫 메시지 위에 `brief`로 만든 접힌 "작업 맥락" 블록(`AutoRequestBlock` 모양, source "작업 계획 · ADE가 넘긴 맥락") (24-08).
  - `PlanChatBar`: 계획이 있을 때 탭 머리 한 줄 "이 채팅: 3 perf-*.log 구현" 또는 중립색 "이 채팅: 계획 밖 · [단계에 붙이기]" 메뉴(단계 목록 + 떼기). 시작 전 탭은 `attachChat`만, 시작한 탭은 `attachStartedChat` (24-07).
  - `auto-request.mts`: v2 제목 5개(`TASK_START_TITLE` 등) 삭제, `PLAN_ATTACH_TITLE` → "작업 계획 · 단계에 붙임".
  - 계획표의 [이 단계로 새 채팅] → `openPlanChat(…, "step")` 후 그 탭으로 이동.
- [ ] **Step 4: 확인** — 테스트 PASS, `npm run typecheck` 0, 앱에서 24-07·24-08 손 확인(새 채팅의 첫 메시지 위 블록, 시스템 프롬프트에 맥락이 들어갔는지 Claude에게 목표를 물어 확인)
- [ ] **Step 5: 커밋** — `[feat] 채팅을 계획 단계에 붙이고 작업 맥락 전달`

---

### Task 8: 검증 행 + Git 패널 [로컬 검증]

**Files:**
- Modify: `PlanFrame.tsx` (마무리 검증 행), `src/renderer/app/Workspace.tsx:392-405` (`requestLocalCheck`), `src/renderer/features/git/MergeCheckCard.tsx`, `src/shared/domain/review-record.mts` (+test)

**Interfaces:**
- Consumes: `checks.run` (Task 3), `checkCommands` (Task 4), `checksFreshness` (Task 1)
- Produces:
  ```ts
  export const runPlanChecks: (client: WorkspaceClient, commands: readonly string[]) => Promise<PlanChecks | null>; // plan-chat.mts 옆 plan-checks.mts
  export const recordLocalCheck: (record: ReviewRecord | null, checks: PlanChecks) => ReviewRecord; // review-record.mts, localCheck = { sha: head, passed: 모두 통과 }
  ```
  검사 명령 = `[...settings.checkCommands, ...plan.extraChecks]`, 비어 있으면 [검사 명령 정하기] → 저장소 설정 열기.

- [ ] **Step 1: 실패하는 테스트** (`review-record.test.mts`)
```ts
expect(recordLocalCheck(null, { results: [{ command: "npm test", passed: true, exitCode: 0, tail: "", ms: 1 }], tree: "t", head: "abc", at: 1 }).localCheck).toEqual({ sha: "abc", passed: true });
```
- [ ] **Step 2: 실패 확인** — FAIL
- [ ] **Step 3: 구현** (24-09, 24-10b)
  - 검증 행: 명령마다 실행 중 / 통과 / 실패 / "변경 전 결과"(stale) 글자. [검사 다시 돌리기], 실패 행에 [출력 보기](tail 펼침)와 [Claude에게 고치게 하기](채팅 고르기: 새 채팅=마지막 진행·끝 사용자 단계에 붙임 / 붙은 채팅들 → 실패 명령과 tail을 담은 요청).
  - Git 패널 [로컬 검증]: 채팅을 열지 않고 `runPlanChecks`. 계획이 있으면 계획 `checks`에, 없으면 `recordLocalCheck`로 PR 기록에. 결과 한 줄 "로컬 검증 · lint 실패 · 방금" + [다시 실행]. `buildLocalCheckRequest` 경로 삭제.
  - 자동 실행 없음.
  - 검증 행 [이 계획에만 검사 더하기] → `extraChecks`(설정의 명령 뒤에 실행).
- [ ] **Step 4: 확인** — 테스트 PASS, typecheck 0, 앱에서 실패·통과·stale 손 확인
- [ ] **Step 5: 커밋** — `[feat] 검증 행과 로컬 검증을 Host 실행으로 전환`

---

### Task 9: Git 패널 PR 만들기 · PR 수정 · 충돌 해결 연동

**Files:**
- Modify: `src/shared/domain/pr-request.mts` (+`pr-request.test.mts`), `src/renderer/app/Workspace.tsx:714-772` (`onResolveConflicts`, `onRequestPr`), `src/renderer/features/git/PullRequestSheet.tsx`, `PullRequestArea.tsx`, `PlanFrame.tsx` (PR·병합 행)

**Interfaces:**
- Consumes: `openPlanChat` (Task 7), `checksFreshness` (Task 1)
- Produces:
  ```ts
  export type PlanPrContext = { readonly goal: string; readonly steps: readonly { name: string; summary: string | null }[];
    readonly decisions: readonly string[]; readonly checks: readonly { command: string; passed: boolean }[]; readonly fresh: boolean };
  export const planPrContextOf: (plan: Plan, tree: string | null) => PlanPrContext; // plan.mts
  // PrRequestContext에 optional plan?: PlanPrContext
  ```

- [ ] **Step 1: 실패하는 테스트** (`pr-request.test.mts`)
```ts
const text = buildPrRequest({ ...ctx, plan: { goal: "검사 성능 로깅", steps: [{ name: "절차 조사", summary: "문서 3개" }], decisions: ["커밋 금지"], checks: [{ command: "npm test", passed: true }], fresh: true } });
expect(text).toContain("## 작업 계획");
expect(text).toContain("- 목표: 검사 성능 로깅");
expect(text).toContain("1. 절차 조사 — 문서 3개");
expect(text).toContain("`npm test` 통과 (지금 코드 기준)");
expect(text).toContain("Testing");
expect(buildPrRequest(ctx)).not.toContain("## 작업 계획");
```
- [ ] **Step 2: 실패 확인** — FAIL
- [ ] **Step 3: 구현** (24-10, 24-10c)
  - `buildPrRequest`: plan이 있으면 "## 작업 계획" 절(목표·단계 요약·확정 사항·검사 결과 + "Testing·Risk·How to revert 칸을 이 내용으로 채우세요"). fresh가 아니면 "(검사 뒤 코드가 바뀜)".
  - `onRequestPr`·`onResolveConflicts`: 계획이 있으면 `openPlanChat(…, "ship", "step")`, 없으면 지금처럼 `openConnectedChatTab`.
  - PR 시트: 계획이 있으면 읽기 전용 "계획에서 PR 본문에 넣을 것" 미리보기 + 아래 캡션 "PR 요청은 새 채팅 → 마무리 · PR·병합 단계에 붙음". 검사 결과가 none/stale이면 제출 전에 "검사를 먼저 돌릴까요?" [검사 먼저] [그냥 만들기].
  - Git 패널 PR 영역 캡션 한 줄 "계획 '목표'의 PR·병합 단계로 열림" (계획 정보 칸은 만들지 않음). 계획표 PR·병합 행의 [PR 만들기]/[PR 수정]은 Git 패널과 같은 함수(`requestGitCommand("pr")` → 시트).
  - PR이 생기면 `plan.pr` 기록.
  - 병합·닫힌 PR 뒤 Git [새 PR 만들기]: 계획이 닫혔으면 먼저 "새 계획을 만들까요?" [새 계획] [계획 없이 PR]을 묻는다.
- [ ] **Step 4: 확인** — 테스트 PASS, typecheck 0, 앱에서 시트 미리보기 손 확인
- [ ] **Step 5: 커밋** — `[feat] Git 패널 PR 요청을 작업 계획과 연동`

---

### Task 10: 리뷰를 계획으로 (Git [코드 리뷰] 포함)

**Files:**
- Modify: `PlanFrame.tsx` (리뷰 행), `src/renderer/features/task/ReviewPanels.tsx`, `src/renderer/app/Workspace.tsx:356-391` (`requestPrReview`), `src/renderer/app/ChatTabView.tsx` (리뷰 탭 읽기 전용 판단을 `plan.review.chat`으로)
- Create: `src/renderer/features/plan/PlanReviewRecorder.tsx` (v2 `TaskReviewRecorder` 옮김)

**Interfaces:**
- Consumes: `findingsRequest`, `parseFindings`, `reviewPlanOf`, `reviewFixMessage`, `dismissCommentOf`, `defaultVerdict` (`task-review.mts`, 그대로), `openPlanChat(…, "review", "review")`
- Produces: `startPlanReview: (deps) => Promise<void>` (PlanFrame 안), 판정 UI는 `ReviewPanels`의 기존 export를 그대로 쓰되 `Task` 대신 `Plan["review"]`를 받도록 props 타입만 바꿈.

- [ ] **Step 1: 테스트** — `task-review.test.mts`는 그대로 통과해야 한다(변경 없음). 새 순수 함수가 없으면 이 Task는 화면·연결만 바꾸므로 Step 4의 손 확인으로 검증.
- [ ] **Step 2: 구현** (24-11)
  - 계획이 있으면 Git [코드 리뷰]와 계획 리뷰 행 [코드 리뷰]가 같은 `startPlanReview`: 리뷰 탭 = `openPlanChat(…, "review", "review")`(목표·확정 사항만), 스킬마다 한 턴 → 마지막 `findingsRequest`. 대상은 PR이면 푸시된 HEAD, 없으면 작업 트리(v2 규칙 그대로). `ReviewFlowBar`·`ReviewRecord`는 계획이 있을 때 쓰지 않는다.
  - 판정은 계획표 리뷰 행에서(중요·보통=고치기, 사소=나중 기본, 중요 기각은 사유 필수). [고칠 것 n개 보내기] 옆에 보낼 곳 고르기: 기본 "새 채팅 · {마지막 진행·끝 사용자 단계}에 붙임", 또는 붙은 기존 채팅. 리뷰 탭에는 보내지 않는다. 기각 사유는 PR이 있으면 PR 댓글.
  - 계획이 없으면 지금 흐름 그대로.
- [ ] **Step 3: 확인** — `npx vitest run src/shared/domain/task-review.test.mts` PASS, typecheck 0, 앱에서 리뷰 → 판정 → 새 채팅으로 보내기 손 확인
- [ ] **Step 4: 커밋** — `[feat] 코드 리뷰를 작업 계획 리뷰 행으로 연결`

---

### Task 11: 병합 시트 어디서나 + 계획 닫기 + 원장

**Files:**
- Modify: `PlanFrame.tsx` (PR·병합 행 [병합…]), `src/renderer/features/git/MergeCheckCard.tsx` (`onMerge?: () => void`), `src/renderer/features/git/GitPanel.tsx`, `src/shared/domain/task-ledger.mts` (+test), `src/renderer/features/task/MergeSheet.tsx` (props 그대로)
- Create: `src/renderer/features/plan/use-merge-sheet.mts` (계획 있음/없음 두 입력으로 `MergeGate`를 만들고 시트를 여는 훅)

**Interfaces:**
- Consumes: `mergeGateOf` (Task 5), `pr.merge` / `workspaces.merge` IPC(기존), `closePlan` (Task 1)
- Produces:
  ```ts
  export const useMergeSheet: (input: { plan: Plan | null; record: ReviewRecord | null; pr: PullRequestInfo | null; ... }) =>
    { readonly open: () => void; readonly sheet: React.ReactNode };
  // task-ledger: LedgerEntrySchema.mergedAt → z.number().nullable(); watchDaysLeft·revert 판정은 mergedAt === null이면 0 / 제외
  ```

- [ ] **Step 1: 실패하는 테스트** (`task-ledger.test.mts`)
```ts
const closed = { ...entry, mergedAt: null };
expect(parseLedger({ entries: [closed] }).entries).toHaveLength(1);
expect(watchDaysLeft(closed, Date.now())).toBe(0);
```
- [ ] **Step 2: 실패 확인** — FAIL
- [ ] **Step 3: 구현** (24-10b, 24-12, 24-13)
  - `MergeCheckCard`에 [병합…] → 같은 `MergeSheet`. 계획이 있으면 계획 검사·리뷰로, 없으면 `ReviewRecord`(리뷰·localCheck)와 PR 체크로 `mergeGateOf` 입력을 만든다(없는 리뷰는 `review: null, reviewExpected: true` → 경고).
  - 막힌 항목 먼저, 통과는 "통과 n개" 한 줄, 사유를 쓰면 [사유 쓰고 병합](기존 Q-1 동작).
  - 작업 공간: PR 병합·작업 공간 병합 확인 시 원장 기록 후 `closePlan` → 계획 줄 자리에 "계획이 닫혔어요 · [새 계획] [나중에]". main: [계획 닫기]로만 닫고 원장에 `mergedAt: null`로 남김.
- [ ] **Step 4: 확인** — 테스트 PASS, typecheck 0, 앱 손 확인
- [ ] **Step 5: 커밋** — `[feat] 병합 시트를 Git 패널에서도 열고 계획 닫기 추가`

---

### Task 12: 개요 그리드 칸 · 레일

**Files:**
- Modify: `src/shared/domain/workspace-snapshot.mts:29-33`, `src/renderer/features/chat/ShipStatusBridge.tsx:57-63`, `src/renderer/features/workspaces/workspace-model.mts:122-129` (+test), `WorkspacesGrid.tsx:44-66`, `WorkspaceTile.tsx`

**Interfaces:**
- Produces:
  ```ts
  // WorkspaceShipSchema: task 대신
  plan: z.object({ goal: z.string().max(200), where: z.string().max(120), suggestions: z.number().int().min(0) }).nullable().optional()
  export const planLineOfRow: (row) => { goal; where; suggestions } | null;   // workspace-model.mts (taskLineOf 대체)
  export const hasSuggestionOf: (row) => boolean;                            // myTurnOf 대체: 레일 점 = 제안이 있음
  ```

- [ ] **Step 1: 실패하는 테스트** (`workspace-model.test.mts`) — `planLineOfRow`가 `runtime.ship.plan`을 돌려주고, 긴급 상태면 null. `hasSuggestionOf`는 `suggestions > 0`이고 실행 중이 아닐 때만 true.
- [ ] **Step 2: 실패 확인** — FAIL
- [ ] **Step 3: 구현** (24-14) — `PlanFrame`이 `usePlanReports`(이름만 바꾼 `useTaskReports`)에 `{goal, where, suggestions}` 보고. 칸 머리: 목표 · where, 제안이 있으면 "Claude 제안 n", 계획 없으면 "계획 없음". "내 차례"·`STATUS_WORD` 사용 삭제.
- [ ] **Step 4: 확인** — 테스트 PASS, typecheck 0
- [ ] **Step 5: 커밋** — `[feat] 개요 그리드에 계획 단계 표시`

---

### Task 13: v2 작업 틀 걷어내기

**Files:**
- Delete: `src/renderer/features/task/TaskFrame.tsx`, `task-flow.mts`, `task-flow.test.mts`, `TaskEvidenceRecorder.tsx`, `TaskReviewRecorder.tsx`, `src/renderer/stores/tasks.mts`, `src/shared/domain/task-evidence.mts`
- Modify: `src/shared/domain/task.mts` → v2 기준·초안·요청 문구(`CRITERIA_*`, `parseCriteriaDraft`, `TASK_START_*`, `MISSING_EVIDENCE_*`, `FIX_FAILED_*`, `TaskSchema`, `newTask`, `isActiveTask`) 삭제. 남는 것이 없으면 파일 삭제하고 `task.test.mts`도 정리. `task-risk.mts`의 `ruleCriteriaOf`·`withRuleCriteria`(기준 의존) 삭제, `riskOf`·`higherRisk`는 유지.
- Keep: `task-review.mts`, `task-ledger.mts`, `task-risk.mts`(riskOf), `merge-gate.mts`, `MergeSheet.tsx`, `ReviewPanels.tsx`

- [ ] **Step 1: 삭제·정리** — 위 목록. `grep -rn "useTaskStart\|TaskFrame\|isActiveTask\|criteriaMatching\|autoRunMissingEvidence\|useTaskReports" src` 결과가 0이 될 때까지.
- [ ] **Step 2: 전체 확인** — Run: `npm run typecheck` → 오류 0 / `npm run lint` → 오류 0 / `npm test` → 전부 PASS
- [ ] **Step 3: 커밋** — `[refactor] v2 작업 틀 코드 제거`

---

### Task 14: e2e 한 번 (마지막)

**Files:**
- Delete: `e2e/task-process.e2e.mts`
- Create: `e2e/task-plan.e2e.mts` (기존 e2e 하네스·가짜 Agent 시나리오 `src/hosts/agent/fake/scenarios.mts` 재사용, 필요한 시나리오만 추가)

- [ ] **Step 1: 시나리오 작성** — 한 테스트로: 계획 없음(헤더 [계획 만들기]만) → 계획 만들기(가짜 `plan.draft` 초안) → [이대로 시작] → [이 단계로 새 채팅] → 첫 메시지 위 "작업 맥락" 블록 → 가짜 Claude가 `ade-step` done 제안 → "Claude 제안 1" → [끝으로] → 검증 행 [검사 다시 돌리기](`true`/`false` 명령) → PR 시트 미리보기 → 리뷰 판정 → 병합 시트(막힘 → 사유 쓰고 병합 버튼 활성). 두 번째 테스트: 계획 밖 채팅에서 Git [PR 만들기]가 지금처럼 동작.
- [ ] **Step 2: 실행** — 창을 띄우지 않는 모드로 Run: `npm run e2e -- e2e/task-plan.e2e.mts` → Expected: 2 passed. 캡처가 필요하면 창을 화면 전체 크기로.
- [ ] **Step 3: 커밋** — `[test] 작업 계획표 e2e 추가`

---

## 실행 순서

`1 → (2, 3, 4, 5 서로 독립) → 6 → 7 → 8 → 9 → 10 → 11 → 12 → 13 → 14`
