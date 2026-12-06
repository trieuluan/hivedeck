import type { NormalizedEntry } from 'shared/types';
import type {
  AggregatedWorkGroup,
  DisplayEntry,
} from '@/shared/hooks/useConversationHistory/types';
import { isAgentErrorText } from '@/features/workspace-chat/model/describeAgentError';

type ToolUseEntryType = Extract<
  NormalizedEntry['entry_type'],
  { type: 'tool_use' }
>;

export interface ParsedFocusAction {
  focus: string;
  sourceTool: string;
}

const FOCUS_TOOL_COMPACT_NAMES = new Set([
  'updatefocus',
  'reportintent',
  'setfocus',
  'setstatus',
  'updatestatus',
]);

const FOCUS_BOILERPLATE_VALUES = new Set([
  'update_focus',
  'update focus',
  'report_intent',
  'reporting intent',
  'report intent',
  'set_focus',
  'set_status',
  'update_status',
]);

const FOCUS_FIELD_KEYS = [
  'focus',
  'intent',
  'summary',
  'status',
  'message',
  'title',
] as const;

function canonicalCompactToolLeaf(toolName: string): string {
  const trimmed = toolName.trim();
  const afterColon = trimmed.includes(':')
    ? (trimmed.split(':').pop() ?? trimmed)
    : trimmed;
  const afterDoubleUnderscore = afterColon.includes('__')
    ? (afterColon.split('__').pop() ?? afterColon)
    : afterColon;
  const leaf = afterDoubleUnderscore.split('/').pop() ?? afterDoubleUnderscore;
  const dotLeaf = leaf.split('.').pop() ?? leaf;
  return dotLeaf.toLowerCase().replace(/[_-]/g, '');
}

function collectObjects(raw: unknown): Record<string, unknown>[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
  const root = raw as Record<string, unknown>;
  const out: Record<string, unknown>[] = [root];
  for (const key of ['arguments', 'args', 'input', 'params']) {
    const nested = root[key];
    if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
      out.push(nested as Record<string, unknown>);
    }
  }
  return out;
}

function extractFocusString(raw: unknown): string | null {
  for (const obj of collectObjects(raw)) {
    for (const key of FOCUS_FIELD_KEYS) {
      const val = obj[key];
      if (typeof val !== 'string') continue;
      const trimmed = val.trim();
      if (!trimmed) continue;
      if (FOCUS_BOILERPLATE_VALUES.has(trimmed.toLowerCase())) continue;
      return trimmed;
    }
  }
  return null;
}

/**
 * Parses explicit live-focus tool calls (`update_focus`, Copilot `report_intent`,
 * `set_status`, `update_status`, `set_focus`) from normalized `tool_use` entries,
 * including un-normalized historical `ActionType::Tool` logs.
 */
export function parseFocusToolUse(
  entryType: NormalizedEntry['entry_type'],
  content?: string | null
): ParsedFocusAction | null {
  if (entryType.type !== 'tool_use') return null;

  const { action_type, tool_name } = entryType;
  const sourceTool = tool_name?.trim() || 'update_focus';

  if (action_type.action === 'other') {
    const desc = action_type.description.trim();
    const focusMatch = /^Focus:\s*(.*)$/i.exec(desc);
    if (focusMatch) {
      return {
        focus: focusMatch[1]!.trim(),
        sourceTool,
      };
    }
    if (/^Update focus$/i.test(desc)) {
      return {
        focus: '',
        sourceTool,
      };
    }
    return null;
  }

  if (action_type.action === 'tool') {
    const compact = canonicalCompactToolLeaf(tool_name);
    if (!FOCUS_TOOL_COMPACT_NAMES.has(compact)) {
      return null;
    }
    const extracted = extractFocusString(action_type.arguments);
    if (extracted) {
      return { focus: extracted, sourceTool };
    }
    const contentMatch = content
      ? /^Focus:\s*(.+)$/i.exec(content.trim())
      : null;
    return {
      focus: contentMatch?.[1]?.trim() ?? '',
      sourceTool,
    };
  }

  return null;
}

export function isFocusDisplayEntry(entry: DisplayEntry): boolean {
  if (entry.type !== 'NORMALIZED_ENTRY') return false;
  return (
    parseFocusToolUse(entry.content.entry_type, entry.content.content) !== null
  );
}

