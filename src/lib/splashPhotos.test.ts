import { describe, expect, it } from 'vitest';
import { collageSlots, MAX_SPLASH_PHOTOS, normalizeSplashPhotos } from './splashPhotos';

describe('normalizeSplashPhotos', () => {
  it('keeps root-relative paths and { url } items', () => {
    expect(normalizeSplashPhotos(['/events/ash/a.webp', { url: '/events/ash/b.webp' }])).toEqual(['/events/ash/a.webp', '/events/ash/b.webp']);
  });
  it('drops unsafe, foreign and malformed values', () => {
    expect(normalizeSplashPhotos([
      'javascript:alert(1)',
      'data:image/png;base64,AAAA',
      'https://evil.example.com/a.jpg',
      '//evil.example.com/a.jpg',
      '/a b.jpg',
      "/a').jpg",
      42,
      null,
      { url: 7 },
    ])).toEqual([]);
  });
  it('keeps public storage URLs', () => {
    const u = 'https://x.supabase.co/storage/v1/object/public/assets/ash/a.webp';
    expect(normalizeSplashPhotos([u])).toEqual([u]);
  });
  it('de-duplicates and caps', () => {
    const many = Array.from({ length: 9 }, (_, i) => `/p/${i}.webp`);
    expect(normalizeSplashPhotos(['/p/0.webp', ...many])).toHaveLength(MAX_SPLASH_PHOTOS);
    expect(normalizeSplashPhotos(['/p/0.webp', '/p/0.webp'])).toEqual(['/p/0.webp']);
  });
  it('anything but an array is no collage', () => {
    expect(normalizeSplashPhotos(undefined)).toEqual([]);
    expect(normalizeSplashPhotos('/events/a.webp')).toEqual([]);
    expect(normalizeSplashPhotos({ url: '/a.webp' })).toEqual([]);
  });
});

describe('collageSlots', () => {
  it('one slot per photo, alternating sides, capped', () => {
    expect(collageSlots(0)).toEqual([]);
    expect(collageSlots(2).map((s) => s.side)).toEqual(['left', 'right']);
    expect(collageSlots(99)).toHaveLength(MAX_SPLASH_PHOTOS);
    expect(collageSlots(-3)).toEqual([]);
  });
  it('is deterministic', () => {
    expect(collageSlots(5)).toEqual(collageSlots(5));
  });
});
