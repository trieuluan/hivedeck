import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRightIcon,
  CheckIcon,
  ClipboardTextIcon,
  PencilSimpleIcon,
  ShieldWarningIcon,
  SpinnerIcon,
  WarningIcon,
  XIcon,
} from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { cn } from "../lib/cn";

export interface GitActionApprovalInfo {
  action: string;
  issueId?: string;
  issueKey?: string;
  projectId?: string;
  workspaceId?: string;
  branch?: string;
  destination: string;
  headSha?: string | null;
  pushAfter?: boolean;
  repoName?: string;
  tagName?: string;
  latestTag?: string | null;
  commitsAhead?: number;
  warning?: string | null;
}

export interface PendingApprovalTrayProps {
  approvalId: string;
  kind: "tool" | "plan" | "git";
  toolTitle: string;
  toolSubject?: string;
  queueBadge?: string;
  gitAction?: GitActionApprovalInfo;
  isSubmitting: boolean;
  isTimedOut: boolean;
  error?: string | null;
  externalFeedbackDraft?: { nonce: number; text: string } | null;
  onApprove: () => void;
  onApproveSession?: () => void;
  onDeny: (reason?: string) => void;
  onJumpToTimeline?: () => void;
  onOpenWorkbench?: () => void;
  onViewGitDiff?: () => void;
}

