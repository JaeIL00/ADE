import type { CliInfo } from "#shared/domain/cli.mts";
import { cn } from "../../lib/cn.mts";
import { openSettings } from "../settings/open-settings.mts";

type CliTone = "ok" | "warning" | "danger";

// DS 11.14: 정상 success, 버전 불일치 warning, 미로그인·미설치 danger
export const cliTone = (info: CliInfo): CliTone =>
  !info.path || info.loggedIn === false ? "danger" : !info.compatible ? "warning" : "ok";

const DOT: Readonly<Record<CliTone, string>> = { ok: "bg-success", warning: "bg-warning", danger: "bg-danger" };

const describe = (info: CliInfo): string =>
  !info.path
    ? "claude CLI를 찾지 못했습니다"
    : info.loggedIn === false
      ? "로그인이 필요합니다"
      : [`claude ${info.version ?? ""}`.trim(), info.subscriptionType, !info.compatible ? "호환 범위 밖 버전" : null]
          .filter(Boolean)
          .join(" · ");

/**
 * 상태 바 CLI 상태 점 + 버전 (DS 11.14): 누르면 설정 › Claude Code (버전·업데이트·실행 파일 위치가 모인 곳)
 * 사용량·TS 항목처럼 상태 바 항목은 누를 수 있음 — 상태를 보고 바로 고치러 감
 */
export const CliStatusItem: React.FC<{ readonly info: CliInfo | null }> = ({ info }) =>
  info ? (
    <button
      type="button"
      data-component="CliStatusItem"
      title={`${describe(info)} · 설정 열기`}
      onClick={() => openSettings("claude")}
      className="flex h-full items-center gap-1 rounded-xs px-1 hover:bg-hover"
    >
      <span aria-hidden className={cn("size-2 rounded-full", DOT[cliTone(info)])} />
      <span className="sr-only">{describe(info)}, Claude Code 설정 열기</span>
      <span aria-hidden>{info.version ?? "claude 없음"}</span>
    </button>
  ) : null;
