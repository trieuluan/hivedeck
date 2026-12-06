import { useTranslation } from "react-i18next";
import { ListChecksIcon, CaretDownIcon } from "@phosphor-icons/react";
import { Circle, Check, CircleDot, XCircle } from "lucide-react";
import { cn } from "../lib/cn";

export interface TodoItemLike {
  content: string;
  status?: string | null;
}

interface ChatTodoListProps {
  todos: TodoItemLike[];
  expanded?: boolean;
  onToggle?: () => void;
  updateCount?: number;
  onOpenWorkbench?: () => void;
}

function normalizeTodoStatus(status?: string | null) {
  const s = (status || "").toLowerCase();
  if (s === "completed" || s === "done") return "completed";
  if (
    s === "in_progress" ||
    s === "in-progress" ||
    s === "active" ||
    s === "running"
  )
    return "in_progress";
  if (s === "cancelled" || s === "canceled" || s === "skipped")
    return "cancelled";
  if (s === "failed" || s === "error") return "failed";
  return "pending";
}

function getStatusIcon(status?: string | null) {
  const norm = normalizeTodoStatus(status);
  if (norm === "completed")
    return <Check aria-hidden className="h-4 w-4 text-success" />;
  if (norm === "in_progress")
    return <CircleDot aria-hidden className="h-4 w-4 text-sky-400" />;
  if (norm === "cancelled")
    return <Circle aria-hidden className="h-4 w-4 text-gray-400" />;
  if (norm === "failed")
    return <XCircle aria-hidden className="h-4 w-4 text-error" />;
  return <Circle aria-hidden className="h-4 w-4 text-muted-foreground" />;
}

export function ChatTodoList({
  todos,
  expanded,
  onToggle,
  updateCount,
  onOpenWorkbench,
}: ChatTodoListProps) {
  const { t } = useTranslation("tasks");
  const total = todos.length;
  const completed = todos.filter(
    (item) => normalizeTodoStatus(item.status) === "completed",
  ).length;
  const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;
  const activeTodo = todos.find(
    (item) => normalizeTodoStatus(item.status) === "in_progress",
  );

  return (
    <div className="my-1.5 rounded-md border border-border bg-secondary/30 px-3 py-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div
          className="flex items-center gap-2 text-low cursor-pointer min-w-0 flex-1"
          onClick={onToggle}
          role="button"
        >
          <ListChecksIcon
            className={cn(
              "shrink-0 size-icon-base",
              total > 0 && percentage === 100 ? "text-success" : "text-sky-400",
            )}
          />
          <span className="font-semibold text-high truncate">
            {t("conversation.updatedTodos")}
          </span>
          {total > 0 && (
            <span
              className={cn(
                "shrink-0 font-ibm-plex-mono text-[11px]",
                percentage === 100 ? "text-success" : "text-sky-400",
              )}
            >
              {completed}/{total} ({percentage}%)
            </span>
          )}
          {updateCount != null && updateCount > 1 && (
            <span className="hidden sm:inline-flex shrink-0 rounded border border-border bg-primary/70 px-1.5 py-0.5 font-ibm-plex-mono text-[10px] text-low">
              Gộp {updateCount} lần cập nhật
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onOpenWorkbench && total > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenWorkbench();
              }}
              className="rounded border border-sky-500/35 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-300 hover:bg-sky-500/20 transition-colors"
            >
              Workbench →
            </button>
          )}
          <button
            type="button"
            onClick={onToggle}
            aria-label={expanded ? "Collapse steps" : "Expand steps"}
            className="text-low hover:text-normal p-0.5"
          >
            <CaretDownIcon
              className={cn(
                "shrink-0 size-icon-base transition-transform",
                expanded && "rotate-180",
              )}
            />
          </button>
        </div>
      </div>

      {!expanded && activeTodo && (
        <div className="mt-1.5 flex items-center gap-1.5 border-t border-border/60 pt-1.5 text-[11px] text-sky-300">
          <CircleDot aria-hidden className="size-3 shrink-0 text-sky-400" />
          <span className="truncate">Đang làm: {activeTodo.content}</span>
        </div>
      )}

      {expanded && todos.length > 0 && (
        <ul className="mt-2 space-y-1.5 border-t border-border/60 pt-2">
          {todos.map((todo, index) => {
            const norm = normalizeTodoStatus(todo.status);
            return (
              <li
                key={`${todo.content}-${index}`}
                className="flex items-start gap-2"
              >
                <span className="pt-0.5 h-4 w-4 flex items-center justify-center shrink-0">
                  {getStatusIcon(todo.status)}
                </span>
                <span
                  className={cn(
                    "flex-1 leading-5 break-words",
                    norm === "completed" && "text-low line-through",
                    norm === "cancelled" && "text-gray-400 line-through",
                    norm === "in_progress" && "font-medium text-high",
                    norm === "failed" && "text-error",
                    norm === "pending" && "text-normal",
                  )}
                >
                  {todo.content}
                </span>
                {norm === "in_progress" && (
                  <span className="shrink-0 font-ibm-plex-mono text-[10px] text-sky-400 pt-0.5">
                    đang chạy
                  </span>
                )}
                {norm === "cancelled" && (
                  <span className="shrink-0 font-ibm-plex-mono text-[10px] text-gray-400 pt-0.5">
                    bỏ qua
                  </span>
                )}
                {norm === "failed" && (
                  <span className="shrink-0 font-ibm-plex-mono text-[10px] text-error pt-0.5">
                    lỗi
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
