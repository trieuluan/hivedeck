import { expect, it } from 'vitest';
import {
  createWorkspaceDiffStore,
  useWorkspaceDiffStore,
} from './useWorkspaceDiffStore';

it('keeps dialog updates and cleanup separate from workspace diffs', () => {
  const workspace = useWorkspaceDiffStore;
  const dialog = createWorkspaceDiffStore();
  const stats = { files_changed: 3, lines_added: 4, lines_removed: 1 };
  workspace
    .getState()
    .setWorkspaceDiffData({ ...workspace.getState(), diffStats: stats });
  dialog.getState().setWorkspaceDiffData({
    ...dialog.getState(),
    diffStats: { ...stats, files_changed: 1 },
  });

  expect(workspace.getState().diffStats.files_changed).toBe(3);
  expect(dialog.getState().diffStats.files_changed).toBe(1);
  dialog.getState().clearWorkspaceDiffData();
  expect(workspace.getState().diffStats).toEqual(stats);
  workspace.getState().clearWorkspaceDiffData();
});
