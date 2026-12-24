import { createScoped } from "./scope.mts";
import type { ProjectPath } from "#shared/domain/brand.mts";

// 다른 화면(터미널 출력 링크 등)이 프로젝트 파일을 그 줄로 열기 — 작업 공간이 연결 (문제 위치 이동과 같은 길)
type OpenBridge = {
  readonly root: string | null;
  readonly openAt: ((path: ProjectPath, line: number | null, column: number | null) => void) | null;
};

export const useOpenBridge = createScoped<OpenBridge>(() => ({ root: null, openAt: null }));
