/**
 * Automatic captain ticks (sent by HiveKanban's backend loop, ADR-031) arrive
 * as user messages. They start with this marker; older ticks are recognised
 * by their fixed opening.
 */
export const AUTO_TICK_MARKER = '<!-- hivekanban:auto-tick -->';
export const LEGACY_AUTO_TICK_MARKER = '<!-- hivedeck:auto-tick -->';

/** Marks the first tick, sent when the captain is started. */
export const STARTUP_MARKER = '<!-- hivekanban:startup -->';
export const LEGACY_STARTUP_MARKER = '<!-- hivedeck:startup -->';

export function isStartupTick(content: string): boolean {
  return (
    isAutoTickMessage(content) &&
    (content.includes(STARTUP_MARKER) ||
      content.includes(LEGACY_STARTUP_MARKER))
  );
}

const LEGACY_TICK_OPENINGS = [
  'You are the captain of project ',
  'Run one tick as the HiveKanban captain',
  'Run one tick as the HiveDeck captain',
];

export function isAutoTickMessage(content: string): boolean {
  const text = content.trimStart();
  return (
    text.startsWith(AUTO_TICK_MARKER) ||
    text.startsWith(LEGACY_AUTO_TICK_MARKER) ||
    LEGACY_TICK_OPENINGS.some((opening) => text.startsWith(opening))
  );
}

/** The tick's prompt without the marker, for the expanded view. */
export function autoTickBody(content: string): string {
  return content
    .replace(AUTO_TICK_MARKER, '')
    .replace(LEGACY_AUTO_TICK_MARKER, '')
    .replace(STARTUP_MARKER, '')
    .replace(LEGACY_STARTUP_MARKER, '')
    .trim();
}

/**
 * Backend-scheduled session wake-ups (ADR-050) arrive as user follow-ups
 * prefixed with this marker so they render as a compact divider instead of
 * pretending to be typed by the owner.
 */
export const SCHEDULED_WAKEUP_MARKER = '<!-- hivekanban:scheduled-wakeup -->';

export function isScheduledWakeupMessage(content: string): boolean {
  return content.trimStart().startsWith(SCHEDULED_WAKEUP_MARKER);
}

export interface ScheduledWakeupSummary {
  hopLabel: string | null;
  targetTime: string | null;
  reason: string;
  body: string;
}

export function parseScheduledWakeupSummary(
  content: string
): ScheduledWakeupSummary {
  const body = content.replace(SCHEDULED_WAKEUP_MARKER, '').trim();
  const lines = body.split(/\r?\n/);
  const headerLine = lines[0]?.trim() ?? '';
  const reasonLine = lines.find((line) => /^Reason:\s*/i.test(line.trim()));
  const reason = reasonLine
    ? reasonLine
        .trim()
        .replace(/^Reason:\s*/i, '')
        .trim()
    : body;

  const hopMatch = /(\d+\/\d+)/.exec(headerLine);
  const isoMatch = /(\d{4}-\d{2}-\d{2}T[^\s\]]+)/.exec(headerLine);
  let targetTime: string | null = null;
  if (isoMatch?.[1]) {
    const parsed = new Date(isoMatch[1]);
    if (!Number.isNaN(parsed.getTime())) {
      targetTime = parsed.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    }
  }

  return {
    hopLabel: hopMatch?.[1] ?? null,
    targetTime,
    reason,
    body,
  };
}

/**
 * Notifications sent back to Captain after an owner confirms or denies a
 * persistent git confirmation card (ADR-055). Rendered as a compact divider.
 */
export const GIT_CONFIRMATION_MARKER = '<!-- hivekanban:git-confirmation -->';

export function isGitConfirmationMessage(content: string): boolean {
  return content.trimStart().startsWith(GIT_CONFIRMATION_MARKER);
}

export interface GitConfirmationMessageSummary {
  headline: string;
  body: string;
}

export function parseGitConfirmationSummary(
  content: string
): GitConfirmationMessageSummary {
  const body = content.replace(GIT_CONFIRMATION_MARKER, '').trim();
  const firstLine = body.split(/\r?\n/)[0]?.trim() ?? '';
  const headline =
    firstLine.replace(/^\[Git Confirmation[^\]]*\]\s*/i, '').trim() || body;
  return { headline, body };
}
