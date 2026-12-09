import {
  type ChangeEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  type Icon,
  PaperclipIcon,
  CheckIcon,
  ClockIcon,
  XIcon,
  PlusIcon,
  SpinnerIcon,
  ChatCircleIcon,
  TrashIcon,
  WarningIcon,
  ArrowUpIcon,
  ArrowsOutIcon,
  GithubLogoIcon,
  PencilSimpleIcon,
  SquareIcon,
  DotsThreeIcon,
  LightningIcon,
  PlayIcon,
} from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import type { SendMessageShortcut } from 'shared/types';
import { getModifierKey } from '../lib/platform';
import { cn } from '../lib/cn';
import { ChatBoxBase, VisualVariant, type DropzoneProps } from './ChatBoxBase';
import { PulsingDot } from './PulsingDot';
import { type EditorProps, type ExecutorProps } from './CreateChatBox';
import type { AskUserQuestionItem, QuestionAnswer } from 'shared/types';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTriggerButton,
} from './Dropdown';
import { PrimaryButton } from './PrimaryButton';
import type { LocalAttachmentMetadata } from './WorkspaceContext';
import { ToolbarDropdown, ToolbarIconButton } from './Toolbar';
import { ContextUsageGauge, type ContextUsageInfo } from './ContextUsageGauge';
import { MiniHexBeacon } from './ChatTodoList';
import { TodoProgressPopup, type TodoProgressItem } from './TodoProgressPopup';
import {
  AskUserQuestionBanner,
  type AskUserQuestionBannerHandle,
} from './AskUserQuestionBanner';
import {
  TurnNavigationPopup,
  type TurnNavigationItem,
} from './TurnNavigationPopup';
import { ChatSettingsPopover } from './ChatSettingsPopover';
import { type AgentActivity } from './AgentActivityIndicator';

// Status enum - single source of truth for execution state
export type ExecutionStatus =
  | 'idle'
  | 'sending'
  | 'running'
  | 'queued'
  | 'stopping'
  | 'queue-loading'
  | 'feedback'
  | 'edit'
  // Headed mid-turn: compose is disabled; Stop uses the existing execution stop.
  // Headed-idle reuses 'idle' with onSend routed to live send-input.
  | 'headed-busy';

interface QueueTrayItem {
  id: string;
  message: string;
}

export interface QueueTrayProps {
  items: QueueTrayItem[];
  steerMode?: 'native_mid_turn' | 'soft_interrupt_resume';
  steeringItemId?: string | null;
  onSteerItem: (itemId: string) => void;
  onEditItem: (itemId: string) => void;
  onRemoveItem: (itemId: string) => void;
  onClearAll: () => void;
}
interface ActionsProps {
  onSend: () => void;
  onQueue: () => void;
  onCancelQueue: () => void;
  onStop: () => void;
  onPasteFiles: (files: File[]) => void;
}

export interface SessionOption<TExecutor extends string = string> {
  id: string;
  name?: string | null;
  created_at: string | Date;
  executor?: TExecutor | string | null;
}

interface SessionProps<TExecutor extends string = string> {
  sessions: SessionOption<TExecutor>[];
  selectedSessionId?: string;
  onSelectSession: (sessionId: string) => void;
  isNewSessionMode?: boolean;
  onNewSession?: () => void;
  onRenameSession?: (sessionId: string, currentName: string) => void;
}

export interface SessionToolbarActionItem {
  id: string;
  icon: Icon;
  label: string;
  tooltip?: string;
  onClick: () => void;
  disabled?: boolean;
}

interface ToolbarActionsProps {
  items: SessionToolbarActionItem[];
}

interface StatsProps {
  filesChanged?: number;
  linesAdded?: number;
  linesRemoved?: number;
  hasConflicts?: boolean;
  conflictedFilesCount?: number;
  onResolveConflicts?: () => void;
}

interface FeedbackModeProps {
  isActive: boolean;
  onSubmitFeedback: () => void;
  onCancel: () => void;
  isSubmitting: boolean;
  error?: string | null;
  isTimedOut: boolean;
}

interface EditModeProps {
  isActive: boolean;
  onSubmitEdit: () => void;
  onCancel: () => void;
  isSubmitting: boolean;
}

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

interface ApprovalModeProps {
  isActive: boolean;
  onApprove: () => void;
  onApproveSession?: () => void;
  onRequestChanges: () => void;
  onDenyGitAction?: () => void;
  onViewGitDiff?: () => void;
  gitAction?: GitActionApprovalInfo;
  isSubmitting: boolean;
  isTimedOut: boolean;
  error?: string | null;
}

interface AskQuestionModeProps {
  isActive: boolean;
  questions: AskUserQuestionItem[];
  onSubmitAnswers: (answers: QuestionAnswer[]) => void;
  isSubmitting: boolean;
  isTimedOut: boolean;
  error?: string | null;
}

interface ReviewCommentsProps {
  /** Number of review comments */
  count: number;
  /** Preview markdown of the comments */
  previewMarkdown: string;
  /** Clear all comments */
  onClear: () => void;
}

export interface SessionChatBoxEditorRenderProps<
  TExecutor extends string = string,
> {
  focusKey: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onCmdEnter: () => void;
  disabled: boolean;
  repoIds?: string[];
  executor: TExecutor | null;
  onPasteFiles: (files: File[]) => void;
  localAttachments?: LocalAttachmentMetadata[];
}

