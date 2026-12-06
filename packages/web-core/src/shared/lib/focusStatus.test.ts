import { describe, expect, it } from 'vitest';
import type {
  AggregatedWorkGroup,
  DisplayEntry,
} from '@/shared/hooks/useConversationHistory/types';
import {
  extractWorkGroupFocus,
  getActiveTurnFocus,
  parseFocusToolUse,
} from './focusStatus';

const makeEntry = (
  entry_type: unknown,
  content = '',
  key = 'k'
): DisplayEntry =>
  ({
    type: 'NORMALIZED_ENTRY',
    content: { timestamp: null, content, entry_type },
    patchKey: key,
    executionProcessId: 'proc-1',
  }) as unknown as DisplayEntry;

const user = (text = 'Go') => makeEntry({ type: 'user_message' }, text, 'u');
const assistant = (text = 'Thinking') =>
  makeEntry({ type: 'assistant_message' }, text, 'a');

const focusEntry = (focus: string, toolName = 'update_focus') =>
  makeEntry(
    {
      type: 'tool_use',
      tool_name: toolName,
      action_type: { action: 'other', description: `Focus: ${focus}` },
      status: { status: 'success' },
    },
    `Focus: ${focus}`,
    `f-${focus}`
  );

describe('focusStatus', () => {
  it('parses normalized Focus descriptions and legacy Copilot report_intent tools', () => {
    expect(
      parseFocusToolUse({
        type: 'tool_use',
        tool_name: 'update_focus',
        action_type: {
          action: 'other',
          description: 'Focus: Inspecting auth refresh flow',
        },
        status: { status: 'success' },
      })
    ).toEqual({
      focus: 'Inspecting auth refresh flow',
      sourceTool: 'update_focus',
    });

    expect(
      parseFocusToolUse({
        type: 'tool_use',
        tool_name: 'report_intent',
        action_type: {
          action: 'tool',
          tool_name: 'report_intent',
          arguments: { title: 'report_intent', intent: 'Tracing retry path' },
          result: null,
        },
        status: { status: 'success' },
      })
    ).toEqual({
      focus: 'Tracing retry path',
      sourceTool: 'report_intent',
    });
  });

  it('extracts latest work group focus and resolves active turn focus across CLIs', () => {
    const groupEntries = [
      focusEntry('Phase 1'),
      makeEntry({
        type: 'tool_use',
        tool_name: 'read',
        action_type: { action: 'file_read', path: 'src/a.ts' },
        status: { status: 'success' },
      }),
      focusEntry('Phase 2'),
    ] as unknown as AggregatedWorkGroup['entries'];
    expect(extractWorkGroupFocus(groupEntries)).toBe('Phase 2');

    // Explicit focus active in current turn
    expect(
      getActiveTurnFocus([
        user(),
        assistant('Let me check'),
        focusEntry('Testing SSE'),
      ])
    ).toBe('Testing SSE');

    // Explicit focus cleared once assistant already answered after it (falls back to todo if active)
    expect(
      getActiveTurnFocus([
        user(),
        focusEntry('Old phase'),
        assistant('Done phase'),
      ])
    ).toBeNull();

    // Claude TodoWrite activeForm
    expect(
      getActiveTurnFocus([
        user(),
        makeEntry(
          {
            type: 'tool_use',
            tool_name: 'TodoWrite',
            action_type: {
              action: 'todo_management',
              todos: [
                { content: 'Audit auth', status: 'completed', priority: null },
                { content: 'Run tests', status: 'in_progress', priority: null },
              ],
              operation: 'write',
            },
            status: { status: 'success' },
          },
          'Focus: Running unit tests'
        ),
      ])
    ).toBe('Running unit tests');

    // Codex update_plan explanation & universal in_progress fallback
    expect(
      getActiveTurnFocus([
        user(),
        makeEntry(
          {
            type: 'tool_use',
            tool_name: 'plan',
            action_type: {
              action: 'todo_management',
              todos: [
                {
                  content: 'Patch handler',
                  status: 'in_progress',
                  priority: null,
                },
              ],
              operation: 'update',
            },
            status: { status: 'success' },
          },
          'Validating concurrent refresh locks'
        ),
      ])
    ).toBe('Validating concurrent refresh locks');

    expect(
      getActiveTurnFocus([
        user(),
        makeEntry(
          {
            type: 'tool_use',
            tool_name: 'TodoWrite',
            action_type: {
              action: 'todo_management',
              todos: [
                { content: 'Read code', status: 'completed', priority: null },
                {
                  content: 'Fix 401 retry handler',
                  status: 'in_progress',
                  priority: null,
                },
              ],
              operation: 'write',
            },
            status: { status: 'success' },
          },
          'TODO list updated'
        ),
      ])
    ).toBe('Fix 401 retry handler');

    // All steps completed -> returns null
    expect(
      getActiveTurnFocus([
        user(),
        makeEntry(
          {
            type: 'tool_use',
            tool_name: 'TodoWrite',
            action_type: {
              action: 'todo_management',
              todos: [
                {
                  content: 'Fix 401 retry handler',
                  status: 'completed',
                  priority: null,
                },
              ],
              operation: 'write',
            },
            status: { status: 'success' },
          },
          'TODO list updated'
        ),
      ])
    ).toBeNull();
  });
});
