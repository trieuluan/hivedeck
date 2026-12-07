export type PlanWorkflowStatus = 'planning' | 'awaiting_approval' | 'approved';

export interface PlanWorkflowMeta {
  enabled: boolean;
  status: PlanWorkflowStatus;
  plan_path?: string;
  approved_at?: string;
}

const VALID_STATUSES = new Set<PlanWorkflowStatus>([
  'planning',
  'awaiting_approval',
  'approved',
]);

/**
 * Safely parses `extension_metadata.plan_workflow` from an issue record.
 * Returns null unless `enabled === true`.
 */
export function getPlanWorkflowMeta(
  extensionMetadata: unknown
): PlanWorkflowMeta | null {
  if (!extensionMetadata || typeof extensionMetadata !== 'object') {
    return null;
  }
  const raw = (extensionMetadata as { plan_workflow?: unknown }).plan_workflow;
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (obj.enabled !== true) {
    return null;
  }
  const rawStatus = obj.status;
  const status: PlanWorkflowStatus =
    typeof rawStatus === 'string' &&
    VALID_STATUSES.has(rawStatus as PlanWorkflowStatus)
      ? (rawStatus as PlanWorkflowStatus)
      : 'planning';

  return {
    enabled: true,
    status,
    plan_path: typeof obj.plan_path === 'string' ? obj.plan_path : undefined,
    approved_at:
      typeof obj.approved_at === 'string' ? obj.approved_at : undefined,
  };
}

export function isPlanArtifactPath(path: string): boolean {
  const clean = path.split(/[?#]/)[0] ?? path;
  return /(^|\/)(plan|.*-plan)\.md$/i.test(clean);
}

export function isHivekanbanArtifactFilePath(path: string): boolean {
  const clean = (path.split(/[?#]/)[0] ?? path).replace(/\\/g, '/');
  return (
    isPlanArtifactPath(clean) ||
    /(^|\/)\.(?:hivekanban|hivedeck)[^/]*\/artifacts\//i.test(clean) ||
    /\$(?:HIVEKANBAN|HIVEDECK)_ARTIFACTS_DIR\b/.test(clean) ||
    /(^|\/)mockup(?:-[^/]*)?\.(?:html?|png|jpe?g|webp|svg)$/i.test(clean)
  );
}
