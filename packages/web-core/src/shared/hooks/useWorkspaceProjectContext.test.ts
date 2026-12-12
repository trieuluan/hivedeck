import { describe, expect, it } from 'vitest';
import type { SidebarWorkspace } from '@/shared/hooks/useWorkspaces';
import {
  resolveProjectCaptainState,
  sortProjectCrewWorkspaces,
  type ProjectCrewWorkspace,
} from './useWorkspaceProjectContext';

function makeWorkspace(
  overrides: Partial<SidebarWorkspace> & { id: string }
): SidebarWorkspace {
  return {
    name: overrides.id,
    branch: overrides.id,
    createdAt: '2026-12-12T00:00:00Z',
    updatedAt: '2026-12-12T00:00:00Z',
    description: '',
    ...overrides,
  };
}

describe('resolveProjectCaptainState', () => {
  it('prioritizes pending approval and failed status', () => {
    expect(
      resolveProjectCaptainState(
        {
          active: true,
          executor: null,
          loop_interval_secs: null,
          workspace_id: 'cap-1',
        },
        makeWorkspace({
          id: 'cap-1',
          hasPendingApproval: true,
          isRunning: true,
        })
      )
    ).toBe('waiting');

    expect(
      resolveProjectCaptainState(
        {
          active: false,
          executor: null,
          loop_interval_secs: null,
          workspace_id: 'cap-1',
        },
        makeWorkspace({ id: 'cap-1', latestProcessStatus: 'failed' })
      )
    ).toBe('error');
  });

  it('maps stopped, running, and watching states', () => {
    expect(
      resolveProjectCaptainState(
        {
          active: false,
          executor: null,
          loop_interval_secs: null,
          workspace_id: 'cap-1',
        },
        makeWorkspace({ id: 'cap-1' })
      )
    ).toBe('stopped');

    expect(
      resolveProjectCaptainState(
        {
          active: true,
          executor: null,
          loop_interval_secs: null,
          workspace_id: 'cap-1',
        },
        makeWorkspace({ id: 'cap-1', isRunning: true })
      )
    ).toBe('running');

    expect(
      resolveProjectCaptainState(
        {
          active: true,
          executor: null,
          loop_interval_secs: null,
          workspace_id: 'cap-1',
        },
        makeWorkspace({ id: 'cap-1', isRunning: false })
      )
    ).toBe('watching');
  });
});

describe('sortProjectCrewWorkspaces', () => {
  it('sorts attention first, then running, then idle by updatedAt desc', () => {
    const items: ProjectCrewWorkspace[] = [
      {
        issueId: 'iss-idle-old',
        workspace: makeWorkspace({
          id: 'idle-old',
          updatedAt: '2026-12-12T08:00:00Z',
        }),
      },
      {
        issueId: 'iss-running',
        workspace: makeWorkspace({
          id: 'running',
          isRunning: true,
          updatedAt: '2026-12-12T07:00:00Z',
        }),
      },
      {
        issueId: 'iss-idle-new',
        workspace: makeWorkspace({
          id: 'idle-new',
          updatedAt: '2026-12-12T10:00:00Z',
        }),
      },
      {
        issueId: 'iss-attention',
        workspace: makeWorkspace({
          id: 'attention',
          hasPendingApproval: true,
          updatedAt: '2026-12-12T06:00:00Z',
        }),
      },
    ];

    const sorted = sortProjectCrewWorkspaces(items);
    expect(sorted.map((item) => item.workspace.id)).toEqual([
      'attention',
      'running',
      'idle-new',
      'idle-old',
    ]);
  });
});
