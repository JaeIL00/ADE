import { realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { type IpcError, ipcError } from "#shared/ipc/rpc.mts";
import { type Result, err, ok } from "#shared/result.mts";

// root 안의 경로인지 판정 ("..foo" 같은 파일명은 허용)
export const isInside = (root: string, target: string): boolean => {
  const rel = relative(root, target);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
};

// 존재하지 않는 경로는 부모의 실제 경로 + 파일명으로 해석
const resolveReal = async (path: string): Promise<string> =>
  realpath(path).catch(async () => join(await resolveReal(dirname(path)), basename(path)));

/**
 * 파일 작업 대상 경로 검증 (ARCH 4.4)
 * @param roots - 허용 루트 (열린 프로젝트, 앱 데이터 폴더)
 * @param requested - 요청 경로
 * @returns 실제 경로 또는 PATH_OUTSIDE_WORKSPACE
 */
export const guardPath = async (roots: readonly string[], requested: string): Promise<Result<string, IpcError>> => {
  const [real, realRoots] = await Promise.all([resolveReal(requested), Promise.all(roots.map(resolveReal))]);
  return realRoots.some((root) => isInside(root, real))
    ? ok(real)
    : err(ipcError("PATH_OUTSIDE_WORKSPACE", `프로젝트 밖의 경로는 열 수 없습니다: ${requested}`));
};
