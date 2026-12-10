import { describe, expect, it } from 'vitest';
import {
  AUTO_TICK_MARKER,
  GIT_CONFIRMATION_MARKER,
  LEGACY_AUTO_TICK_MARKER,
  LEGACY_STARTUP_MARKER,
  SCHEDULED_WAKEUP_MARKER,
  STARTUP_MARKER,
  autoTickBody,
  isAutoTickMessage,
  isGitConfirmationMessage,
  isScheduledWakeupMessage,
  isStartupTick,
  parseGitConfirmationSummary,
  parseScheduledWakeupSummary,
} from './autoTick';

describe('isAutoTickMessage', () => {
  it('recognises marked and legacy ticks', () => {
    expect(isAutoTickMessage(`${AUTO_TICK_MARKER}\nRun one tick.`)).toBe(true);
    expect(isAutoTickMessage(`${LEGACY_AUTO_TICK_MARKER}\nRun one tick.`)).toBe(
      true
    );
    expect(isAutoTickMessage('You are the captain of project "x" ...')).toBe(
      true
    );
    expect(
      isAutoTickMessage('Run one tick as the HiveKanban captain, following')
    ).toBe(true);
    expect(
      isAutoTickMessage('Run one tick as the HiveDeck captain, following')
    ).toBe(true);
  });

  it("leaves the owner's own messages alone", () => {
    expect(isAutoTickMessage('please add a card for the login page')).toBe(
      false
    );
    expect(isAutoTickMessage('Why is the captain idle?')).toBe(false);
  });

  it('strips the marker for display', () => {
    expect(autoTickBody(`${AUTO_TICK_MARKER}\nRun one tick.`)).toBe(
      'Run one tick.'
    );
    expect(autoTickBody(`${LEGACY_AUTO_TICK_MARKER}\nRun one tick.`)).toBe(
      'Run one tick.'
    );
  });
});

describe('isStartupTick', () => {
  it('tells the startup tick from regular ticks', () => {
    const startup = `${AUTO_TICK_MARKER}\n${STARTUP_MARKER}\nRead the board.`;
    const legacyStartup = `${LEGACY_AUTO_TICK_MARKER}\n${LEGACY_STARTUP_MARKER}\nRead the board.`;
    expect(isStartupTick(startup)).toBe(true);
    expect(isStartupTick(legacyStartup)).toBe(true);
    expect(isStartupTick(`${AUTO_TICK_MARKER}\nRun one tick.`)).toBe(false);
    expect(autoTickBody(startup)).toBe('Read the board.');
    expect(autoTickBody(legacyStartup)).toBe('Read the board.');
  });
});

describe('isScheduledWakeupMessage', () => {
  it('recognises scheduled wakeup marker and parses hop and reason', () => {
    const msg = `${SCHEDULED_WAKEUP_MARKER}\n[Scheduled Wake-up · 2/12 · 2026-12-08T07:32:00+00:00]\nReason: Measure 07:30 candle cursor`;
    expect(isScheduledWakeupMessage(msg)).toBe(true);
    expect(isScheduledWakeupMessage('Normal owner message')).toBe(false);

    const parsed = parseScheduledWakeupSummary(msg);
    expect(parsed.hopLabel).toBe('2/12');
    expect(parsed.reason).toBe('Measure 07:30 candle cursor');
    expect(parsed.targetTime).toBeTruthy();
    expect(parsed.body).not.toContain(SCHEDULED_WAKEUP_MARKER);
  });
});

describe('isGitConfirmationMessage', () => {
  it('recognises persistent git confirmation system notifications', () => {
    const msg = `${GIT_CONFIRMATION_MARKER}\n[Git Confirmation Executed] ✓ Owner confirmed and executed merge for HK-12.\nThe git action has already been completed.`;
    expect(isGitConfirmationMessage(msg)).toBe(true);
    expect(isGitConfirmationMessage('merge HK-12 now')).toBe(false);

    const parsed = parseGitConfirmationSummary(msg);
    expect(parsed.headline).toBe(
      '✓ Owner confirmed and executed merge for HK-12.'
    );
    expect(parsed.body).not.toContain(GIT_CONFIRMATION_MARKER);
  });
});
