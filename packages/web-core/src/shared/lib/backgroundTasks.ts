import type { NormalizedEntry } from 'shared/types';
import type { PatchTypeWithKey } from '@/shared/hooks/useConversationHistory/types';

export type BackgroundTaskOp = 'status' | 'list' | 'send_input' | 'kill';
export type BackgroundTaskState = 'running' | 'done' | 'killed' | 'failed';

export interface ParsedBackgroundTaskAction {
  operation: BackgroundTaskOp;
  taskKey: string;
  taskId: string | null;
  shortId: string | null;
  input: string | null;
  targetKind: 'process' | 'subagent';
  sourceTool: string;
  taskState: BackgroundTaskState;
  logPath: string | null;
  cleanOutput: string;
  summaryLine: string;
}

export interface BackgroundTaskEventItem {
  key: string;
  index: number;
  chipLabel: string;
  operation: BackgroundTaskOp;
  taskState: BackgroundTaskState;
  sourceTool: string;
  input: string | null;
  summaryLine: string;
  cleanOutput: string;
  logPath: string | null;
}

export interface BackgroundTaskGroup {
  taskKey: string;
  shortId: string | null;
  targetKind: 'process' | 'subagent';
  sourceTool: string;
  latestState: BackgroundTaskState;
  pollCount: number;
  logPath: string | null;
  latestSummary: string;
  events: BackgroundTaskEventItem[];
}

const CIRCLED_NUMBERS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];

function circledNumber(oneBased: number): string {
  return CIRCLED_NUMBERS[oneBased - 1] ?? `#${oneBased}`;
}

function canonicalCompactTool(raw: string): string {
  const trimmed = raw.trim();
  const afterColon = trimmed.split(':').pop() ?? trimmed;
  const leaf = afterColon.split('__').pop() ?? afterColon;
  return leaf.toLowerCase().replace(/[_-]/g, '');
}

function asRecord(val: unknown): Record<string, unknown> | null {
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    return val as Record<string, unknown>;
  }
  return null;
}

function extractStringOrNum(
  records: Array<Record<string, unknown>>,
  keys: string[]
): string | null {
  for (const rec of records) {
    for (const key of keys) {
      const val = rec[key];
      if (typeof val === 'string' && val.trim().length > 0) {
        return val.trim();
      }
      if (typeof val === 'number' && Number.isFinite(val)) {
        return String(val);
      }
    }
  }
  return null;
}

function collectRecords(args: unknown): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  const outer = asRecord(args);
  if (!outer) return out;
  out.push(outer);
  for (const key of ['args', 'input', 'parameters', 'arguments']) {
    const inner = asRecord(outer[key]);
    if (inner) out.push(inner);
  }
  return out;
}

function cleanTaskOutput(raw: string): {
  logPath: string | null;
  cleanOutput: string;
  detectedState: BackgroundTaskState | null;
  summaryLine: string;
} {
  let logPath: string | null = null;
  let detectedState: BackgroundTaskState | null = null;
  const keptLines: string[] = [];

  for (const rawLine of raw.split('\n')) {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();
    if (/^(?:Created At|Completed At|Last progress):/i.test(trimmed)) {
      continue;
    }
    const logMatch = /^Log:\s*(.+)$/i.exec(trimmed);
    if (logMatch) {
      logPath = logMatch[1]!.trim();
      continue;
    }
    const statusMatch = /^Status:\s*(RUNNING|DONE|KILLED|FAILED)\b/i.exec(
      trimmed
    );
    if (statusMatch) {
      const s = statusMatch[1]!.toLowerCase();
      if (s === 'running' || s === 'done' || s === 'killed' || s === 'failed') {
        detectedState = s;
      }
      continue;
    }
    if (/^Task:\s*\S+/i.test(trimmed) && trimmed.includes('task-')) {
      continue;
    }
    if (/^Log output:\s*$/i.test(trimmed)) {
      continue;
    }
    keptLines.push(line);
  }

  const cleanOutput = keptLines.join('\n').trim();
  const nonEmpty = keptLines.map((l) => l.trim()).filter(Boolean);
  const preferred = [...nonEmpty]
    .reverse()
    .find((l) =>
      /(?:test result:|passed|failed|ready in|listening|error|killed|terminated|success)/i.test(
        l
      )
    );
  const summaryLine = preferred ?? nonEmpty[nonEmpty.length - 1] ?? '';

  return {
    logPath,
    cleanOutput,
    detectedState,
    summaryLine:
      summaryLine.length > 140 ? `${summaryLine.slice(0, 140)}…` : summaryLine,
  };
}

