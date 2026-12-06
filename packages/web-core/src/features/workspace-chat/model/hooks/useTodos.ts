import { useMemo } from 'react';
import type { TodoItem, NormalizedEntry } from 'shared/types';
import type { PatchTypeWithKey } from '@/shared/hooks/useConversationHistory/types';
import type { TodoChecklistSnapshot } from '@/shared/stores/useWorkbenchInspectorStore';

export type { TodoChecklistSnapshot };

interface UseTodosResult {
  todos: TodoItem[];
  inProgressTodo: TodoItem | null;
  lastUpdated: string | null;
  snapshots: TodoChecklistSnapshot[];
}

export function extractTodoSnapshots(
  entries: PatchTypeWithKey[]
): TodoChecklistSnapshot[] {
  const snapshots: TodoChecklistSnapshot[] = [];
  for (const entry of entries) {
    if (entry.type === 'NORMALIZED_ENTRY' && entry.content) {
      const normalizedEntry = entry.content as NormalizedEntry;
      if (
        normalizedEntry.entry_type?.type === 'tool_use' &&
        normalizedEntry.entry_type?.action_type?.action === 'todo_management'
      ) {
        const todos = normalizedEntry.entry_type.action_type.todos || [];
        const hasMeaningfulTodos =
          todos.length > 0 &&
          todos.every(
            (todo: TodoItem) =>
              todo.content && todo.content.trim().length > 0 && todo.status
          );
        if (hasMeaningfulTodos) {
          snapshots.push({
            key: entry.patchKey,
            timestamp: normalizedEntry.timestamp ?? null,
            toolName: normalizedEntry.entry_type.tool_name,
            todos,
          });
        }
      }
    }
  }
  return snapshots;
}

/**
 * Hook that extracts and maintains the latest TODO state from normalized conversation entries.
 * Filters for TodoManagement ActionType entries and returns the most recent todo list,
 * along with the currently in-progress todo item.
 */
export const useTodos = (entries: PatchTypeWithKey[]): UseTodosResult => {
  return useMemo(() => {
    const snapshots = extractTodoSnapshots(entries);
    const latest = snapshots[snapshots.length - 1];
    const latestTodos = latest?.todos ?? [];
    const lastUpdatedTime = latest?.timestamp ?? null;

    // Find the currently in-progress todo
    const inProgressTodo =
      latestTodos.find((todo) => {
        const status = todo.status?.toLowerCase();
        return (
          status === 'in_progress' ||
          status === 'in-progress' ||
          status === 'active' ||
          status === 'running'
        );
      }) ?? null;

    return {
      todos: latestTodos,
      inProgressTodo,
      lastUpdated: lastUpdatedTime,
      snapshots,
    };
  }, [entries]);
};