export function getFocusFromDisplayEntry(entry: DisplayEntry): string | null {
  if (entry.type !== 'NORMALIZED_ENTRY') return null;
  const parsed = parseFocusToolUse(
    entry.content.entry_type,
    entry.content.content
  );
  return parsed?.focus ? parsed.focus : null;
}

/**
 * Returns the latest non-empty focus label contained in an `AGGREGATED_WORK_GROUP`.
 */
export function extractWorkGroupFocus(
  entries: AggregatedWorkGroup['entries']
): string | null {
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const focus = getFocusFromDisplayEntry(entries[i]!);
    if (focus) return focus;
  }
  return null;
}

function isUserMessageEntry(entry: DisplayEntry): boolean {
  return (
    entry.type === 'NORMALIZED_ENTRY' &&
    entry.content.entry_type.type === 'user_message'
  );
}

function flattenWorkGroups(entries: DisplayEntry[]): DisplayEntry[] {
  const flat: DisplayEntry[] = [];
  for (const entry of entries) {
    if (entry.type === 'AGGREGATED_WORK_GROUP') {
      for (const inner of entry.entries) {
        flat.push(inner as DisplayEntry);
      }
    } else {
      flat.push(entry);
    }
  }
  return flat;
}

function extractFocusFromTodoEntry(
  entryType: ToolUseEntryType,
  content: string
): { terminalAllDone: boolean; focus: string | null } {
  if (entryType.action_type.action !== 'todo_management') {
    return { terminalAllDone: false, focus: null };
  }
  const { todos } = entryType.action_type;
  if (
    todos.length > 0 &&
    todos.every(
      (todo) => todo.status === 'completed' || todo.status === 'cancelled'
    )
  ) {
    return { terminalAllDone: true, focus: null };
  }

  const trimmed = content.trim();
  const focusMatch = /^Focus:\s*(.+)$/i.exec(trimmed);
  if (focusMatch?.[1]?.trim()) {
    return { terminalAllDone: false, focus: focusMatch[1].trim() };
  }

  if (
    trimmed.length > 0 &&
    !/^(TODO list updated|Plan updated|todo_write|todowrite|update_steps|plan)\b/i.test(
      trimmed
    )
  ) {
    return { terminalAllDone: false, focus: trimmed };
  }

  const activeStep = todos.find(
    (todo) => todo.status === 'in_progress' && todo.content.trim().length > 0
  );
  return {
    terminalAllDone: false,
    focus: activeStep ? activeStep.content.trim() : null,
  };
}

/**
 * Resolves the active live subtitle for the currently running turn across all CLIs:
 * 1. Explicit `update_focus` / Copilot `report_intent` (before a final assistant reply)
 * 2. `Focus: <activeForm>` or Codex `explanation` on `TodoManagement`
 * 3. Active `in_progress` step inside `TodoManagement`
 */
export function getActiveTurnFocus(entries: DisplayEntry[]): string | null {
  let startIndex = 0;
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (isUserMessageEntry(entries[i]!)) {
      startIndex = i + 1;
      break;
    }
  }

  const currentTurn = flattenWorkGroups(entries.slice(startIndex));
  let seenAssistantAfter = false;

  for (let i = currentTurn.length - 1; i >= 0; i -= 1) {
    const item = currentTurn[i]!;
    if (item.type !== 'NORMALIZED_ENTRY') continue;
    const entryType = item.content.entry_type;

    if (
      entryType.type === 'assistant_message' &&
      !isAgentErrorText(item.content.content)
    ) {
      seenAssistantAfter = true;
      continue;
    }

    const explicitFocus = getFocusFromDisplayEntry(item);
    if (explicitFocus) {
      if (!seenAssistantAfter) {
        return explicitFocus;
      }
      continue;
    }

    if (
      entryType.type === 'tool_use' &&
      entryType.action_type.action === 'todo_management'
    ) {
      const { terminalAllDone, focus } = extractFocusFromTodoEntry(
        entryType,
        item.content.content
      );
      if (terminalAllDone) {
        return null;
      }
      if (focus) {
        return focus;
      }
    }
  }

  return null;
}
