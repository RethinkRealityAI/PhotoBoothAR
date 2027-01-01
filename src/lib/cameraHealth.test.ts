import { describe, expect, it } from 'vitest';
import {
  cameraHealthVerdict, canAskAgain, deniedReopenDelayMs, reopenNeedsTap, muteClockAfterTick, DENIED_REOPEN_DELAYS_MS, tickIsTrustworthy, MAX_REACQUIRES_IN_A_ROW, MUTE_GRACE_MS,
  MUTE_REPEAT_GRACE_MS, MUTE_REPEAT_WINDOW_MS,
  MAX_RESUMES_PER_STREAM, shouldResumePaused,
  REACQUIRE_MIN_GAP_MS, STALL_PLAY_MS, STALL_REACQUIRE_MS, FRESH_STALL_REACQUIRE_MS, FRESH_STALL_REATTACH_MS, FRESH_STREAM_MS,
  type CameraHealthSample,
} from './cameraHealth';

const healthy: CameraHealthSample = {
  visible: true, track: 'live', mutedForMs: 0, frameStalledMs: 0, pictureStarted: true,
  sinceReacquireMs: Number.POSITIVE_INFINITY, reacquiresInARow: 0,
};
const v = (p: Partial<CameraHealthSample>) => cameraHealthVerdict({ ...healthy, ...p });

describe('cameraHealthVerdict', () => {
  it('a live camera with fresh frames is ok', () => {
    expect(v({})).toEqual({ action: 'ok' });
  });

  it('never re-opens while the page is hidden, whatever the camera is doing', () => {
    expect(v({ visible: false, track: 'ended' }).action).toBe('wait');
    expect(v({ visible: false, mutedForMs: 60_000 }).action).toBe('wait');
    expect(v({ visible: false, frameStalledMs: 60_000 }).action).toBe('wait');
  });

  it('an ended or missing track is re-opened once the guest is back', () => {
    expect(v({ track: 'ended' })).toEqual({ action: 'reacquire', reason: 'ended' });
    expect(v({ track: null })).toEqual({ action: 'reacquire', reason: 'ended' });
  });

  it('a mute the OS hands back is waited out; one that sticks is re-opened', () => {
    expect(v({ mutedForMs: MUTE_GRACE_MS - 1, frameStalledMs: 60_000 }).action).toBe('wait');
    expect(v({ mutedForMs: MUTE_GRACE_MS })).toEqual({ action: 'reacquire', reason: 'muted' });
  });

  it('a frozen picture is nudged with play() first, then re-opened', () => {
    expect(v({ frameStalledMs: STALL_PLAY_MS - 1 }).action).toBe('ok');
    expect(v({ frameStalledMs: STALL_PLAY_MS }).action).toBe('play');
    expect(v({ frameStalledMs: STALL_REACQUIRE_MS })).toEqual({ action: 'reacquire', reason: 'stalled' });
  });

  it('before the first picture: a stuck mute or ended track is re-opened, a stall is startup', () => {
    // iOS Safari muted a fresh camera 0.3 s after it opened; the picture never
    // got its metadata, and the booth stayed dark for 10 minutes (2026-11-30).
    expect(v({ pictureStarted: false, mutedForMs: MUTE_GRACE_MS })).toEqual({ action: 'reacquire', reason: 'muted' });
    expect(v({ pictureStarted: false, track: 'ended' })).toEqual({ action: 'reacquire', reason: 'ended' });
    expect(v({ pictureStarted: false, mutedForMs: MUTE_GRACE_MS - 1 }).action).toBe('wait');
    expect(v({ pictureStarted: false, frameStalledMs: 60_000 }).action).toBe('wait');
  });

  it('re-opens are spaced out and stop after a run of failures', () => {
    expect(v({ track: 'ended', sinceReacquireMs: REACQUIRE_MIN_GAP_MS - 1 }).action).toBe('wait');
    expect(v({ track: 'ended', sinceReacquireMs: REACQUIRE_MIN_GAP_MS }).action).toBe('reacquire');
    expect(v({ track: 'ended', reacquiresInARow: MAX_REACQUIRES_IN_A_ROW }).action).toBe('give-up');
  });
});

