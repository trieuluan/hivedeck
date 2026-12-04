import type { ExecutionProcess } from 'shared/types';

export interface ProcessDisplayInfo {
  title: string;
  subtitle?: string;
}

const EXECUTOR_SHORT_NAMES: Record<string, string> = {
  ANTIGRAVITY: 'AGY',
  CLAUDE_CODE: 'Claude',
  CLAUDE_CODE_HEADED: 'Claude',
  CODEX: 'Codex',
  GEMINI: 'Gemini',
  CURSOR_AGENT: 'Cursor',
  OPENCODE: 'OpenCode',
  OPENCODE_HEADED: 'OpenCode',
  COPILOT: 'Copilot',
  AMP: 'Amp',
  DROID: 'Droid',
  QWEN_CODE: 'Qwen',
  MIMO_CODE: 'MiMo',
};

function truncate(text: string, max = 34): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

function cleanScriptFirstLine(rawScript: string): string {
  const cleaned = rawScript
    .replace(/^export\s+PATH=[^;]+;\s*/gm, '')
    .replace(/--pid-file\s+(?:'[^']*'|"[^"]*"|\S+)/g, '')
    .trim();

  const lines = cleaned
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));
  const first = (lines[0] ?? '')
    .replace(/^(?:[^\s]+\/)?(flutter)\b/, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return first;
}

function extractPromptSnippet(rawPrompt: string): string {
  const withoutComments = rawPrompt.replace(/<!--[\s\S]*?-->/g, ' ').trim();
  const lines = withoutComments
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const joined = (lines[0] ?? '').replace(/\s+/g, ' ').trim();
  return joined ? truncate(joined, 26) : '';
}

/**
 * Formats a concise human-readable label + hover subtitle for an ExecutionProcess
 * so users see e.g. `flutter run · macos` or `AGY: sửa lỗi overflow` instead of
 * identical generic `Coding Agent` / `Dev Server` labels.
 */
export function formatProcessDisplayInfo(
  process: ExecutionProcess
): ProcessDisplayInfo {
  const typ = process.executor_action?.typ;
  if (!typ || typeof typ !== 'object' || !('type' in typ)) {
    return { title: '' };
  }

  if (typ.type === 'ScriptRequest') {
    const workingDir = typ.working_dir ?? undefined;
    const first = cleanScriptFirstLine(typ.script);
    const flutterMatch = /^flutter\s+run\s+-d\s+(['"]?)([^'"\s]+)\1/i.exec(
      first
    );
    if (flutterMatch) {
      return {
        title: `flutter run · ${flutterMatch[2]}`,
        subtitle: workingDir,
      };
    }
    if (first) {
      return {
        title: truncate(first, 30),
        subtitle: workingDir,
      };
    }
    return { title: '', subtitle: workingDir };
  }

  if (
    typ.type === 'CodingAgentInitialRequest' ||
    typ.type === 'CodingAgentFollowUpRequest'
  ) {
    const execKey = typ.executor_config?.executor;
    const shortExec =
      (execKey && EXECUTOR_SHORT_NAMES[execKey]) || 'Agent';
    const snippet = extractPromptSnippet(typ.prompt ?? '');
    return {
      title: snippet ? `${shortExec}: ${snippet}` : `${shortExec} CLI`,
      subtitle: 'Log JSON thô của Agent',
    };
  }

  return { title: '' };
}
