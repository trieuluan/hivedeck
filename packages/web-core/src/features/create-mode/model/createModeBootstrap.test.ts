import { describe, expect, it } from 'vitest';
import {
  BaseCodingAgent,
  PermissionPolicy,
  type ExecutorConfig,
} from 'shared/types';
import { resolveCreateModeBootstrap } from './createModeBootstrap';

const PROFILES: Record<string, Record<string, unknown>> = {
  [BaseCodingAgent.CLAUDE_CODE]: { DEFAULT: {} },
  [BaseCodingAgent.CODEX]: { DEFAULT: {} },
  [BaseCodingAgent.ANTIGRAVITY]: { DEFAULT: {}, PLAN: {} },
};

const isValidProfile = (config: ExecutorConfig | null): boolean => {
  if (!config) return false;
  const executorProfiles = PROFILES[config.executor];
  if (!executorProfiles) return false;
  if (config.variant === null || config.variant === undefined) return true;
  return config.variant in executorProfiles;
};

describe('resolveCreateModeBootstrap variant fallback', () => {
  it('preserves configured variants from seedState and scratchData', async () => {
    const agyPlan: ExecutorConfig = {
      executor: BaseCodingAgent.ANTIGRAVITY,
      variant: 'PLAN',
      model_id: null,
      agent_id: null,
      reasoning_id: null,
      permission_policy: null,
    };

    const seedRes = await resolveCreateModeBootstrap({
      seedState: {
        initialPrompt: 'Design UI',
        executorConfig: agyPlan,
      },
      isValidProfile,
    });
    expect(seedRes.source).toBe('seed');
    expect(seedRes.data.executorConfig).toEqual(agyPlan);

    const scratchRes = await resolveCreateModeBootstrap({
      seedState: null,
      scratchData: {
        message: 'Design UI',
        repos: [],
        executor_config: agyPlan,
        linked_issue: null,
        attachments: [],
      },
      isValidProfile,
    });
    expect(scratchRes.source).toBe('scratch');
    expect(scratchRes.data.executorConfig).toEqual(agyPlan);
  });

  it('falls back to DEFAULT and enables PLAN permission policy when PLAN variant is unconfigured', async () => {
    const claudePlan: ExecutorConfig = {
      executor: BaseCodingAgent.CLAUDE_CODE,
      variant: 'PLAN',
      model_id: null,
      agent_id: null,
      reasoning_id: null,
      permission_policy: null,
    };

    const seedRes = await resolveCreateModeBootstrap({
      seedState: {
        initialPrompt: 'Plan regime plugin',
        executorConfig: claudePlan,
      },
      isValidProfile,
    });
    expect(seedRes.data.executorConfig).toEqual({
      executor: BaseCodingAgent.CLAUDE_CODE,
      variant: null,
      model_id: null,
      agent_id: null,
      reasoning_id: null,
      permission_policy: PermissionPolicy.PLAN,
    });

    const scratchRes = await resolveCreateModeBootstrap({
      seedState: null,
      scratchData: {
        message: 'Plan regime plugin',
        repos: [],
        executor_config: claudePlan,
        linked_issue: null,
        attachments: [],
      },
      isValidProfile,
    });
    expect(scratchRes.data.executorConfig).toEqual({
      executor: BaseCodingAgent.CLAUDE_CODE,
      variant: null,
      model_id: null,
      agent_id: null,
      reasoning_id: null,
      permission_policy: PermissionPolicy.PLAN,
    });
  });

  it('clears unconfigured non-plan variants without enabling PLAN permission policy', async () => {
    const codexFast: ExecutorConfig = {
      executor: BaseCodingAgent.CODEX,
      variant: 'FAST',
      model_id: null,
      agent_id: null,
      reasoning_id: null,
      permission_policy: null,
    };

    const res = await resolveCreateModeBootstrap({
      seedState: {
        initialPrompt: 'Small task',
        executorConfig: codexFast,
      },
      isValidProfile,
    });
    expect(res.data.executorConfig).toEqual({
      executor: BaseCodingAgent.CODEX,
      variant: null,
      model_id: null,
      agent_id: null,
      reasoning_id: null,
      permission_policy: null,
    });
  });

  it('omits executorConfig when the executor itself is unknown', async () => {
    const unknownCfg = {
      executor: 'UNKNOWN_AGENT' as BaseCodingAgent,
      variant: 'PLAN',
      model_id: null,
      agent_id: null,
      reasoning_id: null,
      permission_policy: null,
    };

    const res = await resolveCreateModeBootstrap({
      seedState: {
        initialPrompt: 'Test unknown',
        executorConfig: unknownCfg,
      },
      isValidProfile,
    });
    expect(res.data.executorConfig).toBeUndefined();
  });
});
