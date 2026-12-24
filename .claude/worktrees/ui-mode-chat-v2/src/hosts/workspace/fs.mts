import { execFile } from "node:child_process";
import {
  cp,
  lstat,
  mkdir,
  open,
  readFile as readText,
  readdir,
  rename,
  stat,
  writeFile as writeRaw,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Dirent } from "node:fs";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { type FileContent, MAX_TEXT_FILE_BYTES, type TreeEntry, isExternalPath } from "#shared/domain/fs.mts";
import { type IpcError, ipcError } from "#shared/ipc/rpc.mts";
import { type Result, err, ok } from "#shared/result.mts";
import { guardEntry, guardPath } from "./path-guard.mts";

// .gitignore와 무관하게 항상 흐리게 표시하는 이름 (FM-02)
const ALWAYS_IGNORED = new Set(["node_modules"]);

// 탐색기에 보이지 않는 이름 (FM-02 "숨기거나"): 저장소 내부·OS 부산물 — VS Code files.exclude 기본값, Finder와 같음
// 손댈 일이 없고 실수로 이름 바꾸기·휴지통 이동하면 저장소가 깨짐
const HIDDEN = new Set([".git", ".DS_Store"]);

// 바이너리 판정에 읽는 앞부분 크기
const SNIFF_BYTES = 8 * 1024;

type FsResult<T> = Promise<Result<T, IpcError>>;

// 오류 코드 판정용
const errnoOf = (error: unknown): string | undefined => (error as NodeJS.ErrnoException | null)?.code;

// 루트 기준 상대 경로를 검증된 절대 경로로
const resolveInRoot = (root: string, path: ProjectPath): FsResult<string> => guardPath([root], join(root, path));

// 편집기 읽기·쓰기 경로: 절대 경로(프로젝트 밖 파일)는 사용자가 직접 연 것이라 가드 없이 그대로
const resolveEditorPath = async (root: string, path: ProjectPath): FsResult<string> =>
  isExternalPath(path) ? ok(path) : resolveInRoot(root, path);

// 파일 정보 (없으면 null)
const statOrNull = (path: string) =>
  stat(path).catch((error: unknown) => (errnoOf(error) === "ENOENT" ? null : Promise.reject(error)));

// 경로에 무엇이든 있는지 (깨진 심볼릭 링크 포함)
const exists = (path: string): Promise<boolean> =>
  lstat(path).then(
    () => true,
    () => false,
  );

// 폴더 안 이름 중 .gitignore 대상 (git 저장소가 아니면 빈 집합)
const gitIgnoredNames = (cwd: string, names: readonly string[]): Promise<ReadonlySet<string>> =>
  names.length === 0
    ? Promise.resolve(new Set())
    : new Promise((resolve) => {
        const child = execFile(
          "git",
          // fsmonitor=false·선택적 잠금 끄기: runGit(BASE_ARGS)과 같은 규칙 (16.3 I3·I8)
          ["-c", "core.fsmonitor=false", "check-ignore", "--stdin", "-z"],
          { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" } },
          // exit 1 = 해당 없음, 128 = 저장소 아님: 둘 다 빈 결과로 처리
          (_error, stdout) => resolve(new Set(stdout.split("\0").filter(Boolean))),
        );
        // 저장소가 아니면 git이 입력을 읽기 전에 끝나 쓰기에서 EPIPE가 남: 결과는 종료 콜백이 처리하므로 무시
        // (처리하지 않으면 Workspace Host가 unhandled error로 죽음 — 큰 폴더에서 재현)
        child.stdin?.on("error", () => undefined);
        child.stdin?.end(`${names.join("\0")}\0`);
      });

// 디렉터리 항목 → 트리 항목 종류
const entryType = (dirent: Dirent): TreeEntry["type"] =>
  dirent.isSymbolicLink() ? "symlink" : dirent.isDirectory() ? "dir" : "file";

// 폴더 먼저, 이름은 숫자 인식 오름차순
const compareEntries = (a: TreeEntry, b: TreeEntry): number =>
  Number(b.type === "dir") - Number(a.type === "dir") ||
  a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });

/**
 * 폴더 한 단계 목록 (FM-01·02)
 * @param root - 프로젝트 루트 절대 경로
 * @param dir - 루트 기준 폴더 경로
 * @returns 정렬된 트리 항목
 */
