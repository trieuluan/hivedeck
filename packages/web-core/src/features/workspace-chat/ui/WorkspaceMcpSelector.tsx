import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckIcon,
  LockIcon,
  MagnifyingGlassIcon,
  PlugsIcon,
} from '@phosphor-icons/react';
import type { McpInjectionMode } from 'shared/types';
import { Tooltip } from '@vibe/ui/components/Tooltip';
import { handleApiResponse } from '@/shared/lib/api';

interface WorkspaceMcpItem {
  name: string;
  summary: string;
  injection_mode: McpInjectionMode;
  selected: boolean;
  is_project_scoped?: boolean;
}

interface WorkspaceSkillItem {
  name: string;
  plugin_name: string;
  injection_mode: McpInjectionMode;
  selected: boolean;
  is_project_scoped?: boolean;
}

interface WorkspaceMcpResponse {
  items: WorkspaceMcpItem[];
}

interface WorkspaceSkillResponse {
  items: WorkspaceSkillItem[];
}

type FilterTab = 'all' | 'mcp' | 'skill';

function SelectableItemRow({
  name,
  subtitle,
  selected,
  disabled,
  onToggle,
}: {
  name: string;
  subtitle?: string;
  selected: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onToggle}
      className={`w-full flex items-start gap-2 rounded border px-2.5 py-2 text-left transition-colors ${
        selected
          ? 'border-brand/60 bg-brand/10 text-normal'
          : 'border-border bg-secondary/20 text-low hover:border-border/80 hover:text-normal'
      }`}
    >
      <span
        className={`mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border ${
          selected
            ? 'border-brand bg-brand text-black'
            : 'border-border bg-panel'
        }`}
      >
        {selected && <CheckIcon weight="bold" className="h-2.5 w-2.5" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="font-medium text-normal truncate">{name}</div>
        {subtitle && (
          <div className="truncate text-[11px] text-low">{subtitle}</div>
        )}
      </div>
    </button>
  );
}

