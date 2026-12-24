import type { TodoItem } from "#shared/domain/tool.mts";
import { Disclosure } from "../../components/ui/Disclosure.tsx";
import { cn } from "../../lib/cn.mts";
import { useChatStore } from "../../stores/chat.mts";
import { Icon } from "../../theme/icons.tsx";
import { Meter } from "../../components/ui/Meter.tsx";

const STATUS_ICON = { completed: "resultSuccess", pending: "todoPending" } as const;

// 진행 중 표시 (목업 14-02): 액센트 링 + 가운데 점, 정적 — 반복 애니메이션은 진행 상태 줄·Glow 두 곳뿐 (DS 7.5)
const ActiveMark: React.FC<{ readonly className?: string }> = ({ className }) => (
  <span
    aria-hidden
    data-todo-active=""
    className={cn("flex size-5 shrink-0 items-center justify-center rounded-full border-2 border-accent", className)}
  >
    <span className="size-2 rounded-full bg-accent" />
  </span>
);

// 항목 상태 표시 (대화 위 작업 목록·개요 패널 공용): 완료 초록 체크 · 진행 중 정적 링 · 대기 빈 원
export const TodoStatusMark: React.FC<{ readonly status: TodoItem["status"]; readonly className?: string }> = ({
  status,
  className,
}) =>
  status === "in_progress" ? (
    <ActiveMark {...(className ? { className } : {})} />
  ) : (
    <Icon concept={STATUS_ICON[status]} size={12} className={cn(status === "completed" && "text-success", className)} />
  );

// 항목 글자: 완료는 흐린 글자만 (목업 14-02: 취소선 없음 — 한 일을 지운 것처럼 보이고 읽기 어려움), 진행 중은 굵게
export const todoTextClass = (status: TodoItem["status"]): string =>
  status === "completed" ? "text-fg-tertiary" : status === "in_progress" ? "font-semibold text-fg" : "text-fg";

// 진행 요약: 완료/전체와 지금 하는 일
export const todoSummary = (
  todos: readonly TodoItem[],
): { readonly done: number; readonly total: number; readonly current: string | null } => {
  const current = todos.find((todo) => todo.status === "in_progress");
  return {
    done: todos.filter((todo) => todo.status === "completed").length,
    total: todos.length,
    current: current ? (current.activeForm ?? current.content) : null,
  };
};

/**
 * 작업 목록 (M2-12, CH-11, 목업 14-02): 대화 상단 고정, 접기, 완료·진행·대기 표시 + 진행 미터
 */
export const TodoList: React.FC = () => {
  const todos = useChatStore((state) => state.todos);
  const summary = todoSummary(todos);
  return todos.length > 0 ? (
    <div data-component="TodoList" className="mx-auto w-full max-w-content-max px-inset-content pt-2">
      <div className="rounded-lg bg-surface-raised px-2 py-1 elevation-sm">
        <Disclosure
          summary={
            <span className="flex min-w-0 flex-1 items-center gap-2 text-callout">
              <Icon concept="todoList" size={12} className="text-fg-secondary" />
              <span className="shrink-0 text-fg-secondary numeric">
                작업 {summary.done}/{summary.total}
              </span>
              {summary.current && <span className="min-w-0 flex-1 truncate text-fg">{summary.current}</span>}
              {/* 얼마나 남았는지 한눈에 (목업 14-02 48px 미터) */}
              <Meter
                percent={Math.round((summary.done / summary.total) * 100)}
                level="normal"
                label={`작업 ${summary.done}/${summary.total} 완료`}
                className="ml-auto"
              />
            </span>
          }
        >
          <ul className="flex flex-col gap-px pb-1 pl-inset-card">
            {todos.map((todo, index) => (
              <li
                key={`${index}:${todo.content}`}
                className={cn("flex items-center gap-2 text-callout", todoTextClass(todo.status))}
              >
                <TodoStatusMark status={todo.status} />
                <span className="sr-only">
                  {todo.status === "completed" ? "완료" : todo.status === "in_progress" ? "진행 중" : "대기"}
                </span>
                {todo.content}
              </li>
            ))}
          </ul>
        </Disclosure>
      </div>
    </div>
  ) : null;
};
