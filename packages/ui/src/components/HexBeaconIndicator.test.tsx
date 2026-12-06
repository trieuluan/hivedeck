import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HexBeaconIndicator } from './HexBeaconIndicator';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('HexBeaconIndicator', () => {
  it('stays idle on initial mount even with existing heartbeat count', () => {
    render(<HexBeaconIndicator heartbeatCount={3} />);
    const el = screen.getByTestId('hex-beacon-indicator');
    expect(el.getAttribute('data-pinging')).toBe('false');
    expect(el.getAttribute('data-stale')).toBe('false');
    expect(el.className).not.toContain('is-ping');
  });

  it('pulses is-ping for 700ms when heartbeatCount increments', () => {
    vi.useFakeTimers();
    const { rerender } = render(<HexBeaconIndicator heartbeatCount={1} />);
    const el = screen.getByTestId('hex-beacon-indicator');
    expect(el.getAttribute('data-pinging')).toBe('false');

    rerender(<HexBeaconIndicator heartbeatCount={2} />);
    expect(el.getAttribute('data-pinging')).toBe('true');
    expect(el.className).toContain('is-ping');

    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(el.getAttribute('data-pinging')).toBe('false');
    expect(el.className).not.toContain('is-ping');
  });

  it('reflects stale state without triggering a ping', () => {
    render(<HexBeaconIndicator heartbeatCount={0} stale />);
    const el = screen.getByTestId('hex-beacon-indicator');
    expect(el.getAttribute('data-stale')).toBe('true');
    expect(el.className).toContain('is-stale');
    expect(el.getAttribute('data-pinging')).toBe('false');
  });
});