export const listDir = async (root: string, dir: ProjectPath): FsResult<readonly TreeEntry[]> => {
  const guarded = await resolveInRoot(root, dir);
  const dirents = guarded.ok ? await readdir(guarded.value, { withFileTypes: true }).catch(() => null) : null;
  const ignored =
    guarded.ok && dirents
      ? await gitIgnoredNames(
          guarded.value,
          dirents.map((d) => d.name),
        )
      : new Set();
  return !guarded.ok
    ? guarded
    : !dirents
      ? err(ipcError("FILE_NOT_FOUND", `폴더를 읽을 수 없습니다: ${dir || "/"}`))
      : ok(
          dirents
            .filter((dirent) => !HIDDEN.has(dirent.name))
            .map((dirent): TreeEntry => ({
              name: dirent.name,
              path: (dir ? `${dir}/${dirent.name}` : dirent.name) as ProjectPath,
              type: entryType(dirent),
              ignored: ALWAYS_IGNORED.has(dirent.name) || ignored.has(dirent.name),
            }))
            .toSorted(compareEntries),
        );
};

// 앞부분에 NUL 바이트가 있는지 검사
const looksBinary = async (path: string, size: number): Promise<boolean> => {
  const handle = await open(path, "r");
  const buffer = Buffer.alloc(Math.min(size, SNIFF_BYTES));
  await handle.read(buffer, 0, buffer.length, 0).finally(() => handle.close());
  return buffer.includes(0);
};

// 검증된 경로의 내용 판정
const readGuarded = async (real: string, path: ProjectPath): FsResult<FileContent> => {
  const info = await statOrNull(real);
  return !info || !info.isFile()
    ? err(ipcError("FILE_NOT_FOUND", `파일이 없습니다: ${path}`))
    : info.size > MAX_TEXT_FILE_BYTES
      ? ok({ kind: "tooLarge", size: info.size })
      : (await looksBinary(real, info.size))
        ? ok({ kind: "binary", size: info.size })
        : ok({ kind: "text", text: await readText(real, "utf8"), mtimeMs: info.mtimeMs });
};

/**
 * 파일 읽기 (ED-01·05)
 * @returns 텍스트·바이너리·용량 초과 중 하나
 */
export const readFile = async (root: string, path: ProjectPath): FsResult<FileContent> => {
  const guarded = await resolveEditorPath(root, path);
  return guarded.ok ? readGuarded(guarded.value, path) : guarded;
};

// 저장 직전 파일 상태가 편집 시작 때와 같은지 (null = 새 파일이어야 함)
const unchangedSince = (current: number | null, expected: number | null): boolean => current === expected;

// 쓰기 실패 원인 → 사람이 읽는 말 + 다음 행동 (Node 영어 문구·임시 폴더 절대 경로를 그대로 보이지 않게, 목업 04 저장 실패 배너)
const WRITE_ERRORS: Readonly<Record<string, string>> = {
  EACCES: "이 파일에 쓰기 권한이 없습니다 (EACCES). Finder의 정보 가져오기에서 권한을 확인한 뒤 다시 시도하세요.",
  EPERM: "이 파일에 쓰기 권한이 없습니다 (EPERM). Finder의 정보 가져오기에서 권한을 확인한 뒤 다시 시도하세요.",
  EROFS: "읽기 전용 위치라 쓸 수 없습니다 (EROFS). 쓸 수 있는 위치로 프로젝트를 옮긴 뒤 다시 시도하세요.",
  ENOSPC: "디스크 공간이 부족합니다 (ENOSPC). 공간을 확보한 뒤 다시 시도하세요.",
  EISDIR: "같은 경로에 폴더가 있습니다 (EISDIR). 폴더 이름을 바꾼 뒤 다시 시도하세요.",
};

/**
 * 파일 쓰기 오류 → 경계 오류
 * @returns 알려진 원인은 한국어 원인 + 다음 행동, 모르면 원래 메시지
 */
export const writeErrorOf = (error: unknown): IpcError => {
  const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  return ipcError("FILE_WRITE_FAILED", WRITE_ERRORS[code] ?? (error instanceof Error ? error.message : String(error)));
};

/**
 * 파일 저장: 읽은 뒤 외부에서 바뀌었으면 거부 (ED-02·03)
 * @param expectedMtimeMs - 읽을 때의 mtime, 새 파일이면 null
 * @returns 저장 후 mtime 또는 FILE_CHANGED_EXTERNALLY
 */
export const writeFile = async (
  root: string,
  path: ProjectPath,
  text: string,
  expectedMtimeMs: number | null,
): FsResult<{ readonly mtimeMs: number }> => {
  const guarded = await resolveEditorPath(root, path);
  const current = guarded.ok ? ((await statOrNull(guarded.value))?.mtimeMs ?? null) : null;
  return !guarded.ok
    ? guarded
    : !unchangedSince(current, expectedMtimeMs)
      ? err(ipcError("FILE_CHANGED_EXTERNALLY", `다른 곳에서 파일이 바뀌었습니다: ${path}`))
      : mkdir(dirname(guarded.value), { recursive: true })
          .then(() => writeRaw(guarded.value, text, "utf8"))
          .then(() => stat(guarded.value))
          .then(({ mtimeMs }) => ok({ mtimeMs }))
          .catch((error: unknown) => err(writeErrorOf(error)));
};

