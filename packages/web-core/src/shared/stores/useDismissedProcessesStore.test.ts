import { beforeEach, describe, expect, it } from 'vitest';
import { useDismissedProcessesStore } from './useDismissedProcessesStore';

describe('useDismissedProcessesStore', () => {
  beforeEach(() => {
    useDismissedProcessesStore.setState({ dismissedByWorkspace: {} });
  });

  it('dismisses a single process without duplicates', () => {
    const store = useDismissedProcessesStore.getState();
    store.dismissProcess('ws-1', 'proc-1');
    store.dismissProcess('ws-1', 'proc-1');
    store.dismissProcess('ws-1', 'proc-2');

    expect(
      useDismissedProcessesStore.getState().dismissedByWorkspace['ws-1']
    ).toEqual(['proc-1', 'proc-2']);
  });

  it('batch dismisses multiple processes and keeps workspace state isolated', () => {
    const store = useDismissedProcessesStore.getState();
    store.dismissProcess('ws-1', 'proc-1');
    store.dismissProcesses('ws-1', ['proc-1', 'proc-2', 'proc-3']);
    store.dismissProcesses('ws-2', ['proc-9']);

    const state = useDismissedProcessesStore.getState().dismissedByWorkspace;
    expect(state['ws-1']).toEqual(['proc-1', 'proc-2', 'proc-3']);
    expect(state['ws-2']).toEqual(['proc-9']);

    store.clearDismissedForWorkspace('ws-1');
    expect(
      useDismissedProcessesStore.getState().dismissedByWorkspace['ws-1']
    ).toBeUndefined();
    expect(
      useDismissedProcessesStore.getState().dismissedByWorkspace['ws-2']
    ).toEqual(['proc-9']);
  });
});
