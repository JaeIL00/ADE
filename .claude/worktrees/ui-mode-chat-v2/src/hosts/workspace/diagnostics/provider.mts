import { isAbsolute, relative } from "node:path";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { FsChange } from "#shared/domain/fs-events.mts";
import type { Definition, DiagnosticsBatch, TsServerInfo } from "#shared/domain/diagnostics.mts";
import type { Result } from "#shared/result.mts";

export type DiagError = { readonly code: "SPAWN_FAILED" | "INIT_FAILED" | "EXITED"; readonly message: string };

type Unsubscribe = () => void;

// 진단 제공자 공통 인터페이스 (ARCH 12.3)
export type DiagnosticsProvider = {
  readonly start: () => Promise<Result<TsServerInfo, DiagError>>;
  readonly openFile: (path: ProjectPath, text: string) => void;
  readonly changeFile: (path: ProjectPath, text: string) => void;
  readonly closeFile: (path: ProjectPath) => void;
  // 디스크 변경 알림 (서버가 자체 감시하지 않으므로 Workspace 감시기 이벤트를 전달)
  readonly filesChanged: (changes: readonly FsChange[]) => void;
  readonly restart: () => Promise<Result<TsServerInfo, DiagError>>;
  // 열린 파일의 위치(1부터)에서 정의 위치 (프로젝트 밖 정의는 열 수 없어 뺌)
  readonly definition: (path: ProjectPath, line: number, column: number) => Promise<readonly Definition[]>;
  readonly onDiagnostics: (listener: (batch: DiagnosticsBatch) => void) => Unsubscribe;
  // 예상치 못한 종료 (크래시 배너)
  readonly onExit: (listener: (info: { readonly code: number | null }) => void) => Unsubscribe;
  readonly dispose: () => Promise<void>;
};

/**
 * 서버가 준 절대 경로 → 프로젝트 기준 경로
 * @returns 프로젝트 밖(전역 lib.d.ts 등)이면 null
 */
export const projectPathOf = (root: string, file: string): ProjectPath | null => {
  const path = relative(root, file);
  return path === "" || path.startsWith("..") || isAbsolute(path) ? null : (path as ProjectPath);
};