export function WorkspaceMcpSelector({
  workspaceId,
  isRunning,
}: {
  workspaceId: string;
  isRunning: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<WorkspaceMcpItem[]>([]);
  const [skillItems, setSkillItems] = useState<WorkspaceSkillItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<FilterTab>('all');
  const [query, setQuery] = useState('');
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; right: number }>({
    top: 0,
    right: 0,
  });

  const load = useCallback(async () => {
    try {
      const [mcpResp, skillResp] = await Promise.all([
        fetch(`/api/workspaces/${workspaceId}/mcp`),
        fetch(`/api/workspaces/${workspaceId}/skills`),
      ]);
      const mcpData = await handleApiResponse<WorkspaceMcpResponse>(mcpResp);
      setItems(mcpData.items ?? []);
      if (skillResp.ok) {
        const skillData =
          await handleApiResponse<WorkspaceSkillResponse>(skillResp);
        setSkillItems(skillData.items ?? []);
      }
    } catch {
      // Non-fatal: keep existing state if workspace MCP endpoint fails
    }
  }, [workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!open) return;
    void load();
    const updatePosition = () => {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (!rect) return;
      setCoords({
        top: rect.top - 8,
        right: window.innerWidth - rect.right,
      });
    };
    updatePosition();
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        buttonRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('resize', updatePosition);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('resize', updatePosition);
    };
  }, [open, load]);

  const alwaysMcps = useMemo(
    () => items.filter((i) => i.injection_mode === 'always'),
    [items]
  );
  const alwaysSkills = useMemo(
    () => skillItems.filter((s) => s.injection_mode === 'always'),
    [skillItems]
  );
  const onDemandItems = useMemo(
    () => items.filter((i) => i.injection_mode === 'on_demand'),
    [items]
  );
  const onDemandSkills = useMemo(
    () => skillItems.filter((s) => s.injection_mode === 'on_demand'),
    [skillItems]
  );

  const normalizedQuery = query.trim().toLowerCase();
  const showMcp = tab === 'all' || tab === 'mcp';
  const showSkill = tab === 'all' || tab === 'skill';

  const filteredAlways = useMemo(() => {
    const combined = [
      ...(showMcp
        ? alwaysMcps.map((m) => ({
            key: `mcp:${m.name}`,
            name: m.name,
            kind: 'mcp' as const,
            isProjectScoped: Boolean(m.is_project_scoped),
          }))
        : []),
      ...(showSkill
        ? alwaysSkills.map((s) => ({
            key: `skill:${s.name}`,
            name: s.name,
            kind: 'skill' as const,
            isProjectScoped: Boolean(s.is_project_scoped),
          }))
        : []),
    ];
    if (!normalizedQuery) return combined;
    return combined.filter((entry) =>
      entry.name.toLowerCase().includes(normalizedQuery)
    );
  }, [alwaysMcps, alwaysSkills, showMcp, showSkill, normalizedQuery]);

  const filteredOnDemandMcps = useMemo(() => {
    if (!showMcp) return [];
    if (!normalizedQuery) return onDemandItems;
    return onDemandItems.filter(
      (i) =>
        i.name.toLowerCase().includes(normalizedQuery) ||
        i.summary.toLowerCase().includes(normalizedQuery)
    );
  }, [onDemandItems, showMcp, normalizedQuery]);

  const filteredOnDemandSkills = useMemo(() => {
    if (!showSkill) return [];
    if (!normalizedQuery) return onDemandSkills;
    return onDemandSkills.filter(
      (s) =>
        s.name.toLowerCase().includes(normalizedQuery) ||
        s.plugin_name.toLowerCase().includes(normalizedQuery)
    );
  }, [onDemandSkills, showSkill, normalizedQuery]);

  const alwaysCount = alwaysMcps.length + alwaysSkills.length;
  const activeOnDemandCount =
    onDemandItems.filter((i) => i.selected).length +
    onDemandSkills.filter((s) => s.selected).length;

  if (items.length === 0 && skillItems.length === 0) return null;

  const toggleOnDemandSkill = async (name: string) => {
    if (saving) return;
    const nextSelected = onDemandSkills
      .filter((s) => (s.name === name ? !s.selected : s.selected))
      .map((s) => s.name);

    setSkillItems((prev) =>
      prev.map((s) => (s.name === name ? { ...s, selected: !s.selected } : s))
    );
    setSaving(true);
    try {
      const resp = await fetch(`/api/workspaces/${workspaceId}/skills`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ selected: nextSelected }),
      });
      await handleApiResponse<string[]>(resp);
    } catch {
      await load();
    } finally {
      setSaving(false);
    }
  };

  const toggleOnDemand = async (name: string) => {
    if (saving) return;
    const nextSelected = onDemandItems
      .filter((i) => (i.name === name ? !i.selected : i.selected))
      .map((i) => i.name);

    setItems((prev) =>
      prev.map((i) => (i.name === name ? { ...i, selected: !i.selected } : i))
    );
    setSaving(true);
    try {
      const resp = await fetch(`/api/workspaces/${workspaceId}/mcp`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ selected: nextSelected }),
      });
      await handleApiResponse<string[]>(resp);
    } catch {
      await load();
    } finally {
      setSaving(false);
    }
  };

  const hasAnyFilteredResults =
    filteredAlways.length > 0 ||
    filteredOnDemandMcps.length > 0 ||
    filteredOnDemandSkills.length > 0;

  const tooltipText = `MCP & Skills cho card này (${alwaysCount} luôn bật · ${activeOnDemandCount} chọn thêm)`;

  return (
    <>
      <Tooltip content={tooltipText} side="top">
        <button
          ref={buttonRef}
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium border transition-colors ${
            activeOnDemandCount > 0
              ? 'border-brand/40 bg-brand/10 text-brand hover:bg-brand/20'
              : 'border-border bg-secondary/60 text-low hover:text-normal'
          }`}
        >
          <PlugsIcon className="h-3.5 w-3.5 shrink-0" />
          <span>MCP</span>
          {activeOnDemandCount > 0 && (
            <span className="shrink-0 rounded-full bg-brand/20 px-1 text-[10px] leading-tight">
              +{activeOnDemandCount}
            </span>
          )}
        </button>
      </Tooltip>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            style={{
              top: coords.top,
              right: coords.right,
              height: Math.min(440, Math.max(240, coords.top - 16)),
            }}
            className="fixed z-50 flex w-80 -translate-y-full flex-col overflow-hidden rounded-md border border-border bg-panel shadow-xl text-xs"
          >
            <div className="shrink-0 space-y-2 border-b border-border/60 bg-secondary/30 p-2.5">
              <div className="relative">
                <MagnifyingGlassIcon className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-low" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Tìm MCP hoặc Skill..."
                  className="w-full rounded border border-border bg-panel py-1.5 pl-8 pr-2.5 text-xs text-normal placeholder:text-low focus:border-brand focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex rounded border border-border bg-panel p-0.5">
                  {(
                    [
                      ['all', 'Tất cả'],
                      ['mcp', 'MCP'],
                      ['skill', 'Skills'],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setTab(value)}
                      className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        tab === value
                          ? 'bg-secondary text-normal'
                          : 'text-low hover:text-normal'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] text-low tabular-nums">
                  {alwaysCount} luôn bật · {activeOnDemandCount} chọn thêm
                </span>
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
              {filteredAlways.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium uppercase tracking-wide text-low">
                      Always active
                    </span>
                    <span className="text-[11px] text-low">Tự động nạp</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {filteredAlways.map((item) => (
                      <span
                        key={item.key}
                        className="inline-flex items-center gap-1.5 rounded border border-border bg-secondary/60 px-2 py-0.5 text-normal"
                      >
                        <LockIcon className="h-3 w-3 shrink-0 text-low" />
                        <span className="font-medium">{item.name}</span>
                        <span
                          className={`rounded border px-1 py-px text-[10px] font-medium ${
                            item.kind === 'skill'
                              ? 'border-sky-500/30 bg-sky-500/10 text-sky-400'
                              : 'border-brand/30 bg-brand/10 text-brand'
                          }`}
                        >
                          {item.kind === 'skill' ? 'Skill' : 'MCP'} ·{' '}
                          {item.isProjectScoped ? 'Project' : 'Global'}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {showMcp &&
                (filteredOnDemandMcps.length > 0 || !normalizedQuery) && (
                  <div
                    className={`space-y-1.5 ${
                      filteredAlways.length > 0
                        ? 'border-t border-border/60 pt-2'
                        : ''
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium uppercase tracking-wide text-low">
                        On-demand MCP cho card này
                      </span>
                      {onDemandItems.length > 0 && (
                        <span className="text-[11px] text-low tabular-nums">
                          {onDemandItems.filter((i) => i.selected).length}/
                          {onDemandItems.length}
                        </span>
                      )}
                    </div>
                    {filteredOnDemandMcps.length === 0 ? (
                      <p className="text-low">
                        Chưa có MCP nào ở chế độ On-demand. Chỉnh trong Settings
                        → Plugins.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {filteredOnDemandMcps.map((item) => (
                          <SelectableItemRow
                            key={item.name}
                            name={item.name}
                            subtitle={item.summary}
                            selected={item.selected}
                            disabled={saving}
                            onToggle={() => void toggleOnDemand(item.name)}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}

              {filteredOnDemandSkills.length > 0 && (
                <div className="space-y-1.5 border-t border-border/60 pt-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium uppercase tracking-wide text-low">
                      On-demand Skills cho card này
                    </span>
                    <span className="text-[11px] text-low tabular-nums">
                      {onDemandSkills.filter((s) => s.selected).length}/
                      {onDemandSkills.length}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {filteredOnDemandSkills.map((skill) => (
                      <SelectableItemRow
                        key={skill.name}
                        name={skill.name}
                        subtitle={skill.plugin_name}
                        selected={skill.selected}
                        disabled={saving}
                        onToggle={() => void toggleOnDemandSkill(skill.name)}
                      />
                    ))}
                  </div>
                </div>
              )}

              {!hasAnyFilteredResults && normalizedQuery && (
                <p className="py-4 text-center text-low">
                  Không tìm thấy MCP hoặc Skill phù hợp.
                </p>
              )}
            </div>

            {isRunning &&
              (onDemandItems.length > 0 || onDemandSkills.length > 0) && (
                <p className="shrink-0 border-t border-border/60 bg-secondary/20 px-3 py-2 text-[11px] text-low">
                  Thay đổi MCP/Skill sẽ áp dụng ở lượt chạy tiếp theo.
                </p>
              )}
          </div>,
          document.body
        )}
    </>
  );
}
