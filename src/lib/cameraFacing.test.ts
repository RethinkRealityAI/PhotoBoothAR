/**
 * A front/back switch must open THAT camera or say it could not. On Dec 22
 * 2026 a phone whose back camera was busy got its selfie camera back from the
 * "any camera will do" request, and the booth only un-mirrored it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cameraBusyCopy, facingOf, facingOfLabel, openFacingCamera, openWideLens, pickMainLens, pickWideLens, type Facing } from './camera';

const named = (name: string) => Object.assign(new Error(name), { name });

/** A phone with a selfie camera and two back lenses; `held(call)` names the lenses that are busy. */
function phone(opts: { held?: (call: number) => string[]; silent?: boolean; reject?: string } = {}) {
  const lenses = [
    { id: 'f', label: 'camera2 1, facing front', facing: 'user' as Facing },
    { id: 'b0', label: 'camera2 0, facing back', facing: 'environment' as Facing },
    { id: 'b2', label: 'camera2 2, facing back', facing: 'environment' as Facing },
  ];
  const opened: Array<{ id: string; stopped: boolean }> = [];
  const calls: MediaTrackConstraints[] = [];
  const getUserMedia = vi.fn(async (c: MediaStreamConstraints) => {
    const v = c.video as MediaTrackConstraints | true;
    calls.push(v === true ? {} : v);
    if (opts.reject) throw named(opts.reject);
    const busy = opts.held?.(calls.length) ?? [];
    const f = v === true ? undefined : (v.facingMode as { exact?: Facing; ideal?: Facing } | undefined);
    const dev = v === true ? undefined : (v.deviceId as { exact?: string } | undefined)?.exact;
    const fits = lenses.filter((l) => (dev === undefined || l.id === dev) && (f?.exact === undefined || l.facing === f.exact));
    // Like Android: `exact` opens the main lens or fails; anything looser takes what is free.
    const pick = f?.exact !== undefined || dev !== undefined ? fits.slice(0, 1) : fits;
    const lens = pick.find((l) => !busy.includes(l.id));
    if (!lens) throw named('NotReadableError');
    const track = { id: lens.id, label: opts.silent ? '' : lens.label, stopped: false, stop() { this.stopped = true; }, getSettings: () => (opts.silent ? {} : { facingMode: lens.facing }) };
    opened.push(track);
    return { getTracks: () => [track], getVideoTracks: () => [track] };
  });
  vi.stubGlobal('navigator', { mediaDevices: {
    getUserMedia,
    enumerateDevices: async () => lenses.map((l) => ({ kind: 'videoinput', deviceId: l.id, label: l.label })),
  } });
  return { opened, calls };
}
const noWait = async () => {};
const idOf = (s: MediaStream) => (s.getVideoTracks()[0] as unknown as { id: string }).id;

afterEach(() => vi.unstubAllGlobals());

describe('openFacingCamera', () => {
  it('opens the back camera with one request when it is free', async () => {
    const { calls } = phone();
    const r = await openFacingCamera('environment', { wait: noWait });
    expect([idOf(r.stream), r.via, r.firstError, calls.length]).toEqual(['b0', 'first', null, 1]);
  });

  it('waits and asks again while the phone still holds the back camera', async () => {
    phone({ held: (n) => (n <= 3 ? ['b0'] : []) });
    const waits: number[] = [];
    const r = await openFacingCamera('environment', { wait: async (ms) => { waits.push(ms); } });
    expect([idOf(r.stream), r.via, r.firstError]).toEqual(['b0', 'retry', 'NotReadableError']);
    expect(waits).toEqual([800]);
  });

  it('takes another back lens when the main one stays busy', async () => {
    phone({ held: () => ['b0'] });
    const r = await openFacingCamera('environment', { wait: noWait });
    expect([idOf(r.stream), r.via]).toEqual(['b2', 'lens']);
  });

  it('NEVER hands back the selfie camera for the back one: it throws, and releases what it was given', async () => {
    const { opened, calls } = phone({ held: () => ['b0', 'b2'] });
    await expect(openFacingCamera('environment', { wait: noWait })).rejects.toMatchObject({ name: 'NotReadableError' });
    expect(opened.map((t) => [t.id, t.stopped])).toEqual([['f', true]]);
    expect(calls.every((c) => c.facingMode !== undefined || c.deviceId !== undefined)).toBe(true);
  });

  it('holds the selfie camera to the same rule', async () => {
    phone({ held: () => ['f'] });
    await expect(openFacingCamera('user', { wait: noWait })).rejects.toMatchObject({ name: 'NotReadableError' });
  });

  it('accepts a camera that does not say which way it faces (laptops)', async () => {
    phone({ silent: true });
    expect(idOf((await openFacingCamera('user', { wait: noWait })).stream)).toBe('f');
  });

  it('a refusal is not asked again', async () => {
    const { calls } = phone({ reject: 'NotAllowedError' });
    await expect(openFacingCamera('environment', { wait: noWait })).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(calls).toHaveLength(1);
  });

  it('a camera that does not exist is not waited for', async () => {
    phone({ reject: 'OverconstrainedError' });
    const wait = vi.fn(noWait);
    await expect(openFacingCamera('environment', { wait })).rejects.toMatchObject({ name: 'OverconstrainedError' });
    expect(wait).not.toHaveBeenCalled();
  });

  it('stops asking once the guest has moved on', async () => {
    const { calls } = phone({ held: () => ['b0'] });
    let gone = false;
    await expect(openFacingCamera('environment', { wait: async () => { gone = true; }, isCancelled: () => gone })).rejects.toThrow('cancelled');
    expect(calls).toHaveLength(3);
  });
});

