import { describe, expect, it } from 'vitest';
import type { DisplayEntry } from '@/shared/hooks/useConversationHistory/types';
import { AUTO_TICK_MARKER } from './autoTick';
import {
  buildConversationRow,
  buildConversationRowsIncremental,
  estimateSizeForRow,
} from './conversation-row-model';

function makeUserEntry(patchKey: string, content: string): DisplayEntry {
  return {
    type: 'NORMALIZED_ENTRY',
    patchKey,
    executionProcessId: 'proc-1',
    content: {
      timestamp: null,
      content,
      entry_type: { type: 'user_message' },
    },
  } as unknown as DisplayEntry;
}

function makeAssistantEntry(patchKey: string, content: string): DisplayEntry {
  return {
    type: 'NORMALIZED_ENTRY',
    patchKey,
    executionProcessId: 'proc-1',
    content: {
      timestamp: null,
      content,
      entry_type: { type: 'assistant_message' },
    },
  } as unknown as DisplayEntry;
}

describe('conversation-row-model', () => {
  it('estimates collapsed height (~32px) for multi-kilobyte Captain auto-tick messages', () => {
    const longAutoTick = `${AUTO_TICK_MARKER}\n${'Board snapshot details. '.repeat(350)}`;
    const row = buildConversationRow(makeUserEntry('tick-1', longAutoTick));

    expect(estimateSizeForRow(row, 420)).toBe(32);
    expect(estimateSizeForRow(row, null)).toBe(32);
  });

  it('caps long user and assistant message height estimates at collapsed ceiling', () => {
    const veryLongText = 'Word '.repeat(2500);
    const userRow = buildConversationRow(makeUserEntry('u-long', veryLongText));
    const assistantRow = buildConversationRow(
      makeAssistantEntry('a-long', veryLongText)
    );

    expect(estimateSizeForRow(userRow, 420)).toBe(396);
    expect(estimateSizeForRow(assistantRow, 420)).toBe(396);
  });

  it('accounts for explicit newlines in multi-line bulleted messages', () => {
    const bullets = Array.from(
      { length: 12 },
      (_, idx) => `- Item ${idx + 1}: short line`
    ).join('\n');
    const assistantRow = buildConversationRow(
      makeAssistantEntry('a-bullets', bullets)
    );

    const estimated = estimateSizeForRow(assistantRow, 420);
    expect(estimated).toBeGreaterThanOrEqual(320);
    expect(estimated).toBeLessThanOrEqual(396);
  });

  it('reuses existing ConversationRow references on both appends and history prepends', () => {
    const oldEntry = makeAssistantEntry('old-1', 'Older reply');
    const existing1 = makeUserEntry('u-1', 'Hello');
    const existing2 = makeAssistantEntry('a-1', 'Hi there');

    const initialEntries = [existing1, existing2];
    const initialRows = buildConversationRowsIncremental(
      initialEntries,
      [],
      []
    );

    const prependedEntries = [oldEntry, existing1, existing2];
    const afterPrepend = buildConversationRowsIncremental(
      prependedEntries,
      initialEntries,
      initialRows
    );

    expect(afterPrepend[1]).toBe(initialRows[0]);
    expect(afterPrepend[2]).toBe(initialRows[1]);
    expect(afterPrepend[0].semanticKey).toBe('conv-old-1');

    const appended = makeAssistantEntry('a-2', 'Next');
    const afterAppend = buildConversationRowsIncremental(
      [...prependedEntries, appended],
      prependedEntries,
      afterPrepend
    );

    expect(afterAppend[0]).toBe(afterPrepend[0]);
    expect(afterAppend[1]).toBe(afterPrepend[1]);
    expect(afterAppend[2]).toBe(afterPrepend[2]);
  });
});
