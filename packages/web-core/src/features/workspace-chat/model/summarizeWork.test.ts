import { describe, expect, it } from 'vitest';
import type { AggregatedWorkGroup } from '@/shared/hooks/useConversationHistory/types';
import { summarizeWork } from './summarizeWork';

type Item = AggregatedWorkGroup['entries'][number];
const normalized = (entry_type: unknown): Item =>
  ({
    type: 'NORMALIZED_ENTRY',
    content: { timestamp: null, entry_type, content: '' },
    patchKey: 'k',
    executionProcessId: 'p',
  }) as unknown as Item;
const tool = (action_type: unknown) =>
  normalized({
    type: 'tool_use',
    tool_name: 'x',
    action_type,
    status: { status: 'success' },
  });

describe('summarizeWork', () => {
  it('counts steps by kind, edits by distinct file', () => {
    const counts = summarizeWork([
      normalized({ type: 'thinking' }),
      tool({ action: 'file_read', path: 'a' }),
      {
        type: 'AGGREGATED_GROUP',
        aggregationType: 'file_read',
        entries: [{}, {}],
        patchKey: 'g',
        executionProcessId: 'p',
      } as unknown as Item,
      tool({ action: 'command_run', command: 'ls' }),
      tool({ action: 'file_edit', path: 'a.ts', changes: [] }),
      tool({ action: 'file_edit', path: 'a.ts', changes: [] }),
      {
        type: 'AGGREGATED_DIFF_GROUP',
        filePath: 'b.ts',
        entries: [{}],
        patchKey: 'd',
        executionProcessId: 'p',
      } as unknown as Item,
      normalized({ type: 'thinking' }),
    ]);
    expect(counts).toEqual({ thinking: 1, read: 3, command: 1, edit: 2 });
  });

  it('counts aggregated command_run variants as command instead of tool', () => {
    const counts = summarizeWork([
      {
        type: 'AGGREGATED_GROUP',
        aggregationType: 'command_run_read',
        entries: [{}, {}],
        patchKey: 'cr1',
        executionProcessId: 'p',
      } as unknown as Item,
      {
        type: 'AGGREGATED_GROUP',
        aggregationType: 'command_run_search',
        entries: [{}],
        patchKey: 'cr2',
        executionProcessId: 'p',
      } as unknown as Item,
      {
        type: 'AGGREGATED_GROUP',
        aggregationType: 'command_run_edit',
        entries: [{}],
        patchKey: 'cr3',
        executionProcessId: 'p',
      } as unknown as Item,
      {
        type: 'AGGREGATED_GROUP',
        aggregationType: 'command_run_fetch',
        entries: [{}],
        patchKey: 'cr4',
        executionProcessId: 'p',
      } as unknown as Item,
      tool({ action: 'custom_mcp_tool' }),
    ]);
    expect(counts).toEqual({ command: 5, tool: 1 });
  });

  it('excludes update_focus and report_intent calls from tool counts', () => {
    const counts = summarizeWork([
      normalized({
        type: 'tool_use',
        tool_name: 'update_focus',
        action_type: { action: 'other', description: 'Focus: Inspecting logs' },
        status: { status: 'success' },
      }),
      normalized({
        type: 'tool_use',
        tool_name: 'report_intent',
        action_type: {
          action: 'tool',
          tool_name: 'report_intent',
          arguments: { intent: 'Running tests' },
          result: null,
        },
        status: { status: 'success' },
      }),
      tool({ action: 'file_read', path: 'src/index.ts' }),
    ]);
    expect(counts).toEqual({ read: 1 });
  });
});
