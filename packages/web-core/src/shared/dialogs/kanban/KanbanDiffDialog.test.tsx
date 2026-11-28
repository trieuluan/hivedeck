// @vitest-environment jsdom
import { act, createElement, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { useWorkspaceDiffStore } from '@/shared/stores/useWorkspaceDiffStore';
import { KanbanDiffDialog } from './KanbanDiffDialog';

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

vi.mock('@/shared/hooks/useDiffStream', () => ({
  useDiffStream: () => ({
    diffs: [{ newPath: 'dialog.ts', additions: 2, deletions: 0 }],
    isInitialized: true,
    error: null,
  }),
}));
vi.mock('@vibe/ui/components/Dialog', () => ({
  Dialog: ({ children }: { children: ReactNode }) => children,
  DialogContent: ({ children }: { children: ReactNode }) => children,
  DialogTitle: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('@/shared/hooks/ReviewProvider', () => ({
  ReviewProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('@/shared/hooks/useChangesView', async () => {
  const { createContext } = await import('react');
  return { ChangesViewContext: createContext(null) };
});
vi.mock('@/pages/workspaces/ChangesPanelContainer', async () => {
  const { useDiffs } = await import('@/shared/stores/useWorkspaceDiffStore');
  return {
    ChangesPanelContainer: () =>
      createElement('div', null, useDiffs()[0]?.newPath),
  };
});

afterEach(() => useWorkspaceDiffStore.getState().clearWorkspaceDiffData());

it('preserves live workspace changes when a dialog mounts, opens, and unmounts', async () => {
  const workspace = useWorkspaceDiffStore;
  const stats = { files_changed: 3, lines_added: 4, lines_removed: 1 };
  workspace
    .getState()
    .setWorkspaceDiffData({ ...workspace.getState(), diffStats: stats });
  const element = document.createElement('div');
  const root = createRoot(element);
  const props = { onOpenChange: () => {}, onOpenWorkspace: () => {} };

  await act(async () =>
    root.render(createElement(KanbanDiffDialog, { ...props, target: null }))
  );
  expect(workspace.getState().diffStats).toEqual(stats);
  await act(async () =>
    root.render(
      createElement(KanbanDiffDialog, {
        ...props,
        target: {
          issueId: 'issue',
          issueKey: 'KEY-1',
          issueTitle: 'Issue',
          workspaceId: 'other',
        },
      })
    )
  );
  expect(element.textContent).toContain('dialog.ts');
  expect(workspace.getState().diffStats).toEqual(stats);
  await act(async () => root.unmount());
  expect(workspace.getState().diffStats).toEqual(stats);
});