/**
 * 새 파일·폴더 만들기 (FM-06): 중간 폴더는 함께 만들고, 이미 있으면 FILE_EXISTS
 * @param type - "file"이면 빈 파일, "dir"이면 폴더
 */
export const createEntry = async (
  root: string,
  path: ProjectPath,
  type: "file" | "dir",
): FsResult<Record<string, never>> => {
  const guarded = await resolveInRoot(root, path);
  return !guarded.ok
    ? guarded
    : (await exists(guarded.value))
      ? err(ipcError("FILE_EXISTS", `이미 있는 이름입니다: ${path}`))
      : type === "dir"
        ? mkdir(guarded.value, { recursive: true }).then(() => ok({}))
        : mkdir(dirname(guarded.value), { recursive: true })
            // wx: 확인과 생성 사이에 생긴 파일을 덮어쓰지 않음
            .then(() => writeRaw(guarded.value, "", { flag: "wx" }))
            .then(
              () => ok({}),
              (error: unknown) =>
                errnoOf(error) === "EEXIST"
                  ? err(ipcError("FILE_EXISTS", `이미 있는 이름입니다: ${path}`))
                  : Promise.reject(error),
            );
};

// 새 이름 경로: 부모만 실제 경로로 풀고 이름은 요청 그대로 (realpath가 대소문자를 기존 이름으로 되돌리므로)
const resolveTarget = (root: string, path: ProjectPath): FsResult<string> => guardEntry([root], join(root, path));

// 대상이 원본과 같은 항목인지 (대소문자만 바꾸는 이름 변경: macOS 기본 볼륨은 대소문자 무시)
const sameEntry = async (a: string, b: string): Promise<boolean> => {
  const [x, y] = await Promise.all([lstat(a).catch(() => null), lstat(b).catch(() => null)]);
  return x !== null && y !== null && x.ino === y.ino && x.dev === y.dev;
};

// 폴더를 자기 자신이나 하위로 옮기는지 ("src" → "src/a")
const isSelfOrDescendant = (from: ProjectPath, to: ProjectPath): boolean => to === from || to.startsWith(`${from}/`);

/**
 * 이름 변경·이동 (FM-06): 덮어쓰지 않음, 대상 폴더가 없으면 만듦
 * @returns 성공 또는 FILE_NOT_FOUND·FILE_EXISTS·INVALID_INPUT
 */
export const moveEntry = async (root: string, from: ProjectPath, to: ProjectPath): FsResult<Record<string, never>> => {
  // 원본도 항목 자체로 (심볼릭 링크를 옮길 때 가리키는 폴더가 옮겨지지 않게)
  const [source, target] = await Promise.all([resolveTarget(root, from), resolveTarget(root, to)]);
  return !source.ok
    ? source
    : !target.ok
      ? target
      : isSelfOrDescendant(from, to)
        ? err(ipcError("INVALID_INPUT", `폴더를 자기 안으로 옮길 수 없습니다: ${from} → ${to}`))
        : !(await exists(source.value))
          ? err(ipcError("FILE_NOT_FOUND", `파일이 없습니다: ${from}`))
          : (await exists(target.value)) && !(await sameEntry(source.value, target.value))
            ? err(ipcError("FILE_EXISTS", `이미 있는 이름입니다: ${to}`))
            : mkdir(dirname(target.value), { recursive: true })
                .then(() => rename(source.value, target.value))
                .then(() => ok({}));
};

/**
 * 밖에서 끌어 온 파일·폴더 복사 (탐색기 드롭): 덮어쓰지 않음, 폴더는 하위까지, 링크는 그대로
 * @param from - 원본 절대 경로
 * @returns 성공 또는 FILE_NOT_FOUND·FILE_EXISTS·FILE_WRITE_FAILED
 */
export const importEntry = async (root: string, from: string, to: ProjectPath): FsResult<Record<string, never>> => {
  const target = await resolveTarget(root, to);
  return !target.ok
    ? target
    : !(await exists(from))
      ? err(ipcError("FILE_NOT_FOUND", `파일이 없습니다: ${from}`))
      : (await exists(target.value))
        ? err(ipcError("FILE_EXISTS", `이미 있는 이름입니다: ${to}`))
        : cp(from, target.value, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true }).then(
            () => ok({}),
            (error: unknown) => err(writeErrorOf(error)),
          );
};
