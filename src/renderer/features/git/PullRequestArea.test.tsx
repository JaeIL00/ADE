import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { GitHost } from "#shared/domain/pr.mts";
import { PullRequestArea } from "./PullRequestArea.tsx";

const host: GitHost = { kind: "github", hostname: "github.com", owner: "o", repo: "r" };

describe("PullRequestArea", () => {
  it("PR 카드: 번호·제목·상태·체크·브라우저 링크", () => {
    const html = renderToStaticMarkup(
      <PullRequestArea
        lookup={{
          status: "found",
          host,
          pr: {
            number: 42,
            title: "로그인 추가",
            state: "open",
            url: "https://github.com/o/r/pull/42",
            checks: { passed: 3, failed: 0, pending: 0 },
            review: "approved",
          },
        }}
      />,
    );
    expect(html).toMatch(/#(<!-- -->)?42/);
    expect(html).toContain("로그인 추가");
    expect(html).toContain("열림");
    expect(html).toContain("체크 3/3 통과");
    expect(html).toContain('href="https://github.com/o/r/pull/42"');
  });

  it("인증 없음 안내는 코드 표기", () => {
    const html = renderToStaticMarkup(<PullRequestArea lookup={{ status: "unauthenticated", host, cli: "gh" }} />);
    expect(html).toContain("<code");
    expect(html).toContain("gh auth login");
  });

  it("PR 없음은 호스트 표시, 원격 없음·미지원·조회 전은 비움", () => {
    expect(renderToStaticMarkup(<PullRequestArea lookup={{ status: "none", host }} />)).toContain("GitHub");
    expect(renderToStaticMarkup(<PullRequestArea lookup={{ status: "noRemote" }} />)).toBe("");
    expect(renderToStaticMarkup(<PullRequestArea lookup={undefined} />)).toBe("");
    expect(
      renderToStaticMarkup(<PullRequestArea lookup={{ status: "unsupported", host: { ...host, kind: null } }} />),
    ).toBe("");
  });

  it("PR 없음 + 만들기 가능하면 'PR 만들기' 버튼, 열린 PR에는 'PR 수정', 요청 중이면 대기 표시", () => {
    const none = renderToStaticMarkup(<PullRequestArea lookup={{ status: "none", host }} onCreate={() => undefined} />);
    expect(none).toContain("PR 만들기");
    const withoutAction = renderToStaticMarkup(<PullRequestArea lookup={{ status: "none", host }} />);
    expect(withoutAction).not.toContain("PR 만들기");
    const found = renderToStaticMarkup(
      <PullRequestArea
        lookup={{
          status: "found",
          host,
          pr: {
            number: 7,
            title: "t",
            state: "open",
            url: "https://github.com/o/r/pull/7",
            checks: null,
            review: null,
          },
        }}
        onEdit={() => undefined}
      />,
    );
    expect(found).toContain("PR 수정");
    const pending = renderToStaticMarkup(<PullRequestArea lookup={{ status: "none", host }} pending />);
    expect(pending).toContain("Claude가 PR 작업 중");
  });
});
