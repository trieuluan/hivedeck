import { describe, expect, it } from 'vitest';
import { BaseCodingAgent } from 'shared/types';
import { resolveExecutorConfigFromDescription } from './workspaceCreateState';

describe('resolveExecutorConfigFromDescription', () => {
  it('resolves explicit Execution agent and Tier tags', () => {
    const cfg = resolveExecutorConfigFromDescription(
      'Fix layout\nExecution agent: CODEX\nTier: strong'
    );
    expect(cfg).toEqual({
      executor: BaseCodingAgent.CODEX,
      variant: 'DEFAULT',
      model_id: null,
      agent_id: null,
      reasoning_id: null,
      permission_policy: null,
    });
  });

  it('resolves Tier: fast and Tier: design without explicit Execution agent', () => {
    expect(resolveExecutorConfigFromDescription('Tier: fast')?.executor).toBe(
      BaseCodingAgent.CODEX
    );
    expect(resolveExecutorConfigFromDescription('Tier: fast')?.variant).toBe(
      'FAST'
    );
    expect(
      resolveExecutorConfigFromDescription('Tier: design')?.executor
    ).toBe(BaseCodingAgent.ANTIGRAVITY);
    expect(resolveExecutorConfigFromDescription('Tier: design')?.variant).toBe(
      'DEFAULT'
    );
  });

  it('resolves aliases and pipeline directives, or returns null when absent', () => {
    expect(
      resolveExecutorConfigFromDescription('Execution agent: mimo')?.executor
    ).toBe(BaseCodingAgent.MIMO_CODE);
    expect(
      resolveExecutorConfigFromDescription(
        '- Run this card with the **CLAUDE_CODE** execution agent: pass `executor: "CLAUDE_CODE"`'
      )?.executor
    ).toBe(BaseCodingAgent.CLAUDE_CODE);
    expect(resolveExecutorConfigFromDescription('Plain description')).toBeNull();
  });
});
