import { useEffect, useRef } from 'react';
import { useWorkspaceContext } from '@/shared/hooks/useWorkspaceContext';
import { useTranslation } from 'react-i18next';
import { useTerminal, type AgentCli } from '@/shared/hooks/useTerminal';
import { TerminalPanel } from '@vibe/ui/components/TerminalPanel';
import { XTermInstance } from './XTermInstance';

// Agent tabs run each vendor's official CLI with the user's own login;
// HiveKanban only hosts the terminal.
const AGENT_TAB_OPTIONS: { id: AgentCli; label: string }[] = [
  { id: 'claude', label: 'Claude Code' },
  { id: 'codex', label: 'Codex' },
  { id: 'opencode', label: 'OpenCode' },
  { id: 'cursor', label: 'Cursor Agent' },
  { id: 'gemini', label: 'Gemini CLI' },
];

interface TerminalPanelContainerProps {
  onAllTabsClosed?: () => void;
}

export function TerminalPanelContainer({
  onAllTabsClosed,
}: TerminalPanelContainerProps = {}) {
  const { t } = useTranslation('common');
  const { workspace } = useWorkspaceContext();
  const {
    getTabsForWorkspace,
    getActiveTab,
    createTab,
    closeTab,
    setActiveTab,
    clearWorkspaceTabs,
  } = useTerminal();

  const workspaceId = workspace?.id;
  const containerRef = workspace?.container_ref ?? null;
  const tabs = workspaceId ? getTabsForWorkspace(workspaceId) : [];
  const activeTab = workspaceId ? getActiveTab(workspaceId) : null;

  const autoCreatedWorkspaceRef = useRef<string | null>(null);
  const prevTabsStateRef = useRef<{
    workspaceId: string | undefined;
    count: number;
  }>({
    workspaceId,
    count: tabs.length,
  });
  const onAllTabsClosedRef = useRef(onAllTabsClosed);
  onAllTabsClosedRef.current = onAllTabsClosed;
  const prevWorkspaceIdRef = useRef<string | null>(null);

  // Clean up terminals when workspace changes
  useEffect(() => {
    if (
      prevWorkspaceIdRef.current &&
      prevWorkspaceIdRef.current !== workspaceId
    ) {
      clearWorkspaceTabs(prevWorkspaceIdRef.current);
    }
    prevWorkspaceIdRef.current = workspaceId ?? null;
  }, [workspaceId, clearWorkspaceTabs]);

  // Auto-create first tab only once per mount/workspace so closing the last tab
  // stays closed instead of respawning an infinite loop.
  useEffect(() => {
    if (
      workspaceId &&
      containerRef &&
      tabs.length === 0 &&
      autoCreatedWorkspaceRef.current !== workspaceId
    ) {
      autoCreatedWorkspaceRef.current = workspaceId;
      createTab(workspaceId, containerRef);
    }
  }, [workspaceId, containerRef, tabs.length, createTab]);

  // Notify container when the user closes (or exits) the last terminal tab
  useEffect(() => {
    const prev = prevTabsStateRef.current;
    if (
      prev.workspaceId === workspaceId &&
      prev.count > 0 &&
      tabs.length === 0
    ) {
      onAllTabsClosedRef.current?.();
    }
    prevTabsStateRef.current = { workspaceId, count: tabs.length };
  }, [workspaceId, tabs.length]);

  return (
    <TerminalPanel
      tabs={tabs.map((t) => ({ id: t.id, title: t.title }))}
      activeTabId={activeTab?.id ?? null}
      onSelectTab={(tabId) => workspaceId && setActiveTab(workspaceId, tabId)}
      onCloseTab={(tabId) => workspaceId && closeTab(workspaceId, tabId)}
      newTabOptions={[
        { id: 'shell', label: t('ui.newShellTab') },
        ...AGENT_TAB_OPTIONS,
      ]}
      onNewTab={(optionId) => {
        if (!workspaceId || !containerRef) return;
        const agent = AGENT_TAB_OPTIONS.find((o) => o.id === optionId)?.id;
        createTab(workspaceId, containerRef, undefined, agent);
      }}
      renderTab={(tabId, isActive) => (
        <XTermInstance
          key={tabId}
          tabId={tabId}
          workspaceId={workspaceId ?? ''}
          isActive={isActive}
          executionProcessId={
            tabs.find((tab) => tab.id === tabId)?.executionProcessId
          }
          agent={tabs.find((tab) => tab.id === tabId)?.agent}
          onClose={() => workspaceId && closeTab(workspaceId, tabId)}
        />
      )}
    />
  );
}
