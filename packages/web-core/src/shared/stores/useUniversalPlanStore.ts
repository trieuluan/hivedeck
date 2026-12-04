import { create } from 'zustand';
import { persist } from 'zustand/middleware';

const MAX_APPROVED_KEYS_PER_WORKSPACE = 200;

export interface UniversalPlanState {
  planModeByWorkspace: Record<string, boolean>;
  previousPolicyByWorkspace: Record<string, string>;
  approvedPlanKeysByWorkspace: Record<string, string[]>;
  setPlanMode: (
    workspaceId: string,
    enabled: boolean,
    previousPolicy?: string
  ) => void;
  togglePlanMode: (workspaceId: string, currentPolicy?: string) => boolean;
  markPlanApproved: (workspaceId: string, planKey: string) => void;
  isPlanApproved: (workspaceId: string, planKey: string) => boolean;
}

export const useUniversalPlanStore = create<UniversalPlanState>()(
  persist(
    (set, get) => ({
      planModeByWorkspace: {},
      previousPolicyByWorkspace: {},
      approvedPlanKeysByWorkspace: {},

      setPlanMode: (workspaceId, enabled, previousPolicy) => {
        if (!workspaceId) return;
        set((state) => ({
          planModeByWorkspace: {
            ...state.planModeByWorkspace,
            [workspaceId]: enabled,
          },
          previousPolicyByWorkspace:
            enabled && previousPolicy && previousPolicy !== 'PLAN'
              ? {
                  ...state.previousPolicyByWorkspace,
                  [workspaceId]: previousPolicy,
                }
              : state.previousPolicyByWorkspace,
        }));
      },

      togglePlanMode: (workspaceId, currentPolicy) => {
        if (!workspaceId) return false;
        const current = Boolean(get().planModeByWorkspace[workspaceId]);
        const next = !current;
        get().setPlanMode(workspaceId, next, currentPolicy);
        return next;
      },

      markPlanApproved: (workspaceId, planKey) => {
        if (!workspaceId || !planKey) return;
        set((state) => {
          const existing = state.approvedPlanKeysByWorkspace[workspaceId] ?? [];
          if (existing.includes(planKey)) return state;
          const next = [...existing, planKey];
          return {
            approvedPlanKeysByWorkspace: {
              ...state.approvedPlanKeysByWorkspace,
              [workspaceId]:
                next.length > MAX_APPROVED_KEYS_PER_WORKSPACE
                  ? next.slice(-MAX_APPROVED_KEYS_PER_WORKSPACE)
                  : next,
            },
          };
        });
      },

      isPlanApproved: (workspaceId, planKey) => {
        if (!workspaceId || !planKey) return false;
        const existing = get().approvedPlanKeysByWorkspace[workspaceId] ?? [];
        return existing.includes(planKey);
      },
    }),
    {
      name: 'hivedeck:universal-plan-mode',
      partialize: (state) => ({
        planModeByWorkspace: state.planModeByWorkspace,
        previousPolicyByWorkspace: state.previousPolicyByWorkspace,
        approvedPlanKeysByWorkspace: state.approvedPlanKeysByWorkspace,
      }),
    }
  )
);
