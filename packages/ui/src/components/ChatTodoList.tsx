import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CaretDownIcon } from '@phosphor-icons/react';
import { cn } from '../lib/cn';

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

export type NormalizedTodoStatus =
  | 'completed'
  | 'in_progress'
  | 'cancelled'
  | 'failed'
  | 'pending';

const RING_RADIUS = 6.2;
const RING_CIRCUMFERENCE = +(2 * Math.PI * RING_RADIUS).toFixed(2);
const JUST_COMPLETED_DURATION_MS = 360;

export function normalizeTodoStatus(
  status?: string | null
): NormalizedTodoStatus {
  const s = (status || '').toLowerCase();
  if (s === 'completed' || s === 'done') return 'completed';
  if (
    s === 'in_progress' ||
    s === 'in-progress' ||
    s === 'active' ||
    s === 'running'
  ) {
    return 'in_progress';
  }
  if (s === 'cancelled' || s === 'canceled' || s === 'skipped') {
    return 'cancelled';
  }
  if (s === 'failed' || s === 'error') return 'failed';
  return 'pending';
}

export function MiniHexBeacon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      data-testid="todo-mini-hex-beacon"
      viewBox="0 0 18 18"
      fill="none"
      className={cn('size-4 overflow-visible text-brand', className)}
    >
      <g className="hd-todo-hex-ring">
        <polygon
          points="9,1.9 15.1,5.45 15.1,12.55 9,16.1 2.9,12.55 2.9,5.45"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeDasharray="4.1 2.3"
          strokeLinejoin="round"
        />
      </g>
      <polygon
        className="hd-todo-hex-core"
        points="9,5.8 11.8,7.4 11.8,10.6 9,12.2 6.2,10.6 6.2,7.4"
        fill="currentColor"
      />
    </svg>
  );
}

export function RunningPill() {
  return (
    <span className="hd-todo-running-pill inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 font-ibm-plex-mono text-[10px]">
      <span>đang chạy</span>
      <span aria-hidden="true" className="inline-flex items-center gap-0.5">
        <i className="hd-todo-dot" />
        <i className="hd-todo-dot" />
        <i className="hd-todo-dot" />
      </span>
    </span>
  );
}