export function parseBackgroundTaskToolUse(
  entryType: Extract<NormalizedEntry['entry_type'], { type: 'tool_use' }>,
  entryContent = ''
): ParsedBackgroundTaskAction | null {
  const { action_type, tool_name, status } = entryType;

  let sourceTool = tool_name;
  let operation: BackgroundTaskOp | null = null;
  let targetKind: 'process' | 'subagent' = 'process';
  let taskId: string | null = null;
  let shortId: string | null = null;
  let input: string | null = null;
  let presetState: BackgroundTaskState | null = null;
  let rawResultText = '';

  if (action_type.action === 'tool') {
    const argsRec = asRecord(action_type.arguments);
    const meta = argsRec ? asRecord(argsRec['__bg_task']) : null;
    if (meta) {
      const op = String(meta['operation'] ?? 'status');
      operation =
        op === 'list' || op === 'send_input' || op === 'kill' ? op : 'status';
      targetKind = meta['target_kind'] === 'subagent' ? 'subagent' : 'process';
      taskId =
        typeof meta['task_id'] === 'string' && meta['task_id'].trim()
          ? meta['task_id'].trim()
          : null;
      shortId =
        typeof meta['short_id'] === 'string' && meta['short_id'].trim()
          ? meta['short_id'].trim()
          : taskId
            ? (taskId.split('/').pop() ?? taskId)
            : null;
      input = typeof meta['input'] === 'string' ? meta['input'] : null;
      sourceTool =
        typeof meta['source_tool'] === 'string' && meta['source_tool'].trim()
          ? meta['source_tool'].trim()
          : tool_name;
      const st = String(meta['task_state'] ?? '');
      if (
        st === 'running' ||
        st === 'done' ||
        st === 'killed' ||
        st === 'failed'
      ) {
        presetState = st;
      }
    } else {
      const parsed = detectFromNameAndArgs(tool_name, action_type.arguments);
      if (!parsed) return null;
      ({ operation, targetKind, taskId, shortId, input } = parsed);
    }

    if (action_type.result?.value != null) {
      rawResultText =
        typeof action_type.result.value === 'string'
          ? action_type.result.value
          : JSON.stringify(action_type.result.value, null, 2);
    }
  } else if (action_type.action === 'other') {
    const candidateName = action_type.description.replace(/^Tool:\s*/i, '');
    const parsed = detectFromNameAndArgs(candidateName, null);
    if (!parsed) return null;
    sourceTool = candidateName;
    ({ operation, targetKind, taskId, shortId, input } = parsed);
  } else {
    return null;
  }

  if (!operation) return null;
  if (!rawResultText && entryContent) {
    rawResultText = entryContent;
  }

  const cleaned = cleanTaskOutput(rawResultText);
  const resolvedState: BackgroundTaskState =
    operation === 'kill'
      ? 'killed'
      : status.status === 'failed'
        ? 'failed'
        : (cleaned.detectedState ??
          presetState ??
          (status.status === 'created' ? 'running' : 'done'));

  const taskKey = shortId || taskId || 'list';
  const fallbackSummary =
    operation === 'kill'
      ? shortId
        ? `Đã dừng tiến trình #${shortId}`
        : 'Đã dừng tiến trình nền'
      : operation === 'send_input'
        ? `Gửi input tới #${shortId || 'task'}`
        : operation === 'list'
          ? 'Danh sách tiến trình đang chạy nền'
          : resolvedState === 'running'
            ? `Đang chạy #${shortId || 'task'}…`
            : `Hoàn tất #${shortId || 'task'}`;

  return {
    operation,
    taskKey,
    taskId,
    shortId,
    input,
    targetKind,
    sourceTool,
    taskState: resolvedState,
    logPath: cleaned.logPath,
    cleanOutput: cleaned.cleanOutput || rawResultText.trim(),
    summaryLine: cleaned.summaryLine || fallbackSummary,
  };
}

