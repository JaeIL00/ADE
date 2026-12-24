import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Plan, newPlan, startPlan, withDraft } from "#shared/domain/plan.mts";
import type { Finding, TaskReview } from "#shared/domain/task-review.mts";
import type { WorkspaceClient } from "../../queries/fs.mts";
import { readPlan, updatePlan } from "../../stores/plans.mts";
import { createScope } from "../../stores/scope.mts";
import type * as PlanChecks from "./plan-checks.mts";
import { sendCheckFix } from "./plan-checks.mts";
import { sendReviewFixes, startPlanReview, useReviewStarting, whileStarting } from "./plan-review.mts";

vi.mock("./plan-checks.mts", async (original) => ({
  ...(await original<typeof PlanChecks>()),
  sendCheckFix: vi.fn(),
}));

const fix: Finding = {
  id: "f1",
  severity: "important",
  title: "경로 하드코딩",
  where: null,
  skill: null,
  criterion: null,
  kind: "hardcoded-path",
  verdict: "fix",
  reason: null,
};
const dismissed: Finding = { ...fix, id: "f2", title: "이름", verdict: "dismiss", reason: "의도함" };
const done: TaskReview = {
  state: "done",
  round: 1,
  chat: "t9",
  target: "h1",
  skills: [],
  findings: [fix, dismissed],
  sentAt: null,
  pending: 0,
};

let n = 0;
const seed = (review: TaskReview | null): string => {
  n += 1;
  const key = `ade.plan:/repo#b${n}`;
  const plan: Plan = { ...startPlan(withDraft(newPlan("목표", 1), ["구현"], [])), review };
  updatePlan(key, () => plan);
  return key;
};

const commentClient = (): { client: WorkspaceClient; request: ReturnType<typeof vi.fn> } => {
  const request = vi.fn(async () => ({ ok: true, value: null }));
  return { client: { request } as unknown as WorkspaceClient, request };
};

beforeEach(() => {
  vi.mocked(sendCheckFix).mockReset();
  useReviewStarting.setState({ keys: [] });
});

describe("whileStarting", () => {
  it("도는 동안만 준비 중, 실패해도 끄고 알림", async () => {
    const showError = vi.fn();
    const seen: boolean[] = [];
    const result = await whileStarting(
      "k",
      async () => {
        seen.push(useReviewStarting.getState().keys.includes("k"));
        throw new Error("boom");
      },
      showError,
    );
    expect([result, seen, useReviewStarting.getState().keys]).toEqual([null, [true], []]);
    expect(showError).toHaveBeenCalledTimes(1);
  });
});

describe("startPlanReview", () => {
  it("중간에 예외가 나도 준비 중 표시가 남지 않음", async () => {
    const key = seed(null);
    const showError = vi.fn();
    const client = {
      request: () => {
        throw new Error("ipc");
      },
    } as unknown as WorkspaceClient;
    await startPlanReview({
      scope: createScope("w-review"),
      key,
      root: "/repo",
      client,
      base: "main",
      pr: null,
      unpushed: 0,
      suggest: async () => [],
      showError,
    });
    expect(useReviewStarting.getState().keys).toEqual([]);
    expect(showError).toHaveBeenCalledWith("리뷰를 시작하지 못했어요. 잠시 뒤 다시 시도하세요.");
    expect(readPlan(key)?.review).toBeNull();
  });
});

describe("sendReviewFixes", () => {
  const scope = createScope("w-fix");

  it("두 번 불러도 두 번째는 아무것도 하지 않음 (채팅·PR 댓글 하나)", async () => {
    const key = seed(done);
    const { client, request } = commentClient();
    vi.mocked(sendCheckFix).mockResolvedValue(true);
    const first = await sendReviewFixes(scope, key, client, 7, { step: "s1" }, vi.fn());
    const sentAt = readPlan(key)?.review?.sentAt;
    const second = await sendReviewFixes(scope, key, client, 7, { step: "s1" }, vi.fn());
    expect([first, second]).toEqual([true, true]);
    expect(sendCheckFix).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledTimes(1);
    expect(readPlan(key)?.review?.sentAt).toBe(sentAt);
    expect(readPlan(key)?.adopted.map((item) => item.kind)).toEqual(["hardcoded-path"]);
  });

  it("보내다 예외가 나면 판정으로 되돌리고 PR 댓글은 달지 않음", async () => {
    const key = seed(done);
    const { client, request } = commentClient();
    vi.mocked(sendCheckFix).mockRejectedValue(new Error("tab"));
    const sent = await sendReviewFixes(scope, key, client, 7, { tab: "t1" }, vi.fn());
    expect(sent).toBe(false);
    expect(readPlan(key)?.review?.sentAt).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });
});
