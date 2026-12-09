import { describe, it, expect } from 'vitest';
import { ExecutionProcessStatus, type ExecutionProcess } from 'shared/types';
import type {
  ConversationTimelineSource,
  PatchTypeWithKey,
} from '@/shared/hooks/useConversationHistory/types';
import { deriveConversationSemanticTimeline } from './deriveConversationSemanticTimeline';

function makeExecutionProcess(id: string): ExecutionProcess {
  return {
    id,
    session_id: 'session-1',
    run_reason: 'codingagent',
    executor_action: {
      typ: {
        type: 'CodingAgentInitialRequest',
        prompt: 'Initial task prompt',
        executor_config: { executor: 'CLAUDE_CODE' },
        working_dir: null,
        interactive: null,
      },
      next_action: null,
    },
    status: ExecutionProcessStatus.running,
    exit_code: null,
    dropped: false,
    started_at: '2026-12-09T00:00:00Z',
    completed_at: null,
    created_at: '2026-12-09T00:00:00Z',
    updated_at: '2026-12-09T00:00:00Z',
  } as unknown as ExecutionProcess;
}

function makeUserEntry(
  patchKey: string,
  content: string,
  steer?: boolean
): PatchTypeWithKey {
  return {
    type: 'NORMALIZED_ENTRY',
    patchKey,
    executionProcessId: 'proc-1',
    content: {
      entry_type: { type: 'user_message' },
      content,
      timestamp: null,
      ...(steer !== undefined ? { metadata: { steer } } : {}),
    },
  } as PatchTypeWithKey;
}

describe('deriveConversationSemanticTimeline', () => {
  it('keeps mid-turn steered user messages visible while filtering non-steered user messages', () => {
    const process = makeExecutionProcess('proc-1');
    const source: ConversationTimelineSource = {
      executionProcessState: {
        'proc-1': {
          executionProcess: process,
          entries: [
            makeUserEntry('proc-1:0', 'Initial task prompt'),
            makeUserEntry('proc-1:1', 'Focus on tests now', true),
          ],
        },
      },
      liveExecutionProcesses: [process],
    };

    const result = deriveConversationSemanticTimeline(source);
    expect(result.processes).toHaveLength(1);
    const visible = result.processes[0].visibleEntries;
    expect(visible).toHaveLength(1);
    expect(visible[0].patchKey).toBe('proc-1:1');
    if (visible[0].type === 'NORMALIZED_ENTRY') {
      expect(visible[0].content.content).toBe('Focus on tests now');
    }
  });
});
