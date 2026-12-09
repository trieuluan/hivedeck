import { create } from 'zustand';
import { persist } from 'zustand/middleware';

const MAX_APPROVED_KEYS_PER_WORKSPACE = 200;

export function isCanonicalPrimaryPlanKey(planKey: string): boolean {
  if (!planKey.startsWith('artifact:')) return false;
  const clean = (planKey.split(/[?#]/)[0] ?? planKey).toLowerCase();
  return (
    clean.endsWith(':plan.md') ||
    clean.endsWith('/plan.md') ||
    clean.endsWith(':inline-plan-flow.md') ||
    clean.endsWith('/inline-plan-flow.md')
  );
}

export interface UniversalPlanState {
  planModeByWorkspace: Record<string, boolean>;
  previousPolicyByWorkspace: Record<string, string>;
  previousVariantByWorkspace: Record<string, string | null>;
  approvedPlanKeysByWorkspace: Record<string, string[]>;
  setPlanMode: (
    workspaceId: string,
    enabled: boolean,
    previousPolicy?: string,
    previousVariant?: string | null
  ) => void;
  togglePlanMode: (
    workspaceId: string,
    currentPolicy?: string,
    currentVariant?: string | null
  ) => boolean;
  markPlanApproved: (workspaceId: string, planKey: string) => void;
  isPlanApproved: (workspaceId: string, planKey: string) => boolean;
}

export const useUniversalPlanStore = create<UniversalPlanState>()(
  persist(
    (set, get) => ({
      planModeByWorkspace: {},
      previousPolicyByWorkspace: {},
      previousVariantByWorkspace: {},
      approvedPlanKeysByWorkspace: {},

      setPlanMode: (workspaceId, enabled, previousPolicy, previousVariant) => {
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
          previousVariantByWorkspace:
            enabled &&
            previousVariant !== undefined &&
            previousVariant !== 'PLAN'
              ? {
                  ...state.previousVariantByWorkspace,
                  [workspaceId]: previousVariant,
                }
              : state.previousVariantByWorkspace,
        }));
      },

      togglePlanMode: (workspaceId, currentPolicy, currentVariant) => {
        if (!workspaceId) return false;
        const current = Boolean(get().planModeByWorkspace[workspaceId]);
        const next = !current;
        get().setPlanMode(workspaceId, next, currentPolicy, currentVariant);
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
        if (existing.includes(planKey)) return true;
        return (
          isCanonicalPrimaryPlanKey(planKey) &&
          existing.some(isCanonicalPrimaryPlanKey)
        );
      },
    }),
    {
      name: 'hivekanban:universal-plan-mode',
      partialize: (state) => ({
        planModeByWorkspace: state.planModeByWorkspace,
        previousPolicyByWorkspace: state.previousPolicyByWorkspace,
        previousVariantByWorkspace: state.previousVariantByWorkspace,
        approvedPlanKeysByWorkspace: state.approvedPlanKeysByWorkspace,
      }),
    }
  )
);
