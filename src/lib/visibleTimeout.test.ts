import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIN_AFTER_RETURN_MS, visibleTimeout } from './visibleTimeout';

describe('visibleTimeout', () => {
  let hidden = false;
  let listeners: Set<() => void>;
  const flip = (h: boolean) => { hidden = h; for (const l of [...listeners]) l(); };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    hidden = false;
    listeners = new Set();
    vi.stubGlobal('document', {
      get hidden() { return hidden; },
      addEventListener: (_: string, l: () => void) => listeners.add(l),
      removeEventListener: (_: string, l: () => void) => listeners.delete(l),
    });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('is setTimeout while the page is visible, and lets go of its listener', () => {
    const cb = vi.fn();
    visibleTimeout(cb, 12_000);
    vi.advanceTimersByTime(11_999);
    expect(cb).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(listeners.size).toBe(0);
  });

  it('stops in the background and carries on with what was left', () => {
    const cb = vi.fn();
    visibleTimeout(cb, 12_000);
    vi.advanceTimersByTime(4_000);
    flip(true);
    vi.advanceTimersByTime(3_600_000);
    expect(cb).not.toHaveBeenCalled();
    flip(false);
    vi.advanceTimersByTime(7_999);
    expect(cb).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('gives frozen work a moment after the return', () => {
    const cb = vi.fn();
    visibleTimeout(cb, 12_000);
    vi.advanceTimersByTime(11_900);
    flip(true);
    flip(false);
    vi.advanceTimersByTime(MIN_AFTER_RETURN_MS - 1);
    expect(cb).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('started in the background: waits for the guest', () => {
    hidden = true;
    const cb = vi.fn();
    visibleTimeout(cb, 1_000);
    vi.advanceTimersByTime(60_000);
    expect(cb).not.toHaveBeenCalled();
    flip(false);
    vi.advanceTimersByTime(1_000);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('cancel stops it for good, visible or not', () => {
    const cb = vi.fn();
    const cancel = visibleTimeout(cb, 1_000);
    cancel();
    flip(true);
    flip(false);
    vi.advanceTimersByTime(10_000);
    expect(cb).not.toHaveBeenCalled();
    expect(listeners.size).toBe(0);
  });
});