interface SessionChatBoxProps<TExecutor extends string = string> {
  status: ExecutionStatus;
  editor: EditorProps;
  renderEditor: (
    props: SessionChatBoxEditorRenderProps<TExecutor>
  ) => ReactNode;
  actions: ActionsProps;
  session: SessionProps<TExecutor>;
  stats?: StatsProps;
  feedbackMode?: FeedbackModeProps;
  editMode?: EditModeProps;
  approvalMode?: ApprovalModeProps;
  askQuestionMode?: AskQuestionModeProps;
  reviewComments?: ReviewCommentsProps;
  toolbarActions?: ToolbarActionsProps;
  modelSelector?: ReactNode;
  error?: string | null;
  /** The chat is with a project's captain (not a coding agent). */
  isCaptain?: boolean;
  repoIds?: string[];
  agent?: TExecutor | null;
  executor?: ExecutorProps<TExecutor>;
  formatExecutorLabel?: (executor: TExecutor) => string;
  emptyExecutorLabel?: string;
  renderAgentIcon?: (
    executor: TExecutor | string | null | undefined,
    className?: string
  ) => ReactNode;
  formatSessionDate?: (createdAt: string | Date) => string;
  /** Run timing of the active agent process; drives elapsed/stale display. */
  activity?: AgentActivity | null;
  todos?: TodoProgressItem[];
  inProgressTodo?: TodoProgressItem | null;
  onOpenTodosWorkbench?: () => void;
  localAttachments?: LocalAttachmentMetadata[];
  onPrCommentClick?: () => void;
  onViewCode?: () => void;
  viewFilesLabel?: string;
  onOpenWorkspace?: () => void;
  onScrollToPreviousMessage?: () => void;
  userMessageTurns?: TurnNavigationItem[];
  onScrollToUserMessage?: (patchKey: string) => void;
  getActiveTurnPatchKey?: () => string | null;
  tokenUsageInfo?: ContextUsageInfo | null;
  supportsContextUsage?: boolean;
  fallbackModel?: string | null;
  workspaceMcpControl?: ReactNode;
  isCompacting?: boolean;
  contextPercent?: number;
  sendShortcut?: SendMessageShortcut;
  dropzone?: DropzoneProps;
  /**
   * Disable all content-insertion affordances (attachment paperclip + dropzone).
   * Used by headed-live (interactive) sessions where input is plain tmux typing
   * and files cannot be uploaded. Default false.
   */
  disableContentInsert?: boolean;
  /**
   * Whether to show the animated (shimmering) border around the message box
   * while working. Default true. A subtle pulsating dot is always shown while
   * working regardless of this flag.
   */
  animateRunningOutline?: boolean;
  /** Soft-lock composer when this workspace is a base for active child workspaces. */
  composerLocked?: boolean;
  composerLockBanner?: ReactNode;
  /** Optional contextual tray rendered flush inside the top of the composer card. */
  topBanner?: ReactNode;
  /** Multi-message FIFO queue tray with per-item live steering controls. */
  queueTray?: QueueTrayProps;
  chatSettingsSummary?: {
    label?: string;
    leadingIcon?: ReactNode;
    modeBadge?: ReactNode;
  };
}