function detectFromNameAndArgs(
  rawToolName: string,
  args: unknown
): {
  operation: BackgroundTaskOp;
  targetKind: 'process' | 'subagent';
  taskId: string | null;
  shortId: string | null;
  input: string | null;
} | null {
  const compact = canonicalCompactTool(rawToolName);
  const records = collectRecords(args);

  let operation: BackgroundTaskOp | null = null;
  let targetKind: 'process' | 'subagent' = 'process';

  if (compact === 'managetask') {
    const act = (
      extractStringOrNum(records, ['Action', 'action']) ?? 'status'
    ).toLowerCase();
    operation =
      act === 'list'
        ? 'list'
        : act === 'send_input' || act === 'sendinput'
          ? 'send_input'
          : act === 'kill'
            ? 'kill'
            : 'status';
  } else if (compact === 'managesubagents') {
    targetKind = 'subagent';
    const act = (
      extractStringOrNum(records, ['Action', 'action']) ?? 'list'
    ).toLowerCase();
    operation =
      act === 'kill' || act === 'killall' || act === 'kill_all'
        ? 'kill'
        : 'list';
  } else if (
    compact === 'bashoutput' ||
    compact === 'getbackgroundoutput' ||
    compact === 'checkbackgroundprocess' ||
    compact === 'processoutput' ||
    compact === 'processstatus' ||
    compact === 'readbackgroundterminal' ||
    compact === 'readbackgroundterminaltoolcall' ||
    compact === 'backgroundshelloutput'
  ) {
    operation = 'status';
  } else if (compact === 'taskoutput') {
    operation = 'status';
    targetKind = 'subagent';
  } else if (
    compact === 'killshell' ||
    compact === 'killbackgroundprocess' ||
    compact === 'processkill' ||
    compact === 'stopbackgroundprocess' ||
    compact === 'killbackgroundterminal' ||
    compact === 'killbackgroundterminaltoolcall'
  ) {
    operation = 'kill';
  } else if (compact === 'taskstop') {
    operation = 'kill';
    targetKind = 'subagent';
  } else if (
    compact === 'processlist' ||
    compact === 'listbackgroundprocesses'
  ) {
    operation = 'list';
  } else if (compact === 'processinput' || compact === 'sendbackgroundinput') {
    operation = 'send_input';
  } else if (compact === 'writestdin') {
    const chars = extractStringOrNum(records, [
      'chars',
      'input',
      'Input',
      'stdin',
    ]);
    operation =
      chars && chars.includes('\u0003')
        ? 'kill'
        : chars && chars.length > 0
          ? 'send_input'
          : 'status';
  } else {
    return null;
  }

  const taskId = extractStringOrNum(records, [
    'TaskId',
    'task_id',
    'taskId',
    'bash_id',
    'bashId',
    'shell_id',
    'shellId',
    'terminal_id',
    'terminalId',
    'session_id',
    'sessionId',
    'process_id',
    'processId',
  ]);
  const shortId = taskId ? (taskId.split('/').pop() ?? taskId) : null;
  const input =
    operation === 'send_input'
      ? extractStringOrNum(records, ['Input', 'input', 'chars', 'stdin'])
      : null;

  return { operation, targetKind, taskId, shortId, input };
}

export function extractBackgroundTaskGroups(
  entries: PatchTypeWithKey[]
): Map<string, BackgroundTaskGroup> {
  const groups = new Map<string, BackgroundTaskGroup>();

  for (const entry of entries) {
    if (entry.type !== 'NORMALIZED_ENTRY' || !entry.content) continue;
    const normalized = entry.content as NormalizedEntry;
    if (normalized.entry_type?.type !== 'tool_use') continue;

    const parsed = parseBackgroundTaskToolUse(
      normalized.entry_type,
      normalized.content
    );
    if (!parsed) continue;

    let group = groups.get(parsed.taskKey);
    if (!group) {
      group = {
        taskKey: parsed.taskKey,
        shortId: parsed.shortId,
        targetKind: parsed.targetKind,
        sourceTool: parsed.sourceTool,
        latestState: parsed.taskState,
        pollCount: 0,
        logPath: parsed.logPath,
        latestSummary: parsed.summaryLine,
        events: [],
      };
      groups.set(parsed.taskKey, group);
    }

    const idx = group.events.length;
    const num = circledNumber(idx + 1);
    let chipLabel = `${num} Poll`;
    if (parsed.operation === 'status' || parsed.operation === 'list') {
      group.pollCount += 1;
      const stLabel = parsed.taskState.toUpperCase();
      chipLabel = `${num} Poll #${group.pollCount} (${stLabel})`;
    } else if (parsed.operation === 'send_input') {
      chipLabel = `${num} Gửi input`;
    } else if (parsed.operation === 'kill') {
      chipLabel = `${num} Dừng tiến trình`;
    }

    group.events.push({
      key: entry.patchKey,
      index: idx,
      chipLabel,
      operation: parsed.operation,
      taskState: parsed.taskState,
      sourceTool: parsed.sourceTool,
      input: parsed.input,
      summaryLine: parsed.summaryLine,
      cleanOutput: parsed.cleanOutput,
      logPath: parsed.logPath ?? group.logPath,
    });

    group.latestState = parsed.taskState;
    if (parsed.logPath) group.logPath = parsed.logPath;
    if (parsed.summaryLine) group.latestSummary = parsed.summaryLine;
  }

  return groups;
}
