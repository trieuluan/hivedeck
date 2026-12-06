import { describe, expect, it } from 'vitest';
import { BaseCodingAgent } from 'shared/types';
import { resolveExecutorConfigFromDescription } from './workspaceCreateState';

describe('resolveExecutorConfigFromDescription', () => {
  it('resolves explicit Execution agent tag without hardcoding Tier', () => {
    const cfg = resolveExecutorConfigFromDescription(
      'Fix layout\nExecution agent: CODEX\nTier: strong'
    );
    expect(cfg).toEqual({
      executor: BaseCodingAgent.CODEX,
      variant: null,
      model_id: null,
      agent_id: null,
      reasoning_id: null,
      permission_policy: null,
    });
  });

  it('returns null when only Tier is present so Settings default applies', () => {
    expect(resolveExecutorConfigFromDescription('Tier: fast')).toBeNull();
    expect(resolveExecutorConfigFromDescription('Tier: design')).toBeNull();
    expect(
      resolveExecutorConfigFromDescription('Plain description')
    ).toBeNull();
  });

  it('resolves aliases and pipeline directives', () => {
    expect(
      resolveExecutorConfigFromDescription('Execution agent: mimo')?.executor
    ).toBe(BaseCodingAgent.MIMO_CODE);
    expect(
      resolveExecutorConfigFromDescription(
        '- Run this card with the **CLAUDE_CODE** execution agent: pass `executor: "CLAUDE_CODE"`'
      )?.executor
    ).toBe(BaseCodingAgent.CLAUDE_CODE);
  });

  it('resolves inline variant syntax and Tier variant fallback when agent is pinned', () => {
    expect(
      resolveExecutorConfigFromDescription('Execution agent: ANTIGRAVITY PLAN')
    ).toMatchObject({
      executor: BaseCodingAgent.ANTIGRAVITY,
      variant: 'PLAN',
    });

    expect(
      resolveExecutorConfigFromDescription('Execution agent: agy:plan')
    ).toMatchObject({
      executor: BaseCodingAgent.ANTIGRAVITY,
      variant: 'PLAN',
    });

    expect(
      resolveExecutorConfigFromDescription(
        'Execution agent: ANTIGRAVITY\nTier: design-plan'
      )
    ).toMatchObject({
      executor: BaseCodingAgent.ANTIGRAVITY,
      variant: 'PLAN',
    });

    expect(
      resolveExecutorConfigFromDescription(
        'Execution agent: CLAUDE_CODE\nTier: fast'
      )
    ).toMatchObject({
      executor: BaseCodingAgent.CLAUDE_CODE,
      variant: 'FAST',
    });
  });
});