function defaultExecutorLabel(executor: string) {
  return executor
    .replace(/[_-]+/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function defaultFormatSessionDate(createdAt: string | Date) {
  const date = createdAt instanceof Date ? createdAt : new Date(createdAt);
  if (Number.isNaN(date.getTime())) {
    return String(createdAt);
  }

  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/**
 * Full-featured chat box for session mode.
 * Supports queue, stop, attach, feedback mode, stats, and session switching.
 */
export function SessionChatBox<TExecutor extends string = string>({
  status,
  editor,
  renderEditor,
  actions,
  session,
  stats,
  feedbackMode,
  editMode,
  approvalMode,
  askQuestionMode,
  reviewComments,
  toolbarActions,
  modelSelector,
  error,
  repoIds,
  agent,
  executor,
  formatExecutorLabel = defaultExecutorLabel,
  emptyExecutorLabel = 'Select Executor',
  renderAgentIcon,
  formatSessionDate = defaultFormatSessionDate,
  activity: _activity,
  todos,
  inProgressTodo,
  onOpenTodosWorkbench,
  localAttachments,
  onPrCommentClick,
  onViewCode,
  viewFilesLabel,
  onOpenWorkspace,
  onScrollToPreviousMessage,
  userMessageTurns,
  onScrollToUserMessage,
  getActiveTurnPatchKey,
  tokenUsageInfo,
  supportsContextUsage,
  fallbackModel,
  workspaceMcpControl,
  isCompacting = false,
  contextPercent,
  sendShortcut = 'ModifierEnter',
  dropzone,
  composerLocked = false,
  composerLockBanner,
  topBanner,
  queueTray,
  disableContentInsert = false,
  animateRunningOutline = true,
  isCaptain = false,
  chatSettingsSummary,
}: SessionChatBoxProps<TExecutor>) {
  const { t, i18n } = useTranslation('tasks');
  const isVietnamese = (i18n.resolvedLanguage ?? i18n.language).startsWith(
    'vi'
  );
  const sendIconLabel = t('conversation.actions.send');
  const sendKeys =
    sendShortcut === 'Enter' ? 'Enter' : `${getModifierKey()}+Enter`;
  const sendTitle = `${sendIconLabel} · ${t('conversation.composer.sendHint', {
    shortcut: sendKeys,
    defaultValue: isVietnamese
      ? '{{shortcut}} để gửi · Shift+Enter xuống dòng'
      : '{{shortcut}} to send · Shift+Enter for a new line',
  })}`;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const askQuestionBannerRef = useRef<AskUserQuestionBannerHandle>(null);
  const [todoPopupOpen, setTodoPopupOpen] = useState(false);

  const wasCompactingRef = useRef(false);
  const preCompactPercentRef = useRef<number | undefined>(undefined);
  const latestContextPercentRef = useRef<number | undefined>(contextPercent);
  latestContextPercentRef.current = contextPercent;
  const [compactElapsedSec, setCompactElapsedSec] = useState(0);
  const [compactDoneFrom, setCompactDoneFrom] = useState<number | null>(null);

  useEffect(() => {
    if (isCompacting) {
      if (!wasCompactingRef.current) {
        preCompactPercentRef.current = latestContextPercentRef.current;
        setCompactElapsedSec(0);
        setCompactDoneFrom(null);
      }
      wasCompactingRef.current = true;
      const startedAt = Date.now();
      const timer = window.setInterval(() => {
        setCompactElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
      }, 1000);
      return () => window.clearInterval(timer);
    }

    if (wasCompactingRef.current) {
      wasCompactingRef.current = false;
      setCompactDoneFrom(preCompactPercentRef.current ?? -1);
      const hideTimer = window.setTimeout(() => {
        setCompactDoneFrom(null);
      }, 5000);
      return () => window.clearTimeout(hideTimer);
    }
  }, [isCompacting]);

  const formatCompactElapsed = (totalSec: number) => {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  // Determine if in feedback mode, edit mode, or approval mode
  const isInFeedbackMode = feedbackMode?.isActive ?? false;
  const isInEditMode = editMode?.isActive ?? false;
  const isInApprovalMode = approvalMode?.isActive ?? false;
  const isInAskQuestionMode = askQuestionMode?.isActive ?? false;

  // Key to force editor remount when entering feedback/edit/approval/question mode (triggers auto-focus)
  const focusKey = isInFeedbackMode
    ? 'feedback'
    : isInEditMode
      ? 'edit'
      : isInApprovalMode
        ? 'approval'
        : isInAskQuestionMode
          ? 'question'
          : 'normal';

  const isDisabled = Boolean(
    composerLocked ||
      status === 'sending' ||
      status === 'stopping' ||
      feedbackMode?.isSubmitting ||
      editMode?.isSubmitting ||
      approvalMode?.isSubmitting ||
      askQuestionMode?.isSubmitting
  );
  const isQueued = status === 'queued';
  const isRunning =
    status === 'running' ||
    isQueued ||
    status === 'queue-loading' ||
    status === 'headed-busy';
  // Keep the composer unlocked while Captain or Crew is running so the owner
  // can draft & enqueue follow-up messages at any time without interruption.
  const isComposerDisabled = isDisabled;
  const hasContent =
    editor.value.trim().length > 0 || (reviewComments?.count ?? 0) > 0;
  const canSend = hasContent && !isDisabled && status !== 'queue-loading';
  const areContentInsertActionsDisabled = isDisabled || disableContentInsert;
  // The pulsating dot (subtle, always on) shows for every actively-working
  // state including headed-live mid-turn turns. The animated border is the
  // eye-catching variant, gated behind the settings toggle, and only for the
  // classic headless statuses (not headed-live, where the tmux timeline
  // already signals activity).
  const isActivelyWorking =
    status === 'running' ||
    status === 'queued' ||
    status === 'queue-loading' ||
    status === 'sending';
  const showRunningAnimation =
    (isActivelyWorking || status === 'headed-busy') &&
    !isInApprovalMode &&
    !isInAskQuestionMode &&
    editor.value.trim().length === 0;
  const showRunningOutline =
    isActivelyWorking &&
    !isInApprovalMode &&
    !isInAskQuestionMode &&
    editor.value.trim().length === 0 &&
    animateRunningOutline;

  const placeholder = isInFeedbackMode
    ? 'Provide feedback for the plan...'
    : isInEditMode
      ? 'Edit your message...'
      : isInApprovalMode
        ? 'Provide feedback to request changes...'
        : isInAskQuestionMode
          ? 'Type a different answer...'
          : isRunning
            ? isCaptain
              ? t('conversation.composer.runningCaptainPlaceholder', {
                  defaultValue: isVietnamese
                    ? 'Nhắn để xếp hàng cho thuyền trưởng… (bấm ⚡ ở hàng đợi để lái ngay)'
                    : 'Message to queue for the captain… (click ⚡ in queue to steer now)',
                })
              : t('conversation.composer.runningAgentPlaceholder', {
                  defaultValue: isVietnamese
                    ? 'Nhắn để xếp hàng… (bấm ⚡ ở hàng đợi để lái ngay)'
                    : 'Message to queue… (click ⚡ in queue to steer now)',
                })
            : isCaptain
              ? t('conversation.composer.placeholder', {
                  defaultValue: isVietnamese
                    ? 'Nhắn thuyền trưởng…'
                    : 'Message the captain…',
                })
              : t('conversation.composer.agentPlaceholder', {
                  defaultValue: isVietnamese
                    ? 'Nhắn agent…'
                    : 'Message the agent…',
                });

  // Cmd+Enter / Enter handler
  const handleCmdEnter = () => {
    if (isComposerDisabled) return;
    // AskUserQuestion mode: Enter submits custom text as answer
    if (isInAskQuestionMode && hasContent && !askQuestionMode?.isTimedOut) {
      askQuestionBannerRef.current?.submitCustomAnswer(editor.value);
      editor.onChange('');
      return;
    }
    // Approval mode: Cmd+Enter triggers approve or request changes based on input
    if (isInApprovalMode && !approvalMode?.isTimedOut) {
      if (canSend) {
        approvalMode?.onRequestChanges();
      } else {
        approvalMode?.onApprove();
      }
      return;
    }
    if (isInFeedbackMode && canSend && !feedbackMode?.isTimedOut) {
      feedbackMode?.onSubmitFeedback();
    } else if (isInEditMode && canSend) {
      editMode?.onSubmitEdit();
    } else if (isRunning && canSend) {
      actions.onQueue();
    } else if (status === 'idle' && canSend) {
      actions.onSend();
    }
  };

  // File input handlers
  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) {
      actions.onPasteFiles(files);
    }
    e.target.value = '';
  };

  const handleAttachClick = () => {
    fileInputRef.current?.click();
  };

  const {
    sessions,
    selectedSessionId,
    onSelectSession,
    isNewSessionMode,
    onNewSession,
    onRenameSession,
  } = session;
  const isLatestSelected =
    sessions.length > 0 && selectedSessionId === sessions[0].id;
  const selectedSessionObj = sessions.find((s) => s.id === selectedSessionId);
  const sessionLabel = isNewSessionMode
    ? t('conversation.sessions.newSession')
    : selectedSessionObj?.name
      ? selectedSessionObj.name
      : isLatestSelected
        ? t('conversation.sessions.latest')
        : t('conversation.sessions.previous');

  // Stats
  const filesChanged = stats?.filesChanged ?? 0;
  const linesAdded = stats?.linesAdded;
  const linesRemoved = stats?.linesRemoved;

  // Render action buttons based on status
  const stopButton = (
    <button
      type="button"
      onClick={actions.onStop}
      disabled={status === 'stopping'}
      aria-label={t('conversation.actions.stop')}
      title={t('conversation.actions.stop')}
      className="ship-stop flex size-8 items-center justify-center rounded-full border border-border bg-primary text-high hover:border-error hover:text-error focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50 disabled:cursor-not-allowed"
    >
      <SquareIcon aria-hidden="true" className="size-3" weight="fill" />
    </button>
  );
  const sendButton = (disabled: boolean) => (
    <button
      type="button"
      onClick={actions.onSend}
      disabled={disabled}
      aria-label={sendIconLabel}
      title={sendTitle}
      className="ship-send flex size-8 items-center justify-center rounded-full bg-brand text-on-brand hover:bg-brand-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-40"
    >
      <ArrowUpIcon aria-hidden="true" className="size-4" weight="bold" />
    </button>
  );

  const renderActionButtons = () => {
    // Feedback mode takes precedence.
    if (isInFeedbackMode) {
      if (feedbackMode?.isTimedOut) {
        return (
          <PrimaryButton
            variant="secondary"
            onClick={feedbackMode.onCancel}
            value={t('conversation.actions.cancel')}
          />
        );
      }
      return (
        <>
          <PrimaryButton
            variant="secondary"
            onClick={feedbackMode?.onCancel}
            value={t('conversation.actions.cancel')}
          />
          <PrimaryButton
            onClick={feedbackMode?.onSubmitFeedback}
            disabled={!canSend || feedbackMode?.isSubmitting}
            actionIcon={feedbackMode?.isSubmitting ? 'spinner' : undefined}
            value={t('conversation.actions.submitFeedback')}
          />
        </>
      );
    }

    // Edit mode
    if (isInEditMode) {
      return (
        <>
          <PrimaryButton
            variant="secondary"
            onClick={editMode?.onCancel}
            value={t('conversation.actions.cancel')}
          />
          <PrimaryButton
            onClick={editMode?.onSubmitEdit}
            disabled={!canSend || editMode?.isSubmitting}
            actionIcon={editMode?.isSubmitting ? 'spinner' : undefined}
            value={t('conversation.retry')}
          />
        </>
      );
    }

    // Approval mode
    if (isInApprovalMode) {
      if (approvalMode?.isTimedOut || approvalMode?.gitAction) {
        return stopButton;
      }

      const hasMessage = editor.value.trim().length > 0;

      return (
        <>
          {stopButton}
          {hasMessage ? (
            <PrimaryButton
              onClick={approvalMode?.onRequestChanges}
              disabled={approvalMode?.isSubmitting}
              actionIcon={approvalMode?.isSubmitting ? 'spinner' : undefined}
              value={t('conversation.actions.requestChanges')}
            />
          ) : (
            <div className="flex items-center gap-1.5">
              {approvalMode?.onApproveSession && (
                <button
                  type="button"
                  onClick={approvalMode.onApproveSession}
                  disabled={approvalMode?.isSubmitting}
                  title={t('conversation.actions.approveSession')}
                  className="h-cta rounded-sm border border-border bg-secondary px-2.5 text-xs font-medium text-normal hover:text-high disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
                >
                  {t('conversation.actions.approveSession')}
                </button>
              )}
              <PrimaryButton
                onClick={approvalMode?.onApprove}
                disabled={approvalMode?.isSubmitting}
                actionIcon={approvalMode?.isSubmitting ? 'spinner' : undefined}
                value={t('conversation.actions.approve')}
              />
            </div>
          )}
        </>
      );
    }

    // AskUserQuestion mode
    if (isInAskQuestionMode) {
      if (askQuestionMode?.isTimedOut) {
        return stopButton;
      }

      const hasMessage = editor.value.trim().length > 0;

      return (
        <>
          {stopButton}
          {hasMessage && (
            <PrimaryButton
              onClick={() => {
                askQuestionBannerRef.current?.submitCustomAnswer(editor.value);
                editor.onChange('');
              }}
              disabled={askQuestionMode?.isSubmitting}
              actionIcon={askQuestionMode?.isSubmitting ? 'spinner' : undefined}
              value={t('conversation.actions.send')}
            />
          )}
        </>
      );
    }

    switch (status) {
      case 'idle':
        return sendButton(!canSend);

      case 'sending':
        return (
          <>
            {stopButton}
            {sendButton(true)}
          </>
        );

      case 'running':
      case 'queued':
      case 'queue-loading':
      case 'headed-busy':
        // Queue-first while running: Enter/click enqueues FIFO; users click ⚡
        // inside the Queue Tray to steer mid-turn.
        return (
          <>
            {hasContent && (
              <button
                type="button"
                onClick={actions.onQueue}
                disabled={!canSend}
                aria-label={t('conversation.actions.queue')}
                title={t('conversation.actions.queue')}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-brand px-3 text-xs font-medium text-on-brand hover:bg-brand-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50"
              >
                {status === 'queue-loading' ? (
                  <SpinnerIcon
                    aria-hidden="true"
                    className="size-3.5 animate-spin"
                  />
                ) : (
                  <ClockIcon
                    aria-hidden="true"
                    className="size-3.5"
                    weight="bold"
                  />
                )}
                <span>{t('conversation.actions.queue')}</span>
              </button>
            )}
            {stopButton}
          </>
        );

      case 'stopping':
        return stopButton;
      case 'feedback':
      case 'edit':
        return null;
    }
  };

  // Banner content
  const renderBanner = () => {
    const banners: ReactNode[] = [];

    // Base workspace soft-lock banner
    if (composerLockBanner) {
      banners.push(<div key="base-workspace-guard">{composerLockBanner}</div>);
    }

    // Contextual composer tray (e.g. /learn saved Project Memory confirmation)
    if (topBanner) {
      banners.push(<div key="top-banner">{topBanner}</div>);
    }

    // Review comments banner
    if (reviewComments && reviewComments.count > 0) {
      banners.push(
        <div
          key="review-comments"
          className="bg-accent/5 border-b px-double py-base flex items-center gap-base"
        >
          <ChatCircleIcon className="h-4 w-4 text-brand flex-shrink-0" />
          <span className="text-sm text-normal flex-1">
            {t('conversation.reviewComments.count', {
              count: reviewComments.count,
            })}
          </span>
          <button
            onClick={reviewComments.onClear}
            className="text-low hover:text-normal transition-colors p-1 -m-1"
            title={t('conversation.actions.clearReviewComments')}
          >
            <TrashIcon className="h-4 w-4" />
          </button>
        </div>
      );
    }

    // Git merge / push / release_tag inline confirmation banner
    if (isInApprovalMode && approvalMode?.gitAction) {
      const ga = approvalMode.gitAction;
      const isReleaseTag = ga.action === 'release_tag';
      const isMerge = ga.action === 'merge';
      const isTargetBranchPush =
        !isMerge &&
        !isReleaseTag &&
        Boolean(ga.destination) &&
        ga.destination !== ga.branch;
      const isChainMerge = isMerge && Boolean(ga.branch?.includes('→'));
      const isMultiMerge = isMerge && Boolean(ga.branch?.includes('nhánh'));
      const isChainOrMultiMerge = isChainMerge || isMultiMerge;
      const shortSha = ga.headSha ? ga.headSha.slice(0, 8) : null;
      const pushMainCount = ga.commitsAhead ?? 0;
      banners.push(
        <div
          key="git-action-approval"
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
                  ? `Xác nhận đóng & push release tag ${ga.tagName ?? ''}?`
                  : isChainMerge
                    ? `Xác nhận merge chuỗi vào ${ga.destination}?`
                    : isMultiMerge
                      ? `Xác nhận merge ${ga.branch ?? ''} vào ${ga.destination}?`
                      : isMerge
                        ? 'Xác nhận merge code vào base branch?'
                        : isTargetBranchPush
                          ? `Xác nhận push ${ga.destination} lên remote?`
                          : 'Xác nhận push nhánh lên remote?'}
              </span>
              <span className="rounded border border-brand/35 bg-brand/15 px-1.5 py-0.5 font-mono text-[10px] text-brand shrink-0">
                {isReleaseTag
                  ? 'create_release_tag'
                  : isMerge
                    ? 'merge_issue'
                    : 'push_issue'}
              </span>
            </div>
            {approvalMode.onViewGitDiff && !isReleaseTag && (
              <button
                type="button"
                onClick={approvalMode.onViewGitDiff}
                className="rounded border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-normal hover:bg-panel hover:text-high shrink-0 transition-colors"
              >
                Xem diff
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pl-6 text-[11px]">
            <span className="rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-high">
              {isReleaseTag
                ? (ga.repoName ?? 'repository')
                : (ga.issueKey ?? 'ISSUE')}
            </span>
            <span
              className={cn(
                'rounded border px-1.5 py-0.5 font-mono',
                isChainOrMultiMerge
                  ? 'border-sky-500/35 bg-sky-500/10 text-sky-300'
                  : isTargetBranchPush || isReleaseTag
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                    : 'border-border bg-secondary text-normal'
              )}
            >
              {isReleaseTag
                ? `${ga.destination} → origin (${ga.latestTag ? `${ga.latestTag} → ${ga.tagName ?? ''}` : (ga.tagName ?? '')})`
                : isMerge
                  ? `${ga.branch ?? ''} → ${ga.destination}`
                  : isTargetBranchPush
                    ? `target: ${ga.destination} → origin/${ga.destination}`
                    : (ga.branch ?? '')}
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
                ? `Bấm xác nhận sẽ ${ga.pushAfter && pushMainCount > 0 ? `đẩy ${ga.destination} và ` : ''}push tag ${ga.tagName ?? ''} lên remote.`
                : shortSha
                  ? `Bấm xác nhận sẽ duyệt revision ${shortSha} và ${isMerge ? 'merge' : 'push'} ngay.`
                  : `Bấm xác nhận sẽ duyệt và ${isMerge ? 'merge' : 'push'} ngay.`}
            </span>
            {!approvalMode.isTimedOut && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={approvalMode.isSubmitting}
                  onClick={
                    approvalMode.onDenyGitAction ??
                    approvalMode.onRequestChanges
                  }
                  className="rounded-md border border-error/35 bg-error/10 px-2.5 py-1 text-xs font-medium text-error hover:bg-error/20 disabled:opacity-50 transition-colors"
                >
                  Từ chối
                </button>
                <button
                  type="button"
                  disabled={approvalMode.isSubmitting}
                  onClick={approvalMode.onApprove}
                  className="inline-flex items-center gap-1 rounded-md bg-success px-3 py-1 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50 transition-opacity"
                >
                  {approvalMode.isSubmitting ? (
                    <SpinnerIcon className="size-3.5 animate-spin" />
                  ) : (
                    <CheckIcon className="size-3.5" weight="bold" />
                  )}
                  {isReleaseTag
                    ? 'Xác nhận & Push Tag'
                    : isMerge
                      ? 'Xác nhận & Merge'
                      : 'Xác nhận & Push'}
                </button>
              </div>
            )}
          </div>
        </div>
      );
    }

    // AskUserQuestion banner (renders above input)
    if (isInAskQuestionMode && askQuestionMode) {
      banners.push(
        <AskUserQuestionBanner
          key="ask-question"
          ref={askQuestionBannerRef}
          questions={askQuestionMode.questions}
          onSubmitAnswers={askQuestionMode.onSubmitAnswers}
          isSubmitting={askQuestionMode.isSubmitting}
          isTimedOut={askQuestionMode.isTimedOut}
          error={askQuestionMode.error ?? null}
        />
      );
    }

    // Compacting banner
    if (isCompacting) {
      const prePct = preCompactPercentRef.current ?? contextPercent;
      banners.push(
        <div
          key="compacting"
          className="bg-brand/10 border-b border-brand/25 px-double py-2 flex items-center gap-2.5"
        >
          <SpinnerIcon className="size-icon-sm text-brand animate-spin shrink-0" />
          <span className="text-xs font-medium text-brand whitespace-nowrap">
            Đang thu gọn context…
          </span>
          {typeof prePct === 'number' && (
            <span className="text-xs text-brand/75 whitespace-nowrap">
              ({prePct}% → đang tóm tắt)
            </span>
          )}
          <div className="relative flex-1 h-1.5 rounded-full bg-brand/20 overflow-hidden">
            <div className="h-full w-1/3 rounded-full bg-brand animate-compact-indeterminate" />
          </div>
          <span className="text-xs font-mono text-brand/90 tabular-nums shrink-0">
            {formatCompactElapsed(compactElapsedSec)}
          </span>
        </div>
      );
    } else if (compactDoneFrom !== null) {
      const hasDrop =
        compactDoneFrom >= 0 &&
        typeof contextPercent === 'number' &&
        contextPercent < compactDoneFrom;
      banners.push(
        <div
          key="compact-done"
          className="bg-success/10 border-b border-success/25 px-double py-2 flex items-center justify-between gap-2.5"
        >
          <span className="inline-flex items-center gap-2 text-xs font-medium text-success">
            <CheckIcon className="size-icon-sm shrink-0" weight="bold" />
            Đã thu gọn context
          </span>
          <span className="text-xs font-mono text-success/90 tabular-nums shrink-0">
            {hasDrop
              ? `${compactDoneFrom}% → ${contextPercent}% (−${compactDoneFrom - contextPercent!}%)`
              : 'Hoàn tất'}
          </span>
        </div>
      );
    }

    // Multi-message FIFO Queue Tray (also preserved on idle after Stop/Fail)
    if (queueTray && queueTray.items.length > 0) {
      const count = queueTray.items.length;
      const isSoftInterrupt = queueTray.steerMode === 'soft_interrupt_resume';
      banners.push(
        <div
          key="queued-tray"
          className="border-b border-border/70 bg-secondary/70 text-xs"
        >
          <div className="flex items-center justify-between gap-2 px-double py-1.5 text-low">
            <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
              <ClockIcon className="size-3.5 shrink-0" />
              <span className="truncate">
                {isRunning
                  ? t('conversation.queueTray.runningSummary', {
                      count,
                      defaultValue: isVietnamese
                        ? 'Hàng đợi ({{count}}) — tự chạy FIFO khi hết lượt, hoặc bấm ⚡ để lái ngay'
                        : 'Queue ({{count}}) — runs FIFO when turn finishes, or click ⚡ to steer now',
                    })
                  : t('conversation.queueTray.idleSummary', {
                      count,
                      defaultValue: isVietnamese
                        ? 'Hàng đợi được giữ lại ({{count}}) — bấm Chạy ngay để tiếp tục'
                        : 'Preserved queue ({{count}}) — click Run now to continue',
                    })}
              </span>
            </span>
            <button
              type="button"
              onClick={queueTray.onClearAll}
              className="shrink-0 text-[11px] text-low transition-colors hover:text-error"
            >
              {t('conversation.actions.cancelQueue')}
            </button>
          </div>
          <div className="max-h-36 divide-y divide-border/50 overflow-y-auto border-t border-border/50">
            {queueTray.items.map((item, idx) => {
              const isSteeringThis = queueTray.steeringItemId === item.id;
              const isAnySteering = Boolean(queueTray.steeringItemId);
              const preview =
                item.message
                  .replace(/<!--[\s\S]*?-->/g, '')
                  .replace(/!\[[^\]]*\]\([^)]*\)/g, '[ảnh]')
                  .trim() || item.message.trim();
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 px-double py-1.5"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <span className="shrink-0 font-mono text-[11px] text-low">
                      #{idx + 1}
                    </span>
                    <span className="truncate text-high" title={preview}>
                      {preview}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={isAnySteering}
                      onClick={() => queueTray.onSteerItem(item.id)}
                      title={
                        isRunning
                          ? isSoftInterrupt
                            ? t(
                                'conversation.queueTray.interruptAndSteerHint',
                                {
                                  defaultValue: isVietnamese
                                    ? 'Ngắt nhẹ bước hiện tại và chạy ngay chỉ dẫn này'
                                    : 'Soft-interrupt current step and resume immediately with this message',
                                }
                              )
                            : t('conversation.queueTray.steerNowHint', {
                                defaultValue: isVietnamese
                                  ? 'Bơm thẳng vào lượt đang chạy ngay lập tức'
                                  : 'Inject directly into the active turn now',
                              })
                          : t('conversation.queueTray.runNowHint', {
                              defaultValue: isVietnamese
                                ? 'Chạy ngay tin nhắn này'
                                : 'Run this queued message now',
                            })
                      }
                      className={cn(
                        'inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                        isRunning
                          ? 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                          : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                      )}
                    >
                      {isSteeringThis ? (
                        <SpinnerIcon className="size-3 animate-spin" />
                      ) : isRunning ? (
                        <LightningIcon className="size-3" weight="fill" />
                      ) : (
                        <PlayIcon className="size-3" weight="fill" />
                      )}
                      <span>
                        {isRunning
                          ? isSoftInterrupt
                            ? t('conversation.queueTray.interruptAndSteer', {
                                defaultValue: isVietnamese
                                  ? 'Ngắt & Lái'
                                  : 'Interrupt & Steer',
                              })
                            : t('conversation.queueTray.steerNow', {
                                defaultValue: isVietnamese
                                  ? 'Lái ngay'
                                  : 'Steer now',
                              })
                          : t('conversation.queueTray.runNow', {
                              defaultValue: isVietnamese
                                ? 'Chạy ngay'
                                : 'Run now',
                            })}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={isAnySteering}
                      onClick={() => queueTray.onEditItem(item.id)}
                      aria-label={t('conversation.actions.edit')}
                      title={t('conversation.actions.edit')}
                      className="inline-flex size-6 items-center justify-center rounded border border-border/70 bg-primary text-low transition-colors hover:text-high disabled:opacity-50"
                    >
                      <PencilSimpleIcon className="size-3" />
                    </button>
                    <button
                      type="button"
                      disabled={isAnySteering}
                      onClick={() => queueTray.onRemoveItem(item.id)}
                      aria-label={t('conversation.actions.cancel')}
                      title={t('conversation.actions.cancel')}
                      className="inline-flex size-6 items-center justify-center rounded border border-border/70 bg-primary text-low transition-colors hover:border-error/40 hover:text-error disabled:opacity-50"
                    >
                      <XIcon className="size-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    return banners.length > 0 ? <>{banners}</> : null;
  };

  // Combine errors
  const displayError =
    feedbackMode?.error ??
    approvalMode?.error ??
    askQuestionMode?.error ??
    error;

  // Determine visual variant
  const getVisualVariant = () => {
    if (isInFeedbackMode) return VisualVariant.FEEDBACK;
    if (isInEditMode) return VisualVariant.EDIT;
    if (isInApprovalMode || isInAskQuestionMode) return VisualVariant.PLAN;
    return VisualVariant.NORMAL;
  };

  return (
    <ChatBoxBase
      editor={renderEditor({
        focusKey,
        placeholder,
        value: editor.value,
        onChange: editor.onChange,
        onCmdEnter: handleCmdEnter,
        disabled: isComposerDisabled,
        repoIds,
        executor: agent || executor?.selected || null,
        onPasteFiles: actions.onPasteFiles,
        localAttachments,
      })}
      error={displayError}
      banner={renderBanner()}
      visualVariant={getVisualVariant()}
      isRunning={showRunningOutline}
      dropzone={disableContentInsert ? undefined : dropzone}
      headerLeft={
        <>
          {/* Existing session mode: show in-progress todo when running, otherwise file stats */}
          {!isNewSessionMode && (
            <>
              {isRunning && inProgressTodo ? (
                <button
                  type="button"
                  onClick={() => setTodoPopupOpen(true)}
                  className="inline-flex min-w-0 items-center gap-1.5 rounded px-1 py-0.5 text-xs text-high hover:bg-secondary/70 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
                  title={inProgressTodo.content}
                >
                  <MiniHexBeacon className="size-3.5 shrink-0" />
                  <span className="truncate">{inProgressTodo.content}</span>
                </button>
              ) : (
                <>
                  {stats?.hasConflicts && (
                    <button
                      type="button"
                      className="flex items-center gap-1 text-warning text-sm min-w-0 cursor-pointer hover:underline"
                      title={t('conversation.approval.conflictWarning')}
                      onClick={stats.onResolveConflicts}
                    >
                      <WarningIcon className="size-icon-sm flex-shrink-0" />
                      <span className="truncate">
                        {t('conversation.approval.conflicts', {
                          count: stats.conflictedFilesCount,
                        })}
                      </span>
                    </button>
                  )}
                  {onOpenWorkspace ? (
                    <button
                      type="button"
                      onClick={onOpenWorkspace}
                      className="inline-flex min-w-0 items-center gap-1 rounded border border-border/70 bg-secondary/80 px-2 py-0.5 text-2xs font-medium text-normal transition-colors hover:bg-panel hover:text-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                    >
                      <ArrowsOutIcon className="size-icon-xs shrink-0 text-brand" />
                      <span className="truncate">
                        {t('common:ui.openWorkspace')}
                      </span>
                    </button>
                  ) : onViewCode ? (
                    <PrimaryButton
                      variant="tertiary"
                      onClick={onViewCode}
                      className="min-w-0"
                    >
                      {viewFilesLabel ? (
                        <span className="text-sm whitespace-nowrap truncate text-sky-300">
                          {viewFilesLabel}
                        </span>
                      ) : (
                        <span className="text-sm space-x-half whitespace-nowrap truncate">
                          <span>
                            {t('diff.filesChanged', { count: filesChanged })}
                          </span>
                          {(linesAdded !== undefined ||
                            linesRemoved !== undefined) && (
                            <span className="space-x-half">
                              {linesAdded !== undefined && (
                                <span className="text-success">
                                  +{linesAdded}
                                </span>
                              )}
                              {linesRemoved !== undefined && (
                                <span className="text-error">
                                  -{linesRemoved}
                                </span>
                              )}
                            </span>
                          )}
                        </span>
                      )}
                    </PrimaryButton>
                  ) : viewFilesLabel ? (
                    <span className="text-sm text-sky-300/90 whitespace-nowrap truncate min-w-0">
                      {viewFilesLabel}
                    </span>
                  ) : (
                    <span className="text-sm text-low space-x-half whitespace-nowrap truncate min-w-0">
                      <span>
                        {t('diff.filesChanged', { count: filesChanged })}
                      </span>
                      {(linesAdded !== undefined ||
                        linesRemoved !== undefined) && (
                        <span className="space-x-half">
                          {linesAdded !== undefined && (
                            <span className="text-success">+{linesAdded}</span>
                          )}
                          {linesRemoved !== undefined && (
                            <span className="text-error">-{linesRemoved}</span>
                          )}
                        </span>
                      )}
                    </span>
                  )}
                </>
              )}
            </>
          )}
        </>
      }
      headerRight={
        <>
          {/* Turn navigation + Agent icon for existing session mode */}
          {!isNewSessionMode && (
            <>
              {onScrollToPreviousMessage && (
                <TurnNavigationPopup
                  turns={userMessageTurns ?? []}
                  onNavigateToTurn={onScrollToUserMessage ?? (() => {})}
                  getActiveTurnPatchKey={getActiveTurnPatchKey}
                >
                  <ToolbarIconButton
                    icon={ArrowUpIcon}
                    title={t('conversation.actions.scrollToPreviousMessage')}
                    aria-label={t(
                      'conversation.actions.scrollToPreviousMessage'
                    )}
                    onClick={onScrollToPreviousMessage}
                  />
                </TurnNavigationPopup>
              )}
              {renderAgentIcon?.(agent, 'size-icon-xl')}
            </>
          )}
          {/* Todo progress popup - always rendered, disabled when no todos */}
          <TodoProgressPopup
            todos={todos ?? []}
            open={todoPopupOpen}
            onOpenChange={setTodoPopupOpen}
            onOpenWorkbench={onOpenTodosWorkbench}
          />
          {supportsContextUsage && (
            <ContextUsageGauge
              tokenUsageInfo={tokenUsageInfo}
              sessionId={selectedSessionId}
              fallbackModel={fallbackModel}
              onCompact={() => editor.onChange('/compact')}
            />
          )}
          {workspaceMcpControl}
          <ToolbarDropdown
            label={sessionLabel}
            disabled={isInFeedbackMode || isInEditMode || isInApprovalMode}
            className="min-w-0 max-w-[120px]"
          >
            {/* New Session option */}
            <DropdownMenuItem
              icon={isNewSessionMode ? CheckIcon : PlusIcon}
              onClick={() => onNewSession?.()}
            >
              {t('conversation.sessions.newSession')}
            </DropdownMenuItem>
            {sessions.length > 0 && <DropdownMenuSeparator />}
            {sessions.length > 0 ? (
              <>
                <DropdownMenuLabel>
                  {t('conversation.sessions.label')}
                </DropdownMenuLabel>
                {sessions.map((s, index) => (
                  <DropdownMenuItem
                    key={s.id}
                    icon={
                      !isNewSessionMode && s.id === selectedSessionId
                        ? CheckIcon
                        : undefined
                    }
                    onClick={() => onSelectSession(s.id)}
                  >
                    <span className="flex items-center gap-1.5 max-w-[200px]">
                      {renderAgentIcon?.(
                        s.executor ?? null,
                        'size-icon shrink-0'
                      )}
                      <span className="truncate">
                        {s.name
                          ? s.name
                          : index === 0
                            ? t('conversation.sessions.latest')
                            : formatSessionDate(s.created_at)}
                      </span>
                    </span>
                  </DropdownMenuItem>
                ))}
              </>
            ) : (
              <DropdownMenuItem disabled>
                {t('conversation.sessions.noPreviousSessions')}
              </DropdownMenuItem>
            )}
            {onRenameSession && selectedSessionId && !isNewSessionMode && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  icon={PencilSimpleIcon}
                  onClick={() =>
                    onRenameSession(
                      selectedSessionId,
                      selectedSessionObj?.name ?? ''
                    )
                  }
                >
                  {t('conversation.sessions.rename')}
                </DropdownMenuItem>
              </>
            )}
          </ToolbarDropdown>
        </>
      }
      footerLeft={
        <>
          {showRunningAnimation && <PulsingDot className="self-center" />}
          <ChatSettingsPopover
            disabled={isComposerDisabled || isRunning}
            summaryLabel={chatSettingsSummary?.label}
            leadingIcon={chatSettingsSummary?.leadingIcon}
            modeBadge={chatSettingsSummary?.modeBadge}
            executorHeader={
              isNewSessionMode && (renderAgentIcon || executor) ? (
                <div className="flex items-center gap-1.5 min-w-0">
                  {renderAgentIcon?.(agent, 'size-icon-sm')}
                  {executor && (
                    <ToolbarDropdown
                      label={
                        executor.selected
                          ? formatExecutorLabel(executor.selected)
                          : emptyExecutorLabel
                      }
                      disabled={isComposerDisabled || isRunning}
                    >
                      <DropdownMenuLabel>
                        {t('conversation.executors')}
                      </DropdownMenuLabel>
                      {executor.options.map((exec) => (
                        <DropdownMenuItem
                          key={exec}
                          icon={
                            executor.selected === exec ? CheckIcon : undefined
                          }
                          onClick={() => executor.onChange(exec)}
                        >
                          {formatExecutorLabel(exec)}
                        </DropdownMenuItem>
                      ))}
                    </ToolbarDropdown>
                  )}
                </div>
              ) : undefined
            }
          >
            {modelSelector}
          </ChatSettingsPopover>
          <ToolbarIconButton
            icon={PaperclipIcon}
            aria-label={t('tasks:taskFormDialog.attachFile')}
            title={t('tasks:taskFormDialog.attachFile')}
            onClick={handleAttachClick}
            disabled={areContentInsertActionsDisabled}
          />
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={handleFileInputChange}
          />
          {(onPrCommentClick || toolbarActions?.items.length) && (
            <DropdownMenu>
              <DropdownMenuTriggerButton
                size="sm"
                icon={DotsThreeIcon}
                aria-label={t('common:ui.moreActions')}
                title={t('common:ui.moreActions')}
                showCaret={false}
                className="size-8 justify-center px-0"
              />
              <DropdownMenuContent align="start">
                {onPrCommentClick && (
                  <DropdownMenuItem
                    icon={GithubLogoIcon}
                    disabled={areContentInsertActionsDisabled}
                    onClick={onPrCommentClick}
                  >
                    {t('common:ui.addPrComments')}
                  </DropdownMenuItem>
                )}
                {toolbarActions?.items.map((item) => (
                  <DropdownMenuItem
                    key={item.id}
                    icon={item.icon}
                    disabled={
                      isComposerDisabled || isRunning || Boolean(item.disabled)
                    }
                    onClick={item.onClick}
                  >
                    {item.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </>
      }
      footerRight={renderActionButtons()}
      className="ship-composer focus-within:border-low"
    />
  );
}
