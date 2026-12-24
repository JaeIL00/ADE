import { useEffect, useRef } from "react";
import { enteredScope, useScope } from "../../stores/scope.mts";
import { onScopeEvent } from "../../ipc/main-events.mts";
import { useToast } from "../../components/ui/Toast.tsx";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { enterWorkspace } from "./use-workspaces.mts";

// 주의 종류별 제목 (설계 9장, 목업 17-13)
const titleOf = (kind: "approval" | "question" | "done" | "error", name: string): string =>
  kind === "approval"
    ? `${name}가 승인을 기다립니다`
    : kind === "question"
      ? `${name}에서 Claude가 묻습니다`
      : kind === "error"
        ? `${name} 응답 실패`
        : `${name} 응답 완료`;

/**
 * 보고 있지 않은 작업 공간의 주의 Toast (설계 6.3·9장): 동시에 하나, 같은 작업 공간이면 제자리 갱신
 * 동작은 [들어가기] 하나 (그 자리 승인 없음, D5). 완료는 기본 끔 (레일의 새 결과 점으로 충분)
 * @param showDone - 설정 "완료 Toast" (기본 끔)
 */
export const WorkspaceAttentionToasts: React.FC<{ readonly showDone: boolean }> = ({ showDone }) => {
  const toast = useToast();
  const current = useRef<{ readonly id: string; readonly workspace: string } | null>(null);
  const scope = useScope();
  useEffect(
    () =>
      hasAdeBridge()
        ? onScopeEvent(scope, (event) => {
            // 화면이 하나라 Toast도 들어가 있는 작업 공간에서만 (작업 공간마다 겹쳐 뜨지 않게)
            const shown =
              enteredScope() === scope && event.type === "workspaces.attention" && (event.kind !== "done" || showDone);
            const options =
              event.type === "workspaces.attention"
                ? {
                    title: titleOf(event.kind, event.name),
                    ...(event.text ? { description: event.text } : {}),
                    type: event.kind === "error" ? "error" : "attention",
                    actionProps: { children: "들어가기 ⌥⌘A", onClick: () => enterWorkspace(event.id) },
                  }
                : null;
            const same = event.type === "workspaces.attention" && current.current?.workspace === event.id;
            shown && options && same && current.current && toast.update(current.current.id, options);
            const added = shown && options && !same ? toast.add(options) : null;
            added && current.current && toast.close(current.current.id);
            added && event.type === "workspaces.attention" && (current.current = { id: added, workspace: event.id });
          })
        : undefined,
    [showDone, toast, scope],
  );
  return null;
};
