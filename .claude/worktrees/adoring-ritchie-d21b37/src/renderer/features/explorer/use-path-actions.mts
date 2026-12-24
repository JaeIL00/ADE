import { useMemo } from "react";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { IpcResult } from "#shared/ipc/rpc.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { absolutePathOf } from "./file-ops.mts";

export type PathActions = {
  readonly reveal: (path: ProjectPath) => Promise<void>;
  readonly copyPath: (path: ProjectPath, relative: boolean) => Promise<void>;
  // 임의 문자열 복사 (경로:줄 등)
  readonly copyText: (text: string, title: string) => Promise<void>;
};

type PathActionsDeps = {
  readonly root: string;
  readonly showError: (message: string) => void;
  readonly notify: (title: string) => void;
};

// 결과 → 오류 문구 (성공이면 null)
const errorOf = (result: IpcResult<unknown>): string | null => (result.ok ? null : result.error.message);

// Main 명령: 미리보기(브리지 없음)에서는 안내만
export const invokeMain = async (run: () => Promise<IpcResult<unknown>>): Promise<string | null> =>
  hasAdeBridge() ? errorOf(await run()) : "데스크톱 앱에서만 쓸 수 있습니다.";

/**
 * 경로 동작 (탐색기·검색 공용): Finder에서 보기, 경로 복사
 */
export const usePathActions = ({ root, showError, notify }: PathActionsDeps): PathActions =>
  useMemo(() => {
    const copyText = async (text: string, title: string): Promise<void> => {
      const error = await invokeMain(() => window.ade.invoke("clipboard.writeText", { text }));
      error ? showError(error) : notify(title);
    };
    return {
      reveal: async (path) => {
        const error = await invokeMain(() => window.ade.invoke("fs.reveal", { root, path }));
        error && showError(error);
      },
      copyPath: (path, relative) =>
        copyText(relative ? path : absolutePathOf(root, path), relative ? "상대 경로 복사함" : "경로 복사함"),
      copyText,
    };
  }, [root, showError, notify]);
