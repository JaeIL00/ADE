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

/**
 * 항목 자체를 다루는 작업(이동·휴지통) 경로 검증: 마지막 심볼릭 링크는 따라가지 않고, 루트 자체는 거부
 * @returns 실제 부모 경로 + 이름 또는 PATH_OUTSIDE_WORKSPACE
 */
export const guardEntry = async (roots: readonly string[], requested: string): Promise<Result<string, IpcError>> => {
  const parent = await guardPath(roots, dirname(requested));
  return parent.ok ? ok(join(parent.value, basename(requested))) : parent;
};
