import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TodoProgressPopup } from './TodoProgressPopup';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) =>
      key === 'todoPopup.title'
        ? 'Tiến độ Task'
        : key === 'todoPopup.noTasks'
          ? 'Không có task'
          : key,
  }),
}));

afterEach(() => {
  cleanup();
});

const OPENING_TODOS = [
  { content: 'Create subtitle-source helper module', status: 'in_progress' },
  {
    content: 'Wire helper into HTML, app.js, ocr-review.js',
    status: 'pending',
  },
  { content: 'Add CSS styles and 390px responsive rules', status: 'pending' },
  { content: 'Update and add UI unit tests', status: 'pending' },
  {
    content: 'Verify tests, diff, and 1440/390 screenshots',
    status: 'pending',
  },
];

describe('TodoProgressPopup', () => {
  it('renders a disabled icon button when todos are empty', () => {
    render(<TodoProgressPopup todos={[]} />);
    const btn = screen.getByRole('button', { name: 'Tiến độ Task' });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByTestId('todo-popup-trigger')).toBeNull();
  });

  it('renders Hive Amber chip, segmented active rail at 0/5, MiniHexBeacon, and Workbench action without blue-500', () => {
    const onOpenWorkbench = vi.fn();
    render(
      <TodoProgressPopup
        todos={OPENING_TODOS}
        onOpenWorkbench={onOpenWorkbench}
      />
    );

    const trigger = screen.getByTestId('todo-popup-trigger');
    expect(trigger.textContent).toContain('0/5');

    fireEvent.click(trigger);

    const rail = screen.getByTestId('todo-segmented-rail');
    const segments = rail.querySelectorAll('span');
    expect(segments.length).toBe(5);
    expect(segments[0]?.className).toContain('hd-todo-seg-active');
    expect(segments[1]?.className).not.toContain('hd-todo-seg-active');

    expect(screen.getByTestId('todo-mini-hex-beacon')).toBeTruthy();
    expect(screen.getByText('đang chạy')).toBeTruthy();
    expect(document.body.innerHTML).not.toContain('blue-500');

    fireEvent.click(screen.getByRole('button', { name: 'Workbench →' }));
    expect(onOpenWorkbench).toHaveBeenCalledTimes(1);
  });

  it('switches trigger and header progress ring to success at 5/5 completed', () => {
    const doneTodos = OPENING_TODOS.map((item) => ({
      ...item,
      status: 'completed',
    }));
    render(<TodoProgressPopup todos={doneTodos} open />);

    const trigger = screen.getByTestId('todo-popup-trigger');
    expect(trigger.textContent).toContain('5/5');
    expect(trigger.className).toContain('text-success');
    expect(screen.getByTestId('todo-header-ring-done')).toBeTruthy();
  });
});
