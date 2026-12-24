import { type IpcError, ipcError } from "#shared/ipc/rpc.mts";

export type GitCommandName =
  | "stage"
  | "unstage"
  | "discard"
  | "diff"
  | "commit"
  | "push"
  | "pull"
  | "log"
  | "init"
  | "status"
  | "branch"
  | "switch";

// 출력의 앞부분만 문구에 담음
const excerpt = (text: string): string => text.trim().split("\n").slice(0, 12).join("\n");

const matches = (stderr: string, patterns: readonly RegExp[]): boolean =>
  patterns.some((pattern) => pattern.test(stderr));

const REJECTED = [/\[rejected\]/, /non-fast-forward/, /fetch first/, /Updates were rejected/];
const NO_UPSTREAM = [/has no upstream branch/, /no upstream configured/];
const AUTH = [
  /Authentication failed/i,
  /could not read Username/i,
  /Permission denied \(publickey/i,
  /could not read from remote repository/i,
  /403/,
];
const NOTHING = [/nothing to commit/, /no changes added to commit/];
const IDENTITY = [/Please tell me who you are/, /unable to auto-detect email address/];
const LOCKED = [/index\.lock/];
const DIVERGED = [/Not possible to fast-forward/, /Diverging branches/, /divergent branches/];
const OVERWRITE = [/would be overwritten by/, /Please commit your changes or stash them/];
const NO_TRACKING = [/no tracking information/];
// 새 브랜치 이름이 이미 있음: "fatal: a branch named 'x' already exists"
const BRANCH_EXISTS = /branch named '([^']+)' already exists/;

// pull 실패 (GT-08: fast-forward만). 합치기가 필요한 경우는 터미널로 안내
const classifyPullError = (stderr: string): IpcError | null =>
  matches(stderr, DIVERGED)
    ? ipcError(
        "GIT_FAILED",
        "로컬과 원격에 서로 다른 커밋이 있어 fast-forward로 받을 수 없습니다. 터미널에서 git pull --rebase(또는 merge)로 합치세요.",
      )
    : matches(stderr, OVERWRITE)
      ? ipcError(
          "GIT_FAILED",
          `받아 올 변경이 커밋하지 않은 로컬 변경과 겹칩니다. 커밋하거나 되돌린 뒤 다시 풀하세요.\n${excerpt(stderr)}`,
        )
      : matches(stderr, NO_TRACKING)
        ? ipcError("GIT_NO_UPSTREAM", "이 브랜치에 연결된 upstream이 없어 받아 올 대상이 없습니다.")
        : matches(stderr, AUTH)
          ? ipcError(
              "GIT_AUTH_FAILED",
              "원격 저장소 인증에 실패했습니다. 터미널에서 git 자격 증명(gh auth login, SSH 키)을 확인한 뒤 다시 풀하세요.",
            )
          : null;

/**
 * git 실패 출력 → 경계 오류 코드와 문구(원인 + 다음 행동, DS 13장). force push는 제안하지 않음 (PRD 5.5)
 */
export const classifyGitError = (command: GitCommandName, stderr: string): IpcError =>
  (command === "pull" ? classifyPullError(stderr) : null) ?? classifyCommonError(command, stderr);

const classifyCommonError = (command: GitCommandName, stderr: string): IpcError =>
  // 새 브랜치 이름 충돌 (목업 14-15): 원인 + 다음 행동 — git 원문 대신
  command === "branch" && BRANCH_EXISTS.test(stderr)
    ? ipcError(
        "GIT_FAILED",
        `‘${BRANCH_EXISTS.exec(stderr)?.[1] ?? ""}’ 브랜치가 이미 있습니다. 다른 이름을 쓰거나 그 브랜치로 전환하세요.`,
      )
    : // 브랜치 전환 (GT-09, 목업 08): 커밋하지 않은 변경이 대상 브랜치와 겹침 (stash는 MVP 밖)
      command === "switch" && matches(stderr, OVERWRITE)
      ? ipcError("GIT_FAILED", "커밋하지 않은 변경 사항이 전환 대상과 충돌합니다. 커밋하거나 되돌린 뒤 전환하세요.")
      : command === "push" && matches(stderr, REJECTED)
        ? ipcError(
            "GIT_PUSH_REJECTED",
            "원격에 내 커밋에 없는 변경이 있어 푸시가 거부되었습니다. 원격 변경을 받아 합친(git pull --rebase) 뒤 다시 푸시하세요.",
          )
        : command === "push" && matches(stderr, NO_UPSTREAM)
          ? ipcError("GIT_NO_UPSTREAM", "이 브랜치에 연결된 upstream이 없습니다. upstream을 설정하고 푸시하세요.")
          : command === "push" && matches(stderr, AUTH)
            ? ipcError(
                "GIT_AUTH_FAILED",
                "원격 저장소 인증에 실패했습니다. 터미널에서 git 자격 증명(gh auth login, SSH 키)을 확인한 뒤 다시 푸시하세요.",
              )
            : command === "commit" && matches(stderr, NOTHING)
              ? ipcError("GIT_NOTHING_TO_COMMIT", "커밋할 변경이 없습니다. 먼저 파일을 stage하세요.")
              : command === "commit" && matches(stderr, IDENTITY)
                ? ipcError(
                    "GIT_FAILED",
                    "git 사용자 이름·이메일이 설정되지 않았습니다. 터미널에서 git config user.name·user.email을 설정하세요.",
                  )
                : matches(stderr, LOCKED)
                  ? ipcError("GIT_FAILED", "다른 git 작업이 진행 중입니다(index.lock). 끝난 뒤 다시 시도하세요.")
                  : command === "commit"
                    ? ipcError(
                        "GIT_HOOK_FAILED",
                        `커밋 hook이 실패해 커밋되지 않았습니다. 출력을 확인하고 고친 뒤 다시 커밋하세요.\n${excerpt(stderr)}`,
                      )
                    : ipcError("GIT_FAILED", excerpt(stderr) || `git ${command}에 실패했습니다.`);
