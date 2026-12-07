import { create } from 'zustand';
import { persist } from 'zustand/middleware';

const MAX_DISMISSED_PER_WORKSPACE = 500;

function mergeDismissedIds(
  existing: readonly string[],
  incoming: readonly string[]
): string[] {
  if (incoming.length === 0) return existing as string[];
  const merged = [...existing];
  const seen = new Set(existing);
  for (const id of incoming) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    merged.push(id);
  }
  return merged.length > MAX_DISMISSED_PER_WORKSPACE
    ? merged.slice(-MAX_DISMISSED_PER_WORKSPACE)
    : merged;
}

export interface DismissedProcessesState {
  dismissedByWorkspace: Record<string, string[]>;
  dismissProcess: (workspaceId: string, processId: string) => void;
  dismissProcesses: (workspaceId: string, processIds: string[]) => void;
  clearDismissedForWorkspace: (workspaceId: string) => void;
}

export const useDismissedProcessesStore = create<DismissedProcessesState>()(
  persist(
    (set) => ({
      dismissedByWorkspace: {},
      dismissProcess: (workspaceId, processId) => {
        if (!workspaceId || !processId) return;
        set((state) => {
          const existing = state.dismissedByWorkspace[workspaceId] ?? [];
          if (existing.includes(processId)) return state;
          return {
            dismissedByWorkspace: {
              ...state.dismissedByWorkspace,
              [workspaceId]: mergeDismissedIds(existing, [processId]),
            },
          };
        });
      },
      dismissProcesses: (workspaceId, processIds) => {
        if (!workspaceId || processIds.length === 0) return;
        set((state) => {
          const existing = state.dismissedByWorkspace[workspaceId] ?? [];
          const next = mergeDismissedIds(existing, processIds);
          if (next.length === existing.length) return state;
          return {
            dismissedByWorkspace: {
              ...state.dismissedByWorkspace,
              [workspaceId]: next,
            },
          };
        });
      },
      clearDismissedForWorkspace: (workspaceId) => {
        if (!workspaceId) return;
        set((state) => {
          if (!(workspaceId in state.dismissedByWorkspace)) return state;
          const rest = { ...state.dismissedByWorkspace };
          delete rest[workspaceId];
          return { dismissedByWorkspace: rest };
        });
      },
    }),
    {
      name: 'hivekanban:dismissed-processes',
      partialize: (state) => ({
        dismissedByWorkspace: state.dismissedByWorkspace,
      }),
    }
  )
);
