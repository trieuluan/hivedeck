import { describe, expect, it } from 'vitest';
import {
  BaseCodingAgent,
  ExecutionProcessStatus,
  type ExecutionProcess,
} from 'shared/types';
import { formatProcessDisplayInfo } from './processDisplayLabel';

function makeProcess(
  overrides: Partial<ExecutionProcess> & Pick<ExecutionProcess, 'executor_action'>
): ExecutionProcess {
  return {
    id: 'proc-1',
    session_id: 'sess-1',
    run_reason: 'devserver',
    status: ExecutionProcessStatus.running,
    exit_code: null,
    dropped: false,
    started_at: '2026-12-04T10:00:00Z',
    completed_at: null,
    created_at: '2026-12-04T10:00:00Z',
    updated_at: '2026-12-04T10:00:00Z',
    ...overrides,
  };
}

describe('formatProcessDisplayInfo', () => {
  it('formats flutter run ScriptRequest cleanly without exported PATH or pid-file noise', () => {
    const proc = makeProcess({
      executor_action: {
        typ: {
          type: 'ScriptRequest',
          script:
            'export PATH=/Users/louis/Development/flutter/bin:"$PATH"; /Users/louis/Development/flutter/bin/flutter run -d web-server --pid-file /tmp/hivekanban-flutter-1.pid',
          language: 'Bash',
          context: 'DevServer',
          working_dir: 'mobileapp.tourscomplete.com',
        },
        next_action: null,
      },
    });

    expect(formatProcessDisplayInfo(proc)).toEqual({
      title: 'flutter run · web-server',
      subtitle: 'mobileapp.tourscomplete.com',
    });
  });

  it('formats CodingAgent requests with short executor name and prompt snippet', () => {
    const proc = makeProcess({
      run_reason: 'codingagent',
      executor_action: {
        typ: {
          type: 'CodingAgentFollowUpRequest',
          prompt: '<!-- hivekanban:auto-tick -->\nSửa overflow ở tab Lịch tuần',
          session_id: 's1',
          reset_to_message_id: null,
          executor_config: { executor: BaseCodingAgent.ANTIGRAVITY },
          working_dir: null,
        },
        next_action: null,
      },
    });

    expect(formatProcessDisplayInfo(proc)).toEqual({
      title: 'AGY: Sửa overflow ở tab Lịch t…',
      subtitle: 'Log JSON thô của Agent',
    });
  });
});
