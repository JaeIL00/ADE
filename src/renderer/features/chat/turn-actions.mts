import { createContext, useContext } from "react";
import type { ProjectPath, TurnId } from "#shared/domain/brand.mts";
import { hiddenCount } from "../../lib/fold.mts";
import type { ChatSettings } from "../../stores/chat-config.mts";

// 턴 변경 파일의 diff 통계 한 줄
export type TurnFileStat = {
  readonly path: ProjectPath;
  readonly added: number;
  readonly deleted: number;
  readonly binary: boolean;
};

// 턴 변경 요약 카드가 쓰는 동작 (M4-06): App이 Workspace Host로 연결
export type TurnActions = {
  // Git 저장소인지 (아니면 비교·stage·되돌리기를 할 수 없음, 확인 전에는 true)
  readonly repo: boolean;
  // 프로젝트 루트 절대 경로 (도구 줄 경로를 프로젝트 기준으로)
  readonly root: string;
  // null: 통계를 모름(실패) — "+0 −0"으로 보이지 않게
  readonly loadStat: (paths: readonly ProjectPath[]) => Promise<readonly TurnFileStat[] | null>;
  readonly review: (path: ProjectPath) => void;
  // 저장소가 아닐 때 행을 누르면 파일 자체를 엶
  readonly open: (path: ProjectPath) => void;
  readonly stageAll: (paths: readonly ProjectPath[]) => Promise<void>;
  // stage 다음 단계: Git 패널을 열고 커밋 메시지로 포커스 (프롬프트 → 검토 → stage → 커밋 흐름을 잇기)
  readonly commit: () => void;
  // 되돌릴 수 없음 (R3 확인 후)
  readonly revert: (paths: readonly ProjectPath[]) => Promise<void>;
  // 되감기 (M4-08): 대화만 그 메시지 전으로 (파일은 유지)
  readonly rewind: (turnId: TurnId, messageId: string) => Promise<boolean>;
  // 보낸 메시지를 고쳐 그 지점부터 다시 대화
  readonly editAndResend: (turnId: TurnId, messageId: string, text: string) => Promise<boolean>;
  // Claude가 만든 HTML을 기본 브라우저로 (절대·상대 경로, 프로젝트 밖이면 오류 안내)
  readonly openInBrowser: (target: string) => void;
  // 대화의 파일 링크 → 편집기에서 그 줄로 (프로젝트 안 경로만)
  readonly openAt?: (path: ProjectPath, line: number | null) => void;
  // 실행 중인 Bash·서브에이전트 도구 호출을 백그라운드로 (M0-S15)
  readonly sendToBackground?: (toolUseId: string) => void;
  // 이 메시지까지의 대화로 새 작업 공간 분기 (설계 6.6). 저장소가 아니거나 대화가 없으면 없음
  readonly forkToWorkspace?: (upToMessageId: string | null, prompt: string) => void;
  // 하단 패널 작업 탭 열기 (백그라운드로 실행한 명령 카드에서)
  readonly showJobs?: () => void;
  // 백그라운드 작업 출력 (카드의 포트 링크, 목업 14-09)
  readonly jobOutput?: (taskId: string) => Promise<string | null>;
  // 이 대화의 "항상 허용" 규칙 모두 해제 (CH-17, 권한 모드 메뉴)
  readonly clearSessionRules?: () => void;
  // 권한 규칙 시트 열기 (목업 14-12, 권한 모드 메뉴)
  readonly openPermissionRules?: () => void;
  // 메시지 바로 보내기 (컨텍스트 안내의 "/compact 실행", 목업 05-13)
  readonly sendMessage?: (text: string) => void;
  // 새 대화 (⌘N과 같음)
  readonly newChat?: () => void;
  // 로그인 만료 안내의 "터미널에서 로그인": 앱 안 터미널에 claude를 입력해 둠 (실행은 사용자가 ⏎로, 사전 점검과 같은 길)
  readonly openLoginTerminal?: () => void;
  // Bash 카드의 "터미널에서 다시 실행" (TM-05): 하단 터미널에 새 탭 "claude: 명령"을 열어 실행
  // sourceId: 다시 실행한 Bash 카드 (카드가 그 탭으로 가는 링크를 보임)
  readonly runInTerminal?: (command: string, sourceId?: string) => void;
  // 낡은 진단 줄의 "TS 서버 재시작" (TS-06, 상태 바·문제 패널과 같은 명령)
  readonly restartTs?: () => void;
  // 사용량 경고 기준 (설정, 모델 전환 제안의 위험 기준 — 목업 11-06)
  readonly usageThresholds?: readonly number[];
  // 위험 기준에서 모델 전환 제안을 보일지 (설정, 목업 12-06)
  readonly usageSuggestSwitch?: boolean;
  // 대화 설정 바꾸기 (설정 바와 같은 길: 모델 전환 제안)
  readonly changeConfig?: (patch: Partial<ChatSettings>) => void;
};

// 끝난 턴은 memo라 props 대신 컨텍스트로 전달
export const TurnActionsContext = createContext<TurnActions | null>(null);

export const useTurnActions = (): TurnActions | null => useContext(TurnActionsContext);

// 접었을 때 보이는 행 수 (DS 11.20)
export const SUMMARY_VISIBLE_ROWS = 6;
// 숨길 행이 이보다 적으면 접지 않음 ("1개 더 보기" 방지)
const MIN_HIDDEN_ROWS = 3;

/**
 * 요약 카드에 보일 행 (파일이 많으면 앞부분만)
 * @returns 보일 행과 숨긴 행 수
 */
export const visibleRows = <T,>(
  rows: readonly T[],
  expanded: boolean,
): { readonly shown: readonly T[]; readonly hidden: number } => {
  const hidden = expanded ? 0 : hiddenCount(rows.length, SUMMARY_VISIBLE_ROWS, MIN_HIDDEN_ROWS);
  return { shown: hidden > 0 ? rows.slice(0, SUMMARY_VISIBLE_ROWS) : rows, hidden };
};

// 합계 (+/−)
export const totalsOf = (stats: readonly TurnFileStat[]): { readonly added: number; readonly deleted: number } =>
  stats.reduce((sum, stat) => ({ added: sum.added + stat.added, deleted: sum.deleted + stat.deleted }), {
    added: 0,
    deleted: 0,
  });
