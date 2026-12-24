import { describe, expect, it } from 'vitest';
import { answerIdeas, askIdeas, captionErrorLine, ideasButton, MESSAGE_MAX, NO_IDEAS, ownPhotoLine, placeLine } from './captionIdeas';
import { checkNotice } from './checkNotice';
import { NO_PHOTO_AI } from './spec';

const ok = (...value: string[]) => ({ ok: true as const, value });

describe('caption ideas', () => {
  it('asks, shows, and asks again for new ones', () => {
    const asked = askIdeas(NO_IDEAS);
    expect(ideasButton(NO_IDEAS)).toBe('Suggest a caption');
    expect(ideasButton(asked)).toBe('Finding words…');
    const shown = answerIdeas(asked, asked.ask, ok('a', 'b', 'c'));
    expect(shown).toMatchObject({ phase: 'shown', ideas: ['a', 'b', 'c'], note: '' });
    expect(ideasButton(shown)).toBe('New ideas');
    expect(askIdeas(shown).ask).toBe(2);
  });

  it('ignores a second tap while it thinks, and a late answer to an old ask', () => {
    const first = askIdeas(NO_IDEAS);
    expect(askIdeas(first)).toBe(first);
    const second = askIdeas(answerIdeas(first, 1, ok('a')));
    expect(answerIdeas(second, 1, ok('late'))).toBe(second);
  });

  it('keeps the ideas it had when new ones do not come, with one quiet line', () => {
    const shown = answerIdeas(askIdeas(NO_IDEAS), 1, ok('a'));
    const again = answerIdeas(askIdeas(shown), 2, { ok: false, error: 'network' });
    expect(again.ideas).toEqual(['a']);
    expect(again.note).toMatch(/^No ideas this time/);
    expect(answerIdeas(askIdeas(NO_IDEAS), 1, ok()).note).toMatch(/^No ideas this time/);
    expect(answerIdeas(askIdeas(NO_IDEAS), 1, { ok: false, error: 'rate_limited' }).note).toMatch(/^That was a lot/);
  });

  it('never offers more than the field holds', () => {
    expect(answerIdeas(askIdeas(NO_IDEAS), 1, ok('x'.repeat(130))).ideas[0]).toHaveLength(MESSAGE_MAX);
  });
});

describe('editing a caption later', () => {
  it('has its own words for every answer', () => {
    const codes = ['not_suitable', 'host_approves', 'held', 'rate_limited', 'off', 'network', 'internal'];
    expect(new Set(codes.map((c) => captionErrorLine(c, true))).size).toBe(codes.length);
    expect(captionErrorLine('host_approves', false)).not.toMatch(/ideas/);
  });

  it('says where an own photo is, only when it is not up', () => {
    expect(ownPhotoLine(null)).toBeNull();
    expect(ownPhotoLine({ status: 'flagged', approved: true })).toBeNull();
    expect(ownPhotoLine({ status: 'flagged', approved: false })).toBe('The host is taking a look');
    expect(ownPhotoLine({ status: 'ok', approved: false })).toBe('Waiting for the host');
  });
});

describe('placeLine', () => {
  it('joins what is known, once', () => {
    expect(placeLine({ place: 'Chaweng Beach', city: 'Ko Samui', country: 'Thailand' })).toBe('Chaweng Beach, Ko Samui, Thailand');
    expect(placeLine({ place: '', city: 'Singapore', country: 'Singapore' })).toBe('Singapore');
    expect(placeLine(null)).toBe('');
  });
});

describe('checkNotice', () => {
  it('says nothing when nothing looks', () => {
    expect(checkNotice(NO_PHOTO_AI)).toBeNull();
    expect(checkNotice({ ...NO_PHOTO_AI, story: true })).toBeNull();
  });
  it('names only what is switched on, always in three points', () => {
    const all = checkNotice({ ...NO_PHOTO_AI, safety: true, search: true })!;
    expect(all.line).toBe('An AI check looks at your photo first');
    expect(all.points).toHaveLength(3);
    expect(all.points[1]).toBe('It makes sure it suits a family screen and notes what is in it, like beach or cake, so people can find it.');
    const search = checkNotice({ ...NO_PHOTO_AI, search: true }, 'photos')!;
    expect(search.line).toBe('An AI takes a quick look at your photos');
    expect(search.points.join(' ')).not.toMatch(/family screen/);
    expect(search.points[2]).toBe('It never recognises who is in them.');
  });
});
