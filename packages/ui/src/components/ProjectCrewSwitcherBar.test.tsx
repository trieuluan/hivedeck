import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ProjectCrewSwitcherBar } from './ProjectCrewSwitcherBar';

describe('ProjectCrewSwitcherBar', () => {
  it('renders Board button, Captain pill, and Crew pills with click handlers', () => {
    const onBackToBoard = vi.fn();
    const onSelectCaptain = vi.fn();
    const onSelectCrew = vi.fn();

    render(
      <ProjectCrewSwitcherBar
        projectName="bot-trading"
        onBackToBoard={onBackToBoard}
        captain={{ workspaceId: 'cap-1', state: 'running', isActive: true }}
        onSelectCaptain={onSelectCaptain}
        crews={[
          {
            id: 'ws-1',
            label: 'BOTT-115',
            title: 'Bổ sung plan.md',
            isActive: false,
            isRunning: false,
            needsAttention: true,
            attentionLabel: 'Chờ duyệt',
          },
          {
            id: 'ws-2',
            label: 'BOTT-118',
            title: 'Fix WS reconnect',
            isActive: false,
            isRunning: true,
            needsAttention: false,
          },
        ]}
        onSelectCrew={onSelectCrew}
      />
    );

    const boardBtn = screen.getByRole('button', { name: /Board/i });
    fireEvent.click(boardBtn);
    expect(onBackToBoard).toHaveBeenCalledTimes(1);

    const captainBtn = screen.getByRole('button', { name: /Thuyền trưởng/i });
    expect(captainBtn.getAttribute('aria-current')).toBe('page');
    fireEvent.click(captainBtn);
    expect(onSelectCaptain).toHaveBeenCalledTimes(1);

    const crewBtn = screen.getByRole('button', { name: /BOTT-115/i });
    fireEvent.click(crewBtn);
    expect(onSelectCrew).toHaveBeenCalledWith('ws-1');
  });

  it('shows overflow trigger when crews exceed maxVisibleCrews', () => {
    const crews = Array.from({ length: 7 }, (_, i) => ({
      id: `ws-${i}`,
      label: `BOTT-${i + 1}`,
      title: `Task ${i + 1}`,
      isActive: false,
      isRunning: false,
      needsAttention: false,
    }));

    render(
      <ProjectCrewSwitcherBar
        projectName="bot-trading"
        onBackToBoard={vi.fn()}
        captain={{ workspaceId: 'cap-1', state: 'watching', isActive: false }}
        onSelectCaptain={vi.fn()}
        crews={crews}
        onSelectCrew={vi.fn()}
        maxVisibleCrews={5}
      />
    );

    expect(
      screen.getByRole('button', { name: /Xem thêm 2 crew/i })
    ).toBeTruthy();
    expect(screen.queryByText('BOTT-6')).toBeNull();
  });
});
