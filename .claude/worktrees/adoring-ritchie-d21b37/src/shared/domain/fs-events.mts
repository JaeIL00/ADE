import { z } from "zod";
import type { ProjectPath } from "./brand.mts";
import type { DiagnosticsBatch, TsStatus } from "./diagnostics.mts";

// 파일 변경 종류 (@parcel/watcher와 같은 이름)
export type FsChangeType = "create" | "update" | "delete";

export type FsChange = { readonly type: FsChangeType; readonly path: ProjectPath };

// 파일 감시 상태: 폴링이면 펼친 폴더·열린 파일 변경만 감지 (reason: 네이티브 감시 실패 원인)
export const WatcherStatusSchema = z.object({
  mode: z.enum(["native", "polling"]),
  reason: z.string().optional(),
});
export type WatcherStatus = z.infer<typeof WatcherStatusSchema>;

// Workspace Host 스트림 이벤트 (M1-05)
export type WorkspaceEvent =
  | { readonly type: "fs.changed"; readonly changes: readonly FsChange[] }
  // 감시 이벤트가 유실됨 (FSEvents 드롭): 어떤 파일이 바뀌었는지 모르므로 전체 다시 확인
  | { readonly type: "fs.rescan" }
  | { readonly type: "watcher.mode"; readonly mode: "native" | "polling"; readonly reason?: string }
  // head: HEAD·refs가 바뀜 (커밋·브랜치 전환·fetch·push), index: 인덱스가 바뀜 (stage·unstage·커밋)
  | { readonly type: "git.changed"; readonly head: boolean; readonly index: boolean }
  // TS 진단 (M4.5): 상태 변화와 파일별 진단 배치
  | { readonly type: "ts.status"; readonly status: TsStatus }
  | { readonly type: "ts.diagnostics"; readonly batch: DiagnosticsBatch };