describe('tickIsTrustworthy', () => {
  it('a late watchdog tick (long task) is not trusted', () => {
    expect(tickIsTrustworthy(1000, 1000)).toBe(true);
    expect(tickIsTrustworthy(2000, 1000)).toBe(true);
    expect(tickIsTrustworthy(2001, 1000)).toBe(false);
  });
});

describe('fresh-stream freeze (Samsung flip, Dec 4 2026)', () => {
  it('re-opens a just-opened camera that showed frames and then froze for 1.5 s', () => {
    expect(v({ frameStalledMs: FRESH_STALL_REACQUIRE_MS, streamAgeMs: 3_000, sawFrame: true }))
      .toEqual({ action: 'reacquire', reason: 'stalled' });
  });
  it('keeps the normal 4 s limit once the stream is old', () => {
    expect(v({ frameStalledMs: FRESH_STALL_REACQUIRE_MS, streamAgeMs: FRESH_STREAM_MS, sawFrame: true }).action).toBe('play');
  });
  it('never takes the fast path before the first frame', () => {
    expect(v({ frameStalledMs: FRESH_STALL_REACQUIRE_MS, streamAgeMs: 3_000, sawFrame: false }).action).toBe('play');
  });
  it('only for the first re-open in a row, so a slow phone cannot be rushed to give-up', () => {
    expect(v({
      frameStalledMs: FRESH_STALL_REACQUIRE_MS, streamAgeMs: 3_000, sawFrame: true,
      reacquiresInARow: 1, sinceReacquireMs: 9_000,
    }).action).toBe('play');
  });
  it('an unknown age behaves exactly as before', () => {
    expect(v({ frameStalledMs: FRESH_STALL_REACQUIRE_MS, sawFrame: true }).action).toBe('play');
  });
});

describe('re-attach before the re-open (Samsung flip, Dec 13 2026)', () => {
  const fresh = { streamAgeMs: 3_000, sawFrame: true };
  it('a fresh stream frozen for 0.8 s is put on the <video> again, once', () => {
    expect(v({ ...fresh, frameStalledMs: FRESH_STALL_REATTACH_MS - 1 }).action).toBe('ok');
    expect(v({ ...fresh, frameStalledMs: FRESH_STALL_REATTACH_MS })).toEqual({ action: 'reattach' });
    expect(v({ ...fresh, frameStalledMs: FRESH_STALL_REATTACH_MS, reattachTried: true }).action).toBe('ok');
  });
  it('the re-open still follows at 1.5 s when that did not help', () => {
    expect(v({ ...fresh, frameStalledMs: FRESH_STALL_REACQUIRE_MS, reattachTried: true }))
      .toEqual({ action: 'reacquire', reason: 'stalled' });
  });
  it('never on an old stream, before the first frame, while muted, or with a re-open pending', () => {
    expect(v({ frameStalledMs: FRESH_STALL_REATTACH_MS, streamAgeMs: FRESH_STREAM_MS, sawFrame: true }).action).toBe('ok');
    expect(v({ frameStalledMs: FRESH_STALL_REATTACH_MS, streamAgeMs: 3_000, sawFrame: false }).action).toBe('ok');
    expect(v({ ...fresh, frameStalledMs: FRESH_STALL_REATTACH_MS, mutedForMs: 900 }).action).toBe('wait');
    expect(v({ ...fresh, frameStalledMs: FRESH_STALL_REATTACH_MS, reacquiresInARow: 1 }).action).toBe('ok');
    expect(v({ ...fresh, frameStalledMs: FRESH_STALL_REATTACH_MS, pictureStarted: false }).action).toBe('wait');
  });
});

