import { describe, expect, it } from 'vitest';
import {
  buildZoomStops,
  computeFitScale,
  getNextZoomStop,
} from './InteractiveImageViewer';

describe('InteractiveImageViewer zoom math', () => {
  it('computes realistic fitScale for high-res Retina screenshots', () => {
    const fit = computeFitScale(2880, 1800, 720, 480);
    expect(fit).toBeCloseTo((720 - 32) / 2880, 3);
    expect(Math.round(fit * 100)).toBe(24);
  });

  it('steps smoothly upward and downward from current fitScale without jumping straight to 125%', () => {
    const fit = computeFitScale(2880, 1800, 720, 480); // ~0.238
    const stops = buildZoomStops(fit);
    expect(stops[0]).toBeCloseTo(fit, 3);

    const next1 = getNextZoomStop(fit, fit, 1);
    expect(next1).toBe(0.33);

    const next2 = getNextZoomStop(next1, fit, 1);
    expect(next2).toBe(0.5);

    const back = getNextZoomStop(next1, fit, -1);
    expect(back).toBeCloseTo(fit, 3);
  });
});