describe('facingOf', () => {
  it('trusts the settings, then the label, else says nothing', () => {
    expect(facingOf({ label: 'camera2 1, facing front', getSettings: () => ({ facingMode: 'environment' }) })).toBe('environment');
    expect(facingOf({ label: 'camera2 1, facing front', getSettings: () => ({}) })).toBe('user');
    expect(facingOfLabel('Back Ultra Wide Camera')).toBe('environment');
    expect(facingOfLabel('Logitech HD Webcam')).toBeNull();
    expect(facingOf(null)).toBeNull();
  });
  it('names the busy camera in the guest note', () => {
    expect(cameraBusyCopy('environment').title).toContain('back');
    expect(cameraBusyCopy('user').title).toContain('selfie');
  });
});

describe('the ultra-wide back lens (.5×)', () => {
  const d = (deviceId: string, label: string) => ({ deviceId, label });
  const samsung = [d('f', 'camera2 1, facing front'), d('b3', 'camera2 3, facing back'), d('b2', 'camera2 2, facing back'), d('b0', 'camera2 0, facing back')];
  it('is the next back camera after the main one on Android', () => {
    expect(pickWideLens(samsung, { deviceId: 'b0', label: 'camera2 0, facing back' })).toBe('b2');
    expect(pickWideLens(samsung, { label: 'camera2 0, facing back' })).toBe('b2');
  });
  it('is the one an iPhone names', () => {
    const list = [d('1', 'Front Camera'), d('2', 'Back Telephoto Camera'), d('3', 'Back Ultra Wide Camera'), d('4', 'Back Camera'), d('5', 'Front Ultra Wide Camera')];
    expect(pickWideLens(list, { deviceId: '4', label: 'Back Camera' })).toBe('3');
    expect(pickWideLens(list, { deviceId: '3', label: 'Back Ultra Wide Camera' })).toBeNull();
  });
  it('is nothing where the browser lists one back camera, or says nothing', () => {
    expect(pickWideLens([d('f', 'camera2 1, facing front'), d('b0', 'camera2 0, facing back')], { deviceId: 'b0', label: 'camera2 0, facing back' })).toBeNull();
    expect(pickWideLens([d('', ''), d('', '')], { label: '' })).toBeNull();
    expect(pickWideLens([d('a', 'Back Camera'), d('b', 'Back Telephoto Camera')], { deviceId: 'a', label: 'Back Camera' })).toBeNull();
  });
  it('opens that lens or throws, never another camera', async () => {
    phone();
    expect(idOf(await openWideLens('b2'))).toBe('b2');
    const { opened } = phone({ held: () => ['b2'] });
    await expect(openWideLens('b2')).rejects.toMatchObject({ name: 'NotReadableError' });
    expect(opened).toHaveLength(0);
  });
  it('refuses a selfie camera or a tiny depth sensor, and lets it go', async () => {
    const { opened } = phone();
    await expect(openWideLens('f')).rejects.toMatchObject({ name: 'OverconstrainedError' });
    expect(opened.every((t) => t.stopped)).toBe(true);
    const stop = vi.fn();
    const track = { label: 'camera2 2, facing back', stop, getSettings: () => ({ facingMode: 'environment', width: 640, height: 480 }) };
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [track], getVideoTracks: () => [track] }) } });
    await expect(openWideLens('b2')).rejects.toMatchObject({ name: 'OverconstrainedError' });
    expect(stop).toHaveBeenCalled();
  });
  it('is told from the main lens on a phone that opens the wide one as "the back camera"', async () => {
    const d2 = (deviceId: string, label: string) => ({ deviceId, label });
    const fold = [d2('f', 'camera 1, facing front'), d2('b2', 'camera 2, facing back'), d2('b0', 'camera 0, facing back')];
    expect(pickMainLens(fold)).toBe('b0');
    expect(pickMainLens(fold.slice(0, 2))).toBeNull();
    expect(pickMainLens([d2('a', 'Back Camera'), d2('b', 'Back Ultra Wide Camera')])).toBeNull();
    const { calls } = phone();
    expect(idOf((await openFacingCamera('environment', { wait: noWait, mainLens: true })).stream)).toBe('b0');
    expect(calls[0].deviceId).toEqual({ exact: 'b0' });
    // The main lens will not open by name: the browser's own choice, as before.
    const held = phone({ held: (call) => (call === 1 ? ['b0'] : []) });
    expect((await openFacingCamera('environment', { wait: noWait, mainLens: true })).via).toBe('first');
    expect(held.calls[1].facingMode).toEqual({ exact: 'environment' });
  });
  it('says so in its own words', () => {
    expect(cameraBusyCopy('environment', true).title).toContain('wide');
  });
});