describe('muteClockAfterTick (iOS return, Dec 5 2026 triage)', () => {
  const on = { visible: true, onTime: true };
  it('not muted stays not muted', () => {
    expect(muteClockAfterTick(0, 50_000, on)).toBe(0);
    expect(muteClockAfterTick(0, 50_000, { visible: false, onTime: false })).toBe(0);
  });
  it('a mute seen on visible, on-time ticks keeps its start', () => {
    expect(muteClockAfterTick(1_000, 3_000, on)).toBe(1_000);
  });
  it('hidden time and a late tick restart the clock', () => {
    expect(muteClockAfterTick(1_000, 60_000, { visible: false, onTime: true })).toBe(60_000);
    expect(muteClockAfterTick(1_000, 60_000, { visible: true, onTime: false })).toBe(60_000);
  });
  it('the first tick after a return waits for iOS to unmute instead of re-opening', () => {
    // Muted at 10 s, page hidden, intervals paused; the first tick back runs at 70 s, late.
    const since = muteClockAfterTick(10_000, 70_000, { visible: true, onTime: false });
    expect(v({ mutedForMs: Math.max(1, 70_000 - since) }).action).toBe('wait');
    // Still muted 2.5 s after the return: re-opened as before.
    expect(v({ mutedForMs: 72_500 - since })).toEqual({ action: 'reacquire', reason: 'muted' });
  });
});

describe('a mute that follows a mute re-open (iPhone, Dec 11 2026 triage)', () => {
  // Every re-open was muted again ~0.35 s later; left alone, iOS unmuted the
  // camera by itself within 1.4-4.2 s.
  const afterMuteReopen = { lastReacquireReason: 'muted' as const, sinceReacquireMs: 400, reacquiresInARow: 1 };
  it('waits the longer grace instead of re-opening again at 2.5 s', () => {
    expect(v({ ...afterMuteReopen, mutedForMs: 4_600, sinceReacquireMs: 5_000 }).action).toBe('wait');
    expect(v({ ...afterMuteReopen, mutedForMs: MUTE_REPEAT_GRACE_MS - 1, sinceReacquireMs: 8_000 }).action).toBe('wait');
  });
  it('still re-opens a camera that stays muted past the longer grace', () => {
    expect(v({ ...afterMuteReopen, mutedForMs: MUTE_REPEAT_GRACE_MS, sinceReacquireMs: 8_400 }))
      .toEqual({ action: 'reacquire', reason: 'muted' });
  });
  it('holds even when a brief healthy moment already reset the re-open count', () => {
    expect(v({ ...afterMuteReopen, reacquiresInARow: 0, mutedForMs: 5_000, sinceReacquireMs: 5_400 }).action).toBe('wait');
  });
  it('still gives up after the usual number of failed re-opens', () => {
    expect(v({ ...afterMuteReopen, reacquiresInARow: MAX_REACQUIRES_IN_A_ROW, mutedForMs: MUTE_REPEAT_GRACE_MS, sinceReacquireMs: 9_000 }))
      .toEqual({ action: 'give-up', reason: 'muted' });
  });
  it('keeps the normal grace after other re-opens and once the window has passed', () => {
    expect(v({ lastReacquireReason: 'stalled', sinceReacquireMs: 6_000, reacquiresInARow: 1, mutedForMs: MUTE_GRACE_MS }))
      .toEqual({ action: 'reacquire', reason: 'muted' });
    expect(v({ lastReacquireReason: 'muted', sinceReacquireMs: MUTE_REPEAT_WINDOW_MS, mutedForMs: MUTE_GRACE_MS }))
      .toEqual({ action: 'reacquire', reason: 'muted' });
  });
});

