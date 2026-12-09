import { beforeEach, describe, expect, it } from 'vitest';
import { useUniversalPlanStore } from './useUniversalPlanStore';

describe('useUniversalPlanStore', () => {
  beforeEach(() => {
    useUniversalPlanStore.setState({
      planModeByWorkspace: {},
      previousPolicyByWorkspace: {},
      previousVariantByWorkspace: {},
      approvedPlanKeysByWorkspace: {},
    });
  });

  it('toggles plan mode per workspace and remembers prior policy', () => {
    const store = useUniversalPlanStore.getState();
    expect(store.togglePlanMode('ws-1', 'AUTO')).toBe(true);
    expect(useUniversalPlanStore.getState().planModeByWorkspace['ws-1']).toBe(
      true
    );
    expect(
      useUniversalPlanStore.getState().previousPolicyByWorkspace['ws-1']
    ).toBe('AUTO');

    expect(store.togglePlanMode('ws-1', 'PLAN')).toBe(false);
    expect(useUniversalPlanStore.getState().planModeByWorkspace['ws-1']).toBe(
      false
    );
    expect(
      useUniversalPlanStore.getState().previousPolicyByWorkspace['ws-1']
    ).toBe('AUTO');
  });

  it('records approved plan keys without duplicates', () => {
    const store = useUniversalPlanStore.getState();
    store.markPlanApproved('ws-1', 'plan-v1');
    store.markPlanApproved('ws-1', 'plan-v1');
    store.markPlanApproved('ws-1', 'plan-v2');

    expect(store.isPlanApproved('ws-1', 'plan-v1')).toBe(true);
    expect(store.isPlanApproved('ws-1', 'plan-v3')).toBe(false);
    expect(
      useUniversalPlanStore.getState().approvedPlanKeysByWorkspace['ws-1']
    ).toEqual(['plan-v1', 'plan-v2']);
  });

  it('remembers previous variant when toggling plan mode without overwriting it on off', () => {
    const store = useUniversalPlanStore.getState();
    expect(store.togglePlanMode('ws-1', 'AUTO', 'DEFAULT')).toBe(true);
    expect(
      useUniversalPlanStore.getState().previousVariantByWorkspace['ws-1']
    ).toBe('DEFAULT');

    expect(store.togglePlanMode('ws-1', 'AUTO', 'PLAN')).toBe(false);
    expect(
      useUniversalPlanStore.getState().previousVariantByWorkspace['ws-1']
    ).toBe('DEFAULT');
  });

  it('treats primary plan.md artifact keys as equivalent within a workspace while keeping named plans separate', () => {
    const store = useUniversalPlanStore.getState();
    store.markPlanApproved('ws-1', 'artifact:issue-1:plan.md');

    expect(store.isPlanApproved('ws-1', 'artifact:ws-1:plan.md')).toBe(true);
    expect(store.isPlanApproved('ws-1', 'artifact:issue-1:ws-1/plan.md')).toBe(
      true
    );
    expect(
      store.isPlanApproved('ws-1', 'artifact:ws-1:inline-plan-flow.md')
    ).toBe(true);
    expect(
      store.isPlanApproved('ws-1', 'artifact:issue-1:phase2-plan.md')
    ).toBe(false);
    expect(store.isPlanApproved('ws-1', 'plan-v1')).toBe(false);
  });
});
