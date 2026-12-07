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
