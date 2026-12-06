import { describe, expect, it } from 'vitest';
import type { PatchTypeWithKey } from '@/shared/hooks/useConversationHistory/types';
import {
  extractBackgroundTaskGroups,
  parseBackgroundTaskToolUse,
} from './backgroundTasks';

let seq = 0;
function makeTool(
  tool_name: string,
  argumentsObj: unknown,
  resultValue?: unknown,
  status: unknown = { status: 'success' }
): PatchTypeWithKey {
  seq += 1;
  return {
    type: 'NORMALIZED_ENTRY',
    patchKey: `bg-${seq}`,
    executionProcessId: 'proc-1',
    content: {
      timestamp: null,
      content: '',
      metadata: null,
      entry_type: {
        type: 'tool_use',
        tool_name,
        action_type: {
          action: 'tool',
          tool_name,
          arguments: argumentsObj,
          result:
            resultValue !== undefined
              ? { type: 'markdown', value: resultValue }
              : null,
        },
        status,
      },
    },
  } as unknown as PatchTypeWithKey;
}

describe('backgroundTasks', () => {
  it('groups Antigravity manage_task status polls, send_input, and kill cleanly', () => {
    const entries = [
      makeTool(
        'manage_task',
        {
          Action: 'status',
          TaskId: 'conv-1/task-714',
          __bg_task: {
            operation: 'status',
            task_id: 'conv-1/task-714',
            short_id: 'task-714',
            target_kind: 'process',
            source_tool: 'manage_task',
            task_state: 'running',
          },
        },
        'Created At: 2026-12-06\nTask: conv-1/task-714\nStatus: RUNNING\nLog: /tmp/task-714.log\nLog output:\nCompiling executors...'
      ),
      makeTool(
        'manage_task',
        {
          Action: 'status',
          TaskId: 'conv-1/task-714',
          __bg_task: {
            operation: 'status',
            task_id: 'conv-1/task-714',
            short_id: 'task-714',
            target_kind: 'process',
            source_tool: 'manage_task',
            task_state: 'done',
          },
        },
        'Status: DONE\nLog: /tmp/task-714.log\nLog output:\ntest result: ok. 132 passed; 0 failed'
      ),
      makeTool('manage_task', {
        Action: 'send_input',
        TaskId: 'conv-1/task-714',
        Input: 'y\n',
        __bg_task: {
          operation: 'send_input',
          task_id: 'conv-1/task-714',
          short_id: 'task-714',
          input: 'y',
          target_kind: 'process',
          source_tool: 'manage_task',
          task_state: 'running',
        },
      }),
      makeTool('manage_task', {
        Action: 'kill',
        TaskId: 'conv-1/task-714',
        __bg_task: {
          operation: 'kill',
          task_id: 'conv-1/task-714',
          short_id: 'task-714',
          target_kind: 'process',
          source_tool: 'manage_task',
          task_state: 'killed',
        },
      }),
    ];

    const groups = extractBackgroundTaskGroups(entries);
    const group = groups.get('task-714');
    expect(group).toBeDefined();
    expect(group!.pollCount).toBe(2);
    expect(group!.latestState).toBe('killed');
    expect(group!.logPath).toBe('/tmp/task-714.log');
    expect(group!.events.map((e) => e.chipLabel)).toEqual([
      '① Poll #1 (RUNNING)',
      '② Poll #2 (DONE)',
      '③ Gửi input',
      '④ Dừng tiến trình',
    ]);
  });

  it('parses legacy historical manage_task without __bg_task and Claude BashOutput/KillShell', () => {
    const legacyAgy = makeTool('manage_task', {
      Action: 'status',
      TaskId: 'abc/task-99',
    });
    const parsedAgy = parseBackgroundTaskToolUse(
      (legacyAgy as any).content.entry_type
    );
    expect(parsedAgy?.shortId).toBe('task-99');
    expect(parsedAgy?.operation).toBe('status');

    const claudePoll = makeTool(
      'BashOutput',
      { bash_id: 'bash_4' },
      'Vite ready on :3105'
    );
    const claudeKill = makeTool('KillShell', { shell_id: 'bash_4' });
    const groups = extractBackgroundTaskGroups([claudePoll, claudeKill]);
    const g = groups.get('bash_4');
    expect(g?.pollCount).toBe(1);
    expect(g?.latestState).toBe('killed');
  });
});
