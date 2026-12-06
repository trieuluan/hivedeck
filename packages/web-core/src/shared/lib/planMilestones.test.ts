import { describe, expect, it } from 'vitest';
import type { PatchTypeWithKey } from '@/shared/hooks/useConversationHistory/types';
import { extractPlanMilestones } from './planMilestones';

let counter = 0;
function makeToolEntry(
  tool_name: string,
  action_type: unknown,
  status: unknown = { status: 'success' }
): PatchTypeWithKey {
  counter += 1;
  return {
    type: 'NORMALIZED_ENTRY',
    patchKey: `p-${counter}`,
    executionProcessId: 'proc-1',
    content: {
      timestamp: null,
      content: '',
      metadata: null,
      entry_type: {
        type: 'tool_use',
        tool_name,
        action_type,
        status,
      },
    },
  } as unknown as PatchTypeWithKey;
}

describe('extractPlanMilestones', () => {
  it('groups initial plan, cadence checkpoint, and resume confirmation into unified milestones', () => {
    const entries = [
      makeToolEntry('exit_plan_mode', {
        action: 'plan_presentation',
        plan: '## Kế hoạch đồng bộ UI YTCL-82\n- Step 1\n- Step 2',
      }),
      makeToolEntry('enter_plan_mode', {
        action: 'plan_presentation',
        plan: 'Status report at plan review cadence:\n- Done:\n  - Added YTCS_DATA_DIR override in lib.rs\n- Repeated failures: none\n- Remaining:\n  - Fix .bak-pill-btn clipping',
      }),
      makeToolEntry('exit_plan_mode', {
        action: 'plan_presentation',
        plan: '## Remaining Plan\nExecution is on track! Fix .bak-pill-btn and run tests.',
      }),
    ];

    const milestones = extractPlanMilestones(entries);
    expect(milestones.map((m) => m.chipLabel)).toEqual([
      '① Kế hoạch gốc',
      '② Kiểm điểm',
      '③ Xác nhận chạy tiếp',
    ]);
    expect(milestones.map((m) => m.semanticKind)).toEqual([
      'exit_handoff',
      'enter_cadence',
      'exit_resume',
    ]);
    expect(milestones[1]!.summary).toContain('Added YTCS_DATA_DIR override');
  });

  it('classifies re-plan escalation and updated v2 plan cleanly', () => {
    const entries = [
      makeToolEntry('exit_plan_mode', {
        action: 'plan_presentation',
        plan: '## Kế hoạch v1\nUse old IPC signature',
      }),
      makeToolEntry('enter_plan_mode', {
        action: 'plan_presentation',
        plan: 'Blocked due to IPC signature conflict in CommitOcrReviewResult.\nOption A: Keep cue_count.',
      }),
      makeToolEntry('exit_plan_mode', {
        action: 'plan_presentation',
        plan: '## Kế hoạch v2\nKeep cue_count and add export_cached_srt',
      }),
    ];

    const milestones = extractPlanMilestones(entries);
    expect(milestones.map((m) => m.chipLabel)).toEqual([
      '① Kế hoạch gốc',
      '② Báo cáo vướng mắc',
      '③ Kế hoạch cập nhật',
    ]);
    expect(milestones[1]!.semanticKind).toBe('enter_replan');
    expect(milestones[2]!.semanticKind).toBe('exit_handoff');
  });

  it('includes simple EnterPlanMode alongside pending approval ExitPlanMode', () => {
    const entries = [
      makeToolEntry('EnterPlanMode', {
        action: 'other',
        description: 'Enter plan mode',
      }),
      makeToolEntry(
        'ExitPlanMode',
        {
          action: 'plan_presentation',
          plan: '## Final Plan\nReady for approval',
        },
        { status: 'pending_approval', approval_id: 'apr-1' }
      ),
    ];

    const milestones = extractPlanMilestones(entries);
    expect(milestones.map((m) => m.chipLabel)).toEqual([
      '① Bật Plan Mode',
      '② Kế hoạch',
    ]);
    expect(milestones[0]!.semanticKind).toBe('enter_simple');
    expect(milestones[1]!.semanticKind).toBe('exit_approval');
  });
});
