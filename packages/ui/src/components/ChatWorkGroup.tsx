import { useId, type ReactNode } from "react";
import { CaretRightIcon, StackSimpleIcon } from "@phosphor-icons/react";
import { cn } from "../lib/cn";

interface ChatWorkGroupProps {
  /** Optional phase subtitle from update_focus / report_intent. */
  focus?: string | null;
  /** One-line summary, e.g. "Read 3 files, ran 2 commands". */
  label: string;
  expanded: boolean;
  onToggle: () => void;
  /** The collapsed rows, rendered only while expanded. */
  children: ReactNode;
  className?: string;
}

/**
 * A run of steps between two of the agent's messages (reads, searches,
 * commands, edits), folded into one quiet line. Expanding shows each step
 * on a thin rail, in place.
 */
export function ChatWorkGroup({
  focus,
  label,
  expanded,
  onToggle,
  children,
  className,
}: ChatWorkGroupProps) {
  const bodyId = useId();
  const trimmedFocus = focus?.trim() || null;
  return (
    <div className={cn("flex flex-col", className)}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-controls={bodyId}
        data-scroll-anchor-target=""
        className="group/work -mx-1.5 flex min-h-7 w-fit max-w-full items-center gap-2 rounded-md px-1.5 text-[13px] text-low transition-colors hover:bg-secondary/70 hover:text-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <StackSimpleIcon aria-hidden="true" className="size-3.5 shrink-0" />
        {trimmedFocus && label ? (
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            <span className="truncate font-medium text-normal/90">
              {trimmedFocus}
            </span>
            <span aria-hidden="true" className="shrink-0 opacity-45">
              ·
            </span>
            <span className="shrink-0 text-low">{label}</span>
          </span>
        ) : trimmedFocus ? (
          <span className="truncate font-medium text-normal/90">
            {trimmedFocus}
          </span>
        ) : (
          <span className="truncate">{label}</span>
        )}
        <CaretRightIcon
          aria-hidden="true"
          weight="bold"
          className={cn(
            "size-2.5 shrink-0 opacity-45 transition-[transform,opacity] duration-150 group-hover/work:opacity-90 group-focus-visible/work:opacity-90 motion-reduce:transition-none",
            expanded && "rotate-90 opacity-90",
          )}
        />
      </button>
      {expanded && (
        <div
          id={bodyId}
          className="ship-work-body ml-[6px] mt-0.5 flex flex-col border-l border-border pl-3.5 animate-in fade-in-0 slide-in-from-top-1 duration-150 motion-reduce:animate-none"
        >
          {children}
        </div>
      )}
    </div>
  );
}