export function PendingApprovalTray({
  approvalId,
  kind,
  toolTitle,
  toolSubject,
  queueBadge,
  gitAction,
  isSubmitting,
  isTimedOut,
  error,
  externalFeedbackDraft,
  onApprove,
  onApproveSession,
  onDeny,
  onJumpToTimeline,
  onOpenWorkbench,
  onViewGitDiff,
}: PendingApprovalTrayProps) {
  const { t, i18n } = useTranslation("tasks");
  const isVietnamese = (
    i18n.resolvedLanguage ??
    i18n.language ??
    ""
  ).startsWith("vi");
  const [isDenyOpen, setIsDenyOpen] = useState(false);
  const [denyReason, setDenyReason] = useState("");
  const lastHandledNonceRef = useRef<number | null>(null);

  useEffect(() => {
    setIsDenyOpen(false);
    setDenyReason("");
  }, [approvalId]);

  useEffect(() => {
    if (!externalFeedbackDraft) return;
    if (lastHandledNonceRef.current === externalFeedbackDraft.nonce) return;
    lastHandledNonceRef.current = externalFeedbackDraft.nonce;
    setIsDenyOpen(true);
    const snippet = externalFeedbackDraft.text.trim();
    if (!snippet) return;
    setDenyReason((prev) =>
      prev.trim() ? `${prev.trimEnd()}\n${snippet}` : snippet,
    );
  }, [externalFeedbackDraft]);

  const handleConfirmDeny = () => {
    if (isSubmitting || isTimedOut) return;
    const trimmed = denyReason.trim();
    if (kind === "plan") {
      onDeny(trimmed || "Please revise the plan and re-present.");
    } else if (kind === "git") {
      onDeny(trimmed || "Từ chối xác nhận trong chat");
    } else {
      onDeny(trimmed || undefined);
    }
  };

  const renderInlineFeedbackForm = () => {
    if (!isDenyOpen || isTimedOut) return null;
    const hasReason = denyReason.trim().length > 0;
    const placeholder =
      kind === "plan"
        ? t("conversation.approvalTray.planFeedbackPlaceholder", {
            defaultValue: isVietnamese
              ? "Nhập điểm cần chỉnh sửa trong kế hoạch (Enter để gửi)…"
              : "Describe what to revise in the plan (Enter to send)…",
          })
        : t("conversation.approvalTray.denyReasonPlaceholder", {
            defaultValue: isVietnamese
              ? "Lý do từ chối hoặc chỉ dẫn hướng khác cho agent (Enter để gửi)…"
              : "Optional reason or new direction for the agent (Enter to send)…",
          });
    const submitLabel =
      kind === "plan"
        ? t("conversation.actions.submitFeedback")
        : hasReason
          ? t("conversation.approvalTray.denyAndSteerSubmit", {
              defaultValue: isVietnamese ? "Từ chối & Lái" : "Deny & Steer",
            })
          : t("conversation.approvalTray.denyNow", {
              defaultValue: isVietnamese ? "Từ chối ngay" : "Deny now",
            });

    return (
      <div className="mt-2 flex items-start gap-1.5">
        <textarea
          autoFocus
          rows={denyReason.includes("\n") ? 2 : 1}
          disabled={isSubmitting}
          value={denyReason}
          onChange={(e) => setDenyReason(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              e.stopPropagation();
              handleConfirmDeny();
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setIsDenyOpen(false);
            }
          }}
          placeholder={placeholder}
          className="flex-1 min-w-0 resize-none rounded border border-border bg-primary px-2.5 py-1 text-xs text-high placeholder:text-low focus:border-brand focus:outline-none disabled:opacity-50"
        />
        <button
          type="button"
          disabled={isSubmitting}
          onClick={() => setIsDenyOpen(false)}
          className="shrink-0 rounded border border-border bg-secondary px-2 py-1 text-xs text-low hover:text-high disabled:opacity-50"
        >
          {t("conversation.actions.cancel")}
        </button>
        <button
          type="button"
          disabled={isSubmitting}
          onClick={handleConfirmDeny}
          className="inline-flex shrink-0 items-center gap-1 rounded border border-error/40 bg-error/15 px-2.5 py-1 text-xs font-medium text-error hover:bg-error/25 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSubmitting && <SpinnerIcon className="size-3 animate-spin" />}
          <span>{submitLabel}</span>
        </button>
      </div>
    );
  };

  if (kind === "git" && gitAction) {
    const ga = gitAction;
    const isReleaseTag = ga.action === "release_tag";
    const isMerge = ga.action === "merge";
    const isTargetBranchPush =
      !isMerge &&
      !isReleaseTag &&
      Boolean(ga.destination) &&
      ga.destination !== ga.branch;
    const isChainMerge = isMerge && Boolean(ga.branch?.includes("→"));
    const isMultiMerge = isMerge && Boolean(ga.branch?.includes("nhánh"));
    const isChainOrMultiMerge = isChainMerge || isMultiMerge;
    const shortSha = ga.headSha ? ga.headSha.slice(0, 8) : null;
    const pushMainCount = ga.commitsAhead ?? 0;

    return (
      <div
        key="git-action-approval"
        data-testid="pending-approval-tray"
        className="bg-brand/10 border-b border-brand/30 px-double py-2.5 flex flex-col gap-2"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <WarningIcon
              className="size-icon-sm text-brand shrink-0"
              weight="bold"
            />
            <span className="text-xs font-semibold text-high truncate">
              {isReleaseTag
                ? `Xác nhận đóng & push release tag ${ga.tagName ?? ""}?`
                : isChainMerge
                  ? `Xác nhận merge chuỗi vào ${ga.destination}?`
                  : isMultiMerge
                    ? `Xác nhận merge ${ga.branch ?? ""} vào ${ga.destination}?`
                    : isMerge
                      ? "Xác nhận merge code vào base branch?"
                      : isTargetBranchPush
                        ? `Xác nhận push ${ga.destination} lên remote?`
                        : "Xác nhận push nhánh lên remote?"}
            </span>
            <span className="rounded border border-brand/35 bg-brand/15 px-1.5 py-0.5 font-mono text-[10px] text-brand shrink-0">
              {isReleaseTag
                ? "create_release_tag"
                : isMerge
                  ? "merge_issue"
                  : "push_issue"}
            </span>
            {queueBadge && (
              <span
                data-testid="pending-git-queue-badge"
                className="rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-[10px] text-normal shrink-0"
              >
                {queueBadge}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onViewGitDiff && !isReleaseTag && (
              <button
                type="button"
                onClick={onViewGitDiff}
                className="rounded border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-normal hover:bg-panel hover:text-high shrink-0 transition-colors"
              >
                Xem diff
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pl-6 text-[11px]">
          <span className="rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-high">
            {isReleaseTag
              ? (ga.repoName ?? "repository")
              : (ga.issueKey ?? "ISSUE")}
          </span>
          <span
            className={cn(
              "rounded border px-1.5 py-0.5 font-mono",
              isChainOrMultiMerge
                ? "border-sky-500/35 bg-sky-500/10 text-sky-300"
                : isTargetBranchPush || isReleaseTag
                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                  : "border-border bg-secondary text-normal",
            )}
          >
            {isReleaseTag
              ? `${ga.destination} → origin (${ga.latestTag ? `${ga.latestTag} → ${ga.tagName ?? ""}` : (ga.tagName ?? "")})`
              : isMerge
                ? `${ga.branch ?? ""} → ${ga.destination}`
                : isTargetBranchPush
                  ? `target: ${ga.destination} → origin/${ga.destination}`
                  : (ga.branch ?? "")}
          </span>
          {shortSha && (
            <span className="rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-high">
              SHA {shortSha}
            </span>
          )}
          {isMerge && ga.pushAfter && (
            <span className="rounded border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-emerald-300">
              + Push {ga.destination}
            </span>
          )}
          {isReleaseTag && ga.pushAfter && pushMainCount > 0 && (
            <span className="rounded border border-sky-500/35 bg-sky-500/10 px-1.5 py-0.5 font-mono text-sky-300">
              + Push {ga.destination} ({pushMainCount} commit)
            </span>
          )}
        </div>

        {isReleaseTag && ga.warning && (
          <div className="ml-6 rounded border border-warning/40 bg-warning/10 px-2.5 py-1.5 text-[11px] text-warning">
            {ga.warning}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pl-6">
          <span className="text-[11px] text-low">
            {isReleaseTag
              ? `Bấm xác nhận sẽ ${ga.pushAfter && pushMainCount > 0 ? `đẩy ${ga.destination} và ` : ""}push tag ${ga.tagName ?? ""} lên remote.`
              : shortSha
                ? `Bấm xác nhận sẽ duyệt revision ${shortSha} và ${isMerge ? "merge" : "push"} ngay.`
                : `Bấm xác nhận sẽ duyệt và ${isMerge ? "merge" : "push"} ngay.`}
          </span>
          {isTimedOut ? (
            <span className="text-[11px] text-error">
              {t("conversation.approvalTray.timedOut", {
                defaultValue: isVietnamese
                  ? "Đã hết thời gian chờ duyệt"
                  : "Approval timed out",
              })}
            </span>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setIsDenyOpen((prev) => !prev)}
                className="rounded-md border border-error/35 bg-error/10 px-2.5 py-1 text-xs font-medium text-error hover:bg-error/20 disabled:opacity-50 transition-colors"
              >
                {t("conversation.approvalTray.denyToggle", {
                  defaultValue: isVietnamese ? "Từ chối…" : "Deny…",
                })}
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={onApprove}
                className="inline-flex items-center gap-1 rounded-md bg-success px-3 py-1 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50 transition-opacity"
              >
                {isSubmitting ? (
                  <SpinnerIcon className="size-3.5 animate-spin" />
                ) : (
                  <CheckIcon className="size-3.5" weight="bold" />
                )}
                {isReleaseTag
                  ? "Xác nhận & Push Tag"
                  : isMerge
                    ? "Xác nhận & Merge"
                    : "Xác nhận & Push"}
              </button>
            </div>
          )}
        </div>
        <div className="pl-6">{renderInlineFeedbackForm()}</div>
        {error && <div className="pl-6 text-xs text-error">{error}</div>}
      </div>
    );
  }

  if (kind === "plan") {
    return (
      <div
        data-testid="pending-approval-tray"
        className="border-b border-amber-500/35 bg-amber-500/10 px-double py-2 text-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
            <ClipboardTextIcon
              className="size-4 shrink-0 text-amber-400"
              weight="fill"
            />
            <span className="min-w-0 truncate font-semibold text-high">
              {toolTitle}
            </span>
            {toolSubject && (
              <span className="shrink-0 rounded border border-amber-500/30 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[11px] text-amber-200">
                {toolSubject}
              </span>
            )}
          </div>
          {(onJumpToTimeline || onOpenWorkbench) && (
            <div className="flex shrink-0 items-center gap-1.5">
              {onJumpToTimeline && (
                <button
                  type="button"
                  onClick={onJumpToTimeline}
                  className="inline-flex shrink-0 items-center gap-0.5 rounded border border-border bg-primary px-1.5 py-0.5 text-[11px] text-low transition-colors hover:text-high"
                >
                  <ArrowUpRightIcon className="size-3" />
                  <span>
                    {t("conversation.approvalTray.jumpTimeline", {
                      defaultValue: "Timeline",
                    })}
                  </span>
                </button>
              )}
              {onOpenWorkbench && (
                <button
                  type="button"
                  onClick={onOpenWorkbench}
                  className="shrink-0 rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-200 transition-colors hover:bg-amber-500/25"
                >
                  {t("conversation.approvalTray.openWorkbench", {
                    defaultValue: "Workbench →",
                  })}
                </button>
              )}
            </div>
          )}
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5">
          {isTimedOut ? (
            <span className="text-[11px] text-error">
              {t("conversation.approvalTray.timedOut", {
                defaultValue: isVietnamese
                  ? "Đã hết thời gian chờ duyệt"
                  : "Approval timed out",
              })}
            </span>
          ) : (
            <>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setIsDenyOpen((prev) => !prev)}
                className="inline-flex items-center gap-1 rounded border border-error/35 bg-error/10 px-2.5 py-1 text-xs font-medium text-error transition-colors hover:bg-error/20 disabled:opacity-50"
              >
                <PencilSimpleIcon className="size-3" />
                <span>{t("conversation.actions.requestChanges")}</span>
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={onApprove}
                className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {isSubmitting ? (
                  <SpinnerIcon className="size-3.5 animate-spin" />
                ) : (
                  <CheckIcon className="size-3.5" weight="bold" />
                )}
                <span>
                  {t("conversation.approvalTray.approvePlan", {
                    defaultValue: isVietnamese
                      ? "Duyệt & Thực thi"
                      : "Approve & Execute",
                  })}
                </span>
              </button>
            </>
          )}
        </div>
        {renderInlineFeedbackForm()}
        {error && <div className="mt-1.5 text-xs text-error">{error}</div>}
      </div>
    );
  }

  return (
    <div
      data-testid="pending-approval-tray"
      className="border-b border-amber-500/35 bg-amber-500/10 px-double py-2 text-xs"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
          <ShieldWarningIcon
            className="size-4 shrink-0 text-warning"
            weight="fill"
          />
          <span className="shrink-0 font-medium text-normal">
            {t("conversation.approvalTray.toolPrompt", {
              defaultValue: isVietnamese ? "Cho phép chạy" : "Allow tool",
            })}
          </span>
          <code className="truncate rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-[11px] font-semibold text-high">
            {toolTitle}
          </code>
        </div>
        {onJumpToTimeline && (
          <button
            type="button"
            onClick={onJumpToTimeline}
            className="inline-flex shrink-0 items-center gap-0.5 rounded border border-border bg-primary px-1.5 py-0.5 text-[11px] text-low transition-colors hover:text-high"
          >
            <ArrowUpRightIcon className="size-3" />
            <span>
              {t("conversation.approvalTray.jumpTimeline", {
                defaultValue: "Timeline",
              })}
            </span>
          </button>
        )}
      </div>
      {toolSubject && (
        <code
          title={toolSubject}
          data-testid="pending-approval-subject"
          className="mt-1.5 block w-full truncate rounded border border-border/70 bg-primary/80 px-2 py-1 font-mono text-[11px] text-normal"
        >
          {toolSubject}
        </code>
      )}
      <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5">
        {isTimedOut ? (
          <span className="text-[11px] text-error">
            {t("conversation.approvalTray.timedOut", {
              defaultValue: isVietnamese
                ? "Đã hết thời gian chờ duyệt"
                : "Approval timed out",
            })}
          </span>
        ) : (
          <>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setIsDenyOpen((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded border border-error/35 bg-error/10 px-2 py-1 text-xs font-medium text-error transition-colors hover:bg-error/20 disabled:opacity-50"
            >
              <XIcon className="size-3" weight="bold" />
              <span>
                {t("conversation.approvalTray.denyAndSteerToggle", {
                  defaultValue: isVietnamese
                    ? "Từ chối / Lái lại…"
                    : "Deny / Steer…",
                })}
              </span>
            </button>
            {onApproveSession && (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={onApproveSession}
                title={t("conversation.actions.approveSession")}
                className="rounded border border-border bg-primary px-2 py-1 text-xs font-medium text-normal transition-colors hover:text-high disabled:cursor-not-allowed disabled:opacity-50"
              >
                {t("conversation.actions.approveSession")}
              </button>
            )}
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onApprove}
              className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSubmitting ? (
                <SpinnerIcon className="size-3.5 animate-spin" />
              ) : (
                <CheckIcon className="size-3.5" weight="bold" />
              )}
              <span>{t("conversation.actions.approve")}</span>
            </button>
          </>
        )}
      </div>
      {renderInlineFeedbackForm()}
      {error && <div className="mt-1.5 text-xs text-error">{error}</div>}
    </div>
  );
}
