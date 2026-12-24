import { z } from "zod";
import type { CommandMap } from "./rpc.mts";
import { hostBaseCommands } from "./host.contract.mts";

const size = { cols: z.number().int().min(2).max(1000), rows: z.number().int().min(1).max(500) };

// 키 입력은 초당 수백 건이라 스키마 대신 typeof 검사 (ARCH 5.2)
const WriteInput = z.custom<{ terminalId: string; data: string }>(
  (value) =>
    typeof value === "object" &&
    value !== null &&
    typeof (value as { terminalId?: unknown }).terminalId === "string" &&
    typeof (value as { data?: unknown }).data === "string",
  "terminalId·data는 문자열이어야 합니다.",
);

// 출력 확인도 자주 오므로 typeof 검사
const AckInput = z.custom<{ terminalId: string; chars: number }>(
  (value) =>
    typeof value === "object" &&
    value !== null &&
    typeof (value as { terminalId?: unknown }).terminalId === "string" &&
    Number.isInteger((value as { chars?: unknown }).chars) &&
    (value as { chars: number }).chars > 0,
  "terminalId는 문자열, chars는 양의 정수여야 합니다.",
);

// Renderer가 이만큼 화면에 반영할 때마다 pty.ack로 알림 (Host는 확인받지 못한 양으로 셸을 멈추고 다시 흐르게 함)
export const PTY_ACK_CHARS = 5_000;

// Pty Host 명령 계약 (TM-01~04)
export const ptyCommands = {
  ...hostBaseCommands,
  // cwd: 프로젝트 루트 절대 경로 (Workspace Host가 realpath로 돌려준 값)
  "pty.create": {
    input: z.object({ cwd: z.string().refine((cwd) => cwd.startsWith("/"), "절대 경로여야 합니다."), ...size }),
    output: z.object({ terminalId: z.string(), shell: z.string() }),
  },
  "pty.write": { input: WriteInput, output: z.object({}) },
  "pty.resize": { input: z.object({ terminalId: z.string(), ...size }), output: z.object({}) },
  "pty.kill": { input: z.object({ terminalId: z.string() }), output: z.object({}) },
  // 출력 흐름 제어: 화면에 반영한 글자 수
  "pty.ack": { input: AckInput, output: z.object({}) },
} as const satisfies CommandMap;

export type PtyCommands = typeof ptyCommands;

// PTY 스트림 이벤트 (출력은 16ms 묶음)
export type PtyEvent =
  | { readonly type: "pty.data"; readonly terminalId: string; readonly data: string }
  | { readonly type: "pty.exit"; readonly terminalId: string; readonly code: number }
  // 전경 프로세스가 바뀜 (셸 → sleep·node → 셸). 탭 이름·실행 중 표시·닫기 확인 (목업 09-03)
  | { readonly type: "pty.process"; readonly terminalId: string; readonly process: string }
  // 로그인 셸(-l) 초기화가 실패(exit ≠ 0)하거나 timeoutMs 안에 끝나지 않아 rc 없이 최소 PATH(path) 셸로 다시 띄움 (목업 09-09 ②)
  | {
      readonly type: "pty.loginFallback";
      readonly terminalId: string;
      readonly reason: "timeout" | "exit";
      // reason이 exit일 때 로그인 셸의 종료 코드
      readonly code: number | null;
      readonly path: string;
      readonly timeoutMs: number;
    };
