import { afterEach, describe, expect, it, vi } from 'vitest';
import { BOOTH_MIC_CONSTRAINTS, applyExposureTuning, getCameraStream } from './camera';

/** A stand-in MediaStream: just the track bookkeeping getCameraStream touches. */
function fakeStream(audio: boolean) {
  const mk = (kind: string) => ({ kind, stopped: false, stop() { this.stopped = true; } });
  const tracks = [mk('video'), ...(audio ? [mk('audio')] : [])];
  return {
    tracks,
    getAudioTracks: () => tracks.filter((t) => t.kind === 'audio'),
    getVideoTracks: () => tracks.filter((t) => t.kind === 'video'),
    removeTrack: (t: unknown) => { tracks.splice(tracks.indexOf(t as (typeof tracks)[number]), 1); },
    addTrack: (t: unknown) => { tracks.push(t as (typeof tracks)[number]); },
  };
}
const named = (name: string) => Object.assign(new Error(name), { name });

function stubGum(impl: (c: MediaStreamConstraints) => unknown) {
  const calls: MediaStreamConstraints[] = [];
  const getUserMedia = vi.fn(async (c: MediaStreamConstraints) => { calls.push(c); return impl(c); });
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('getCameraStream primeMic', () => {
  it('asks for camera and microphone in ONE request, then releases the microphone', async () => {
    let granted: ReturnType<typeof fakeStream> | null = null;
    const calls = stubGum((c) => (granted = fakeStream(c.audio !== false)));
    const s = await getCameraStream({ primeMic: true });
    expect(calls).toHaveLength(1);
    expect(calls[0].audio).toEqual(BOOTH_MIC_CONSTRAINTS);
    expect(s.getAudioTracks()).toHaveLength(0);
    expect(s.getVideoTracks()).toHaveLength(1);
    expect(granted).not.toBeNull();
  });

  it('stops the primed microphone track (no live mic in photo mode)', async () => {
    let mic: { stopped: boolean } | null = null;
    stubGum((c) => {
      const f = fakeStream(c.audio !== false);
      if (c.audio !== false) mic = f.tracks[1];
      return f;
    });
    await getCameraStream({ primeMic: true });
    expect(mic).not.toBeNull();
    expect(mic!.stopped).toBe(true);
  });

  it('keepPrimedMic leaves the granted microphone live on the stream (one open, nothing released)', async () => {
    let mic: { stopped: boolean } | null = null;
    const calls = stubGum((c) => {
      const f = fakeStream(c.audio !== false);
      if (c.audio !== false) mic = f.tracks[1];
      return f;
    });
    const s = await getCameraStream({ primeMic: true, keepPrimedMic: true });
    expect(calls).toHaveLength(1);
    expect(s.getAudioTracks()).toHaveLength(1);
    expect(mic!.stopped).toBe(false);
  });

  it('a refused microphone never costs the camera: same picture request again, without sound', async () => {
    const calls = stubGum((c) => {
      if (c.audio !== false) throw named('NotAllowedError');
      return fakeStream(false);
    });
    const s = await getCameraStream({ primeMic: true });
    expect(calls).toHaveLength(2);
    expect(calls[1].audio).toBe(false);
    expect(calls[1].video).toEqual(calls[0].video);
    expect(s.getVideoTracks()).toHaveLength(1);
  });

  it('an unmet picture constraint moves to the next tier and still asks for the microphone', async () => {
    let n = 0;
    const calls = stubGum((c) => {
      n += 1;
      if (n === 1) throw named('OverconstrainedError');
      return fakeStream(c.audio !== false);
    });
    await getCameraStream({ primeMic: true });
    expect(calls).toHaveLength(2);
    expect(calls[1].audio).toEqual(BOOTH_MIC_CONSTRAINTS);
    expect(calls[1].video).not.toEqual(calls[0].video);
  });

  it('without primeMic the request is picture only, as before', async () => {
    const calls = stubGum(() => fakeStream(false));
    await getCameraStream({});
    expect(calls).toHaveLength(1);
    expect(calls[0].audio).toBe(false);
  });
});

describe('getCameraStream tuning (tester override)', () => {
  it('asks the tuned size and frame rate first', async () => {
    const calls = stubGum(() => fakeStream(false));
    await getCameraStream({ tuning: { size: { w: 1280, h: 720 }, fps: 60, ev: null, shutter: null, iso: null } });
    expect(calls).toHaveLength(1);
    expect(calls[0].video).toMatchObject({ width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } });
  });

  it('falls back to the usual 1080p tier when the tuned one is refused', async () => {
    let n = 0;
    const calls = stubGum(() => { n++; if (n === 1) throw named('OverconstrainedError'); return fakeStream(false); });
    await getCameraStream({ tuning: { size: { w: 3840, h: 2160 }, fps: null, ev: null, shutter: null, iso: null } });
    expect(calls[1].video).toMatchObject({ width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } });
  });

  it('asks exactly as before without a tuning', async () => {
    const calls = stubGum(() => fakeStream(false));
    await getCameraStream({ tuning: null });
    expect(calls[0].video).toMatchObject({ width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } });
  });
});

describe('applyExposureTuning', () => {
  const tuning = { size: null, fps: null, ev: null, shutter: 60, iso: null };
  it('applies a manual shutter where the camera offers one', async () => {
    const applied: unknown[] = [];
    const track = {
      getCapabilities: () => ({ exposureMode: ['manual', 'continuous'], exposureTime: { min: 1, max: 1250 }, iso: { min: 50, max: 3200 } }),
      applyConstraints: async (c: unknown) => { applied.push(c); },
    } as unknown as MediaStreamTrack;
    expect(await applyExposureTuning(track, tuning)).toBe('applied');
    expect(applied).toEqual([{ advanced: [{ exposureMode: 'manual', exposureTime: 166.7, iso: 800 }] }]);
  });
  it('never throws: no controls, or a refusal', async () => {
    const bare = { getCapabilities: () => ({}), applyConstraints: async () => {} } as unknown as MediaStreamTrack;
    expect(await applyExposureTuning(bare, tuning)).toMatch(/manual shutter/);
    const refuses = {
      getCapabilities: () => ({ exposureMode: ['manual'], exposureTime: { min: 1, max: 1250 } }),
      applyConstraints: async () => { throw named('OverconstrainedError'); },
    } as unknown as MediaStreamTrack;
    expect(await applyExposureTuning(refuses, tuning)).toBe('refused (OverconstrainedError)');
    expect(await applyExposureTuning(null, tuning)).toBeNull();
    expect(await applyExposureTuning(bare, null)).toBeNull();
  });
});