export function HeaderProgressIcon({
  percentage,
  allDone,
  hasFailed,
}: {
  percentage: number;
  allDone: boolean;
  hasFailed: boolean;
}) {
  if (allDone) {
    return (
      <svg
        aria-hidden="true"
        data-testid="todo-header-ring-done"
        viewBox="0 0 18 18"
        fill="none"
        className="size-4 shrink-0 text-success"
      >
        <circle
          className="hd-todo-ring-done"
          cx="9"
          cy="9"
          r="7"
          fill="currentColor"
          fillOpacity="0.16"
          stroke="currentColor"
          strokeWidth="1.35"
        />
        <path
          className="hd-todo-check"
          d="M5.7 9.2 8 11.4 12.3 6.9"
          stroke="currentColor"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  const offset = +(RING_CIRCUMFERENCE * (1 - percentage / 100)).toFixed(2);

  return (
    <svg
      aria-hidden="true"
      data-testid="todo-header-ring"
      viewBox="0 0 18 18"
      fill="none"
      className={cn('size-4 shrink-0', hasFailed ? 'text-error' : 'text-brand')}
    >
      <circle
        cx="9"
        cy="9"
        r={RING_RADIUS}
        stroke="currentColor"
        strokeOpacity="0.2"
        strokeWidth="2"
      />
      <circle
        data-testid="todo-header-ring-arc"
        className="hd-todo-ring-arc"
        cx="9"
        cy="9"
        r={RING_RADIUS}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={RING_CIRCUMFERENCE}
        strokeDashoffset={offset}
        transform="rotate(-90 9 9)"
      />
    </svg>
  );
}

export function StepStatusIcon({ status }: { status: NormalizedTodoStatus }) {
  if (status === 'completed') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 18 18"
        fill="none"
        className="size-4 text-success"
      >
        <path
          className="hd-todo-check"
          d="M4.2 9.4 7.5 12.6 14 5.8"
          stroke="currentColor"
          strokeWidth="1.95"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (status === 'in_progress') {
    return <MiniHexBeacon />;
  }
  if (status === 'failed') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 18 18"
        fill="none"
        className="size-4 text-error hd-todo-err-shake"
      >
        <circle
          cx="9"
          cy="9"
          r="6"
          fill="currentColor"
          fillOpacity="0.14"
          stroke="currentColor"
          strokeWidth="1.4"
        />
        <path
          d="M6.8 6.8 11.2 11.2M11.2 6.8 6.8 11.2"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (status === 'cancelled') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 18 18"
        fill="none"
        className="size-4 text-low opacity-65"
      >
        <circle
          cx="9"
          cy="9"
          r="5.8"
          stroke="currentColor"
          strokeDasharray="2.4 2.2"
          strokeWidth="1.25"
        />
        <path
          d="M6.5 9h5"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 18 18"
      fill="none"
      className="size-4 text-low opacity-60"
    >
      <circle cx="9" cy="9" r="5.8" stroke="currentColor" strokeWidth="1.35" />
    </svg>
  );
}

export function ChatTodoList({
  todos,
  expanded = false,
  onToggle,
  updateCount,
  onOpenWorkbench,
}: ChatTodoListProps) {
  const { t } = useTranslation('tasks');
  const prevStatusesRef = useRef<NormalizedTodoStatus[]>([]);
  const [justCompleted, setJustCompleted] = useState<Set<number>>(
    () => new Set()
  );

  const normalizedStatuses = todos.map((item) =>
    normalizeTodoStatus(item.status)
  );
  const statusSignature = normalizedStatuses.join('|');

  useEffect(() => {
    const prev = prevStatusesRef.current;
    const newlyDone: number[] = [];
    normalizedStatuses.forEach((status, index) => {
      if (
        prev.length > index &&
        prev[index] !== 'completed' &&
        status === 'completed'
      ) {
        newlyDone.push(index);
      }
    });
    prevStatusesRef.current = normalizedStatuses;

    if (newlyDone.length === 0) return;

    setJustCompleted(new Set(newlyDone));
    const timer = window.setTimeout(() => {
      setJustCompleted(new Set());
    }, JUST_COMPLETED_DURATION_MS);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusSignature]);

  const total = todos.length;
  const completed = normalizedStatuses.filter((s) => s === 'completed').length;
  const hasFailed = normalizedStatuses.some((s) => s === 'failed');
  const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;
  const allDone = total > 0 && completed === total && !hasFailed;
  const activeTodo = todos.find(
    (_, index) => normalizedStatuses[index] === 'in_progress'
  );

  return (
    <div className="my-1.5 rounded-md border border-border bg-secondary/30 px-3 py-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div
          className="flex items-center gap-2 text-low cursor-pointer min-w-0 flex-1"
          onClick={onToggle}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onToggle?.();
            }
          }}
        >
          <HeaderProgressIcon
            percentage={percentage}
            allDone={allDone}
            hasFailed={hasFailed}
          />
          <span className="font-semibold text-high truncate">
            {t('conversation.updatedTodos')}
          </span>
          {total > 0 && (
            <span
              className={cn(
                'shrink-0 font-ibm-plex-mono text-[11px] transition-colors',
                allDone
                  ? 'text-success'
                  : hasFailed
                    ? 'text-error'
                    : 'hd-todo-accent-text'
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
              className="hd-todo-workbench-btn rounded border px-2 py-0.5 text-[11px] font-medium transition-colors"
            >
              Workbench →
            </button>
          )}
          <button
            type="button"
            onClick={onToggle}
            aria-label={expanded ? 'Collapse steps' : 'Expand steps'}
            className="text-low hover:text-normal p-0.5"
          >
            <CaretDownIcon
              className={cn(
                'shrink-0 size-icon-base transition-transform duration-200',
                expanded && 'rotate-180'
              )}
            />
          </button>
        </div>
      </div>

      {total > 0 && (
        <div className="mt-2 hd-todo-rail" aria-hidden="true">
          <div
            data-testid="todo-progress-fill"
            className={cn(
              'hd-todo-rail-fill',
              allDone && 'is-done',
              hasFailed && !allDone && 'is-error',
              !allDone && !hasFailed && Boolean(activeTodo) && 'is-active'
            )}
            style={{ width: `${percentage}%` }}
          />
        </div>
      )}

      {activeTodo && (
        <div
          className={cn('hd-todo-collapse', expanded && 'is-collapsed')}
          aria-hidden={expanded}
        >
          <div className="hd-todo-collapse-inner">
            <div className="mt-2 flex items-center justify-between gap-2 text-[11px] hd-todo-accent-text">
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex size-4 shrink-0 items-center justify-center">
                  <MiniHexBeacon />
                </span>
                <span className="truncate">
                  Đang làm:{' '}
                  <span className="font-medium text-high">
                    {activeTodo.content}
                  </span>
                </span>
              </div>
              <RunningPill />
            </div>
          </div>
        </div>
      )}

      {todos.length > 0 && (
        <div
          className={cn('hd-todo-collapse', !expanded && 'is-collapsed')}
          aria-hidden={!expanded}
        >
          <div className="hd-todo-collapse-inner">
            <ul className="mt-2 space-y-1.5">
              {todos.map((todo, index) => {
                const norm = normalizedStatuses[index] ?? 'pending';
                const isJustCompleted = justCompleted.has(index);
                return (
                  <li
                    key={`${todo.content}-${index}`}
                    className={cn(
                      'flex items-start gap-2',
                      isJustCompleted && 'is-just-completed'
                    )}
                  >
                    <span className="pt-0.5 h-4 w-4 flex items-center justify-center shrink-0">
                      <StepStatusIcon status={norm} />
                    </span>
                    <span
                      className={cn(
                        'flex-1 min-w-0 leading-5 break-words',
                        norm === 'completed' && 'text-low',
                        norm === 'cancelled' && 'text-low opacity-75',
                        norm === 'in_progress' && 'font-medium text-high',
                        norm === 'failed' && 'text-error',
                        norm === 'pending' && 'text-normal'
                      )}
                    >
                      {norm === 'completed' || norm === 'cancelled' ? (
                        <span
                          data-testid="todo-strike-text"
                          className="hd-todo-strike"
                        >
                          {todo.content}
                        </span>
                      ) : (
                        todo.content
                      )}
                    </span>
                    {norm === 'in_progress' && <RunningPill />}
                    {norm === 'cancelled' && (
                      <span className="shrink-0 font-ibm-plex-mono text-[10px] text-low pt-0.5">
                        bỏ qua
                      </span>
                    )}
                    {norm === 'failed' && (
                      <span className="shrink-0 font-ibm-plex-mono text-[10px] text-error pt-0.5">
                        lỗi
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