describe('deniedReopenDelayMs', () => {
  it('retries a refused re-open once, then hands over to the guest within a second', () => {
    const at = (retriesSoFar: number) => deniedReopenDelayMs('NotAllowedError', { grantedThisPage: true, retriesSoFar });
    expect(DENIED_REOPEN_DELAYS_MS).toHaveLength(1);
    expect(at(0)).toBe(DENIED_REOPEN_DELAYS_MS[0]);
    expect(at(0)!).toBeLessThanOrEqual(1_000);
    expect(at(1)).toBeNull();
  });

  it('never re-asks a guest whose camera has not opened on this page (a real refusal)', () => {
    expect(deniedReopenDelayMs('NotAllowedError', { grantedThisPage: false, retriesSoFar: 0 })).toBeNull();
  });

  it('only retries a permission refusal, not other camera failures', () => {
    for (const f of ['NotReadableError', 'NotFoundError', 'OverconstrainedError', 'webview', 'unknown']) {
      expect(deniedReopenDelayMs(f, { grantedThisPage: true, retriesSoFar: 0 })).toBeNull();
    }
  });
});

describe('reopenNeedsTap', () => {
  it('asks for a tap when a camera that had opened on this page is refused', () => {
    expect(reopenNeedsTap('NotAllowedError', { grantedThisPage: true, tapRefused: false })).toBe(true);
  });

  it('shows the permission steps once the tap itself was refused', () => {
    expect(reopenNeedsTap('NotAllowedError', { grantedThisPage: true, tapRefused: true })).toBe(false);
  });

  it('shows the permission steps to a guest who refused the first ask', () => {
    expect(reopenNeedsTap('NotAllowedError', { grantedThisPage: false, tapRefused: false })).toBe(false);
  });

  it('leaves every other camera failure to its own screen', () => {
    for (const f of ['NotReadableError', 'NotFoundError', 'OverconstrainedError', 'webview', 'unknown']) {
      expect(reopenNeedsTap(f, { grantedThisPage: true, tapRefused: false })).toBe(false);
    }
  });
});

describe('canAskAgain', () => {
  it('offers the question again to a guest who refused the first ask', () => {
    expect(canAskAgain('NotAllowedError', { grantedThisPage: false, tapRefused: false })).toBe(true);
  });

  it('gives way to the settings steps once the tap was refused too', () => {
    expect(canAskAgain('NotAllowedError', { grantedThisPage: false, tapRefused: true })).toBe(false);
  });

  it('never overlaps with the paused-camera screen', () => {
    for (const grantedThisPage of [true, false]) {
      for (const tapRefused of [true, false]) {
        const s = { grantedThisPage, tapRefused };
        expect(canAskAgain('NotAllowedError', s) && reopenNeedsTap('NotAllowedError', s)).toBe(false);
      }
    }
  });

  it('leaves every other camera failure to its own screen', () => {
    for (const f of ['NotReadableError', 'NotFoundError', 'OverconstrainedError', 'webview', 'unknown']) {
      expect(canAskAgain(f, { grantedThisPage: false, tapRefused: false })).toBe(false);
    }
  });
});

describe('shouldResumePaused', () => {
  const paused = { visible: true, trackLive: true, sameStream: true, resumesSoFar: 0 };

  it('plays again when the browser pauses a live camera in front of the guest', () => {
    expect(shouldResumePaused(paused)).toBe(true);
  });

  it('leaves a hidden page, an ended camera and a released stream alone', () => {
    expect(shouldResumePaused({ ...paused, visible: false })).toBe(false);
    expect(shouldResumePaused({ ...paused, trackLive: false })).toBe(false);
    expect(shouldResumePaused({ ...paused, sameStream: false })).toBe(false);
  });

  it('never wrestles with a browser that keeps pausing it', () => {
    expect(shouldResumePaused({ ...paused, resumesSoFar: MAX_RESUMES_PER_STREAM - 1 })).toBe(true);
    expect(shouldResumePaused({ ...paused, resumesSoFar: MAX_RESUMES_PER_STREAM })).toBe(false);
  });
});
