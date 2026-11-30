import { describe, it, expect } from 'vitest';
import {
  captureExtension,
  captureFileName,
  downloadPlan,
  downloadNote,
  shareMessage,
  shareOutcomeNote,
} from './captureShare';

describe('captureExtension', () => {
  it('matches the bytes for videos', () => {
    expect(captureExtension('video', 'video/mp4')).toBe('mp4');
    expect(captureExtension('video', 'video/mp4;codecs=avc1')).toBe('mp4');
    expect(captureExtension('video', 'video/quicktime')).toBe('mp4');
    expect(captureExtension('video', 'video/webm;codecs=vp9')).toBe('webm');
    expect(captureExtension('video', '')).toBe('mp4');
    expect(captureExtension('video', null)).toBe('mp4');
  });
  it('defaults stills to jpg and keeps png/webp', () => {
    expect(captureExtension('image', 'image/jpeg')).toBe('jpg');
    expect(captureExtension('image', undefined)).toBe('jpg');
    expect(captureExtension('image', 'image/png')).toBe('png');
    expect(captureExtension('image', 'IMAGE/WEBP')).toBe('webp');
  });
});

describe('captureFileName', () => {
  it('uses a filesystem-safe prefix', () => {
    expect(captureFileName('Ada & Bo’s Party!', 'image', 'image/jpeg', 1700000000123)).toBe('AdaBosParty-1700000000123.jpg');
  });
  it('falls back when the prefix is blank or all symbols', () => {
    expect(captureFileName('', 'video', 'video/webm', 5)).toBe('Beamwall-5.webm');
    expect(captureFileName('!!!', 'image', null, 5)).toBe('Beamwall-5.jpg');
    expect(captureFileName(undefined, 'image', null, -3)).toBe('Beamwall-0.jpg');
  });
});

describe('downloadPlan / downloadNote', () => {
  it('downloads the file everywhere except iPhone photos', () => {
    expect(downloadPlan('image', false)).toBe('file');
    expect(downloadPlan('video', false)).toBe('file');
    expect(downloadPlan('video', true)).toBe('file');
    expect(downloadPlan('image', true)).toBe('hold');
  });
  it('says where an iPhone video lands and how to reach Photos', () => {
    expect(downloadNote('video', true)).toMatch(/Files › Downloads/);
    expect(downloadNote('video', true)).toMatch(/Save Video/);
    expect(downloadNote('video', false)).toBe('Your video is downloading.');
    expect(downloadNote('image', false)).toBe('Your photo is downloading.');
  });
});

describe('shareMessage', () => {
  it('prefers the event share text', () => {
    expect(shareMessage('  Live from the gala ✨ ', 'Gala')).toBe('Live from the gala ✨');
  });
  it('falls back to the event name, then nothing', () => {
    expect(shareMessage('', 'Ada’s 30th')).toBe('My moment from Ada’s 30th.');
    expect(shareMessage(null, '  ')).toBe('');
  });
});

describe('shareOutcomeNote', () => {
  it('stays quiet on success and on a closed sheet', () => {
    expect(shareOutcomeNote('shared')).toBeNull();
    expect(shareOutcomeNote('cancelled')).toBeNull();
  });
  it('points at Download instead of downloading behind the guest', () => {
    expect(shareOutcomeNote('failed')).toMatch(/Use Download instead/);
  });
});
