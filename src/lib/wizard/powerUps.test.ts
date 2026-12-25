import { describe, expect, it } from 'vitest';
import { NEXT_FRAME_GESTURE, parseTriggers } from '../studio/triggers';
import { POWER_UP_PRESETS, normalizePowerUps, offeredPowerUpPresets, powerUpTriggers, powerUpsConfig, togglePowerUp } from './powerUps';
import { GUEST_HAND_TRACKING } from '../handPose';

describe('power-ups', () => {
  it('absent or junk config means no triggers', () => {
    for (const junk of [undefined, null, [], 'x', { v: 2, on: ['smile-sparkles'] }, { v: 1, on: 'smile-sparkles' }]) {
      expect(powerUpTriggers(junk)).toEqual([]);
    }
  });
  it('drops unknown ids and keeps preset order', () => {
    expect(normalizePowerUps({ v: 1, on: ['fist-beam', 'evil', 'smile-sparkles', 'smile-sparkles'] }))
      .toEqual(['smile-sparkles', 'fist-beam']);
  });
  it('every preset survives the booth trigger validator unchanged', () => {
    const all = powerUpTriggers(powerUpsConfig(POWER_UP_PRESETS.map((p) => p.id)), true);
    expect(all).toHaveLength(POWER_UP_PRESETS.length);
    expect(parseTriggers(all)).toEqual(all);
    expect(new Set(all.map((t) => t.id)).size).toBe(all.length);
    for (const t of all) expect(t.id.startsWith('event-pu:')).toBe(true);
  });
  it('toggles', () => {
    const on = togglePowerUp([], 'peace-hearts');
    expect(on).toEqual(['peace-hearts']);
    expect(togglePowerUp(on, 'peace-hearts')).toEqual([]);
  });
  it('one effect per gesture: fire breath replaces confetti, the smile stays', () => {
    expect(togglePowerUp(['smile-sparkles', 'mouth-confetti'], 'mouth-fire')).toEqual(['smile-sparkles', 'mouth-fire']);
  });
  it('raised eyebrows do not change Frames for now, even where an event still has them on', () => {
    const stored = { v: 1, on: ['smile-sparkles', 'brow-next-frame', 'kiss-hearts'] };
    expect(NEXT_FRAME_GESTURE).toBe(false);
    expect(normalizePowerUps(stored)).toEqual(['smile-sparkles', 'kiss-hearts']);
    expect(powerUpTriggers(stored).map((t) => t.source)).toEqual(['smile', 'kiss']);
  });
  it('switched back on, raising the eyebrows for the next Frame can be repeated quickly', () => {
    const [t] = powerUpTriggers(powerUpsConfig(['brow-next-frame']), true);
    expect(t).toMatchObject({ source: 'browRaise', action: { type: 'nextFrame' }, cooldownMs: 1200 });
  });
});

describe('offeredPowerUpPresets', () => {
  it('offers face gestures only while guest booths do not track hands', () => {
    const off = offeredPowerUpPresets(false);
    expect(off.length).toBeGreaterThan(0);
    expect(off.every((p) => !p.usesHands)).toBe(true);
    expect(off.map((p) => p.id)).toEqual([
      'smile-sparkles', 'mouth-confetti', 'wink-butterflies', 'kiss-hearts', 'tilt-bubbles', 'mouth-fire', 'mouth-gold',
    ]);
    expect(offeredPowerUpPresets(false, true).map((p) => p.id)).toContain('brow-next-frame');
  });

  it('offers every gesture when hand tracking is on', () => {
    expect(offeredPowerUpPresets(true, true)).toEqual(POWER_UP_PRESETS);
  });

  it('guest booths ship with hand tracking off', () => {
    expect(GUEST_HAND_TRACKING).toBe(false);
    expect(offeredPowerUpPresets()).toEqual(offeredPowerUpPresets(false));
  });
});
