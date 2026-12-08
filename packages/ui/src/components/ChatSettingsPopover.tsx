import type { ReactNode } from "react";
import { CaretDownIcon, SlidersHorizontalIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { Popover, PopoverContent, PopoverTrigger } from "./Popover";

export function ChatSettingsPopover({
  children,
  disabled = false,
  summaryLabel,
  leadingIcon,
  modeBadge,
  executorHeader,
}: {
  children: ReactNode;
  disabled?: boolean;
  summaryLabel?: string;
  leadingIcon?: ReactNode;
  modeBadge?: ReactNode;
  executorHeader?: ReactNode;
}) {
  const { t } = useTranslation("common");
  const displayLabel =
    summaryLabel?.trim() || t("modelSelector.agentModelThinking");

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t("modelSelector.agentModelThinking")}
          title={displayLabel}
          disabled={disabled}
          className="flex h-cta min-w-0 max-w-full items-center gap-half rounded-sm border border-border bg-secondary px-base py-half text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-brand disabled:cursor-not-allowed disabled:opacity-50"
        >
          {leadingIcon ?? (
            <SlidersHorizontalIcon
              aria-hidden="true"
              className="size-icon-xs shrink-0 text-normal"
            />
          )}
          <span className="truncate text-normal">{displayLabel}</span>
          {modeBadge}
          <CaretDownIcon
            aria-hidden="true"
            className="size-icon-2xs shrink-0 text-normal"
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[min(25rem,calc(100vw-2rem))] p-3"
        aria-label={t("modelSelector.agentModelThinking")}
      >
        <div className="flex flex-col gap-2.5">
          {executorHeader && (
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border">
              {executorHeader}
            </div>
          )}
          {children}
        </div>
      </PopoverContent>
    </Popover>
  );
}
