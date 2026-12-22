import { describe, expect, it } from 'vitest';
import { pendingPath, samePath } from './routePending';
import { filesFor, mayPrefetch, readChunkTable, routeForPath } from './routePrefetch';

describe('is a page on its way?', () => {
  it('treats two spellings of one address as the same page', () => {
    expect(samePath('/e/zo%C3%A9-35/wall', '/e/zoé-35/wall')).toBe(true);
    expect(samePath('/e/x/wall/', '/e/x/wall')).toBe(true);
    expect(samePath('/', '/')).toBe(true);
    expect(samePath('/e/x/wall', '/e/x/me')).toBe(false);
  });

  it('survives a stray percent sign', () => {
    expect(samePath('/e/100%/wall', '/e/100%/wall/')).toBe(true);
  });

  it('names where the guest is going only while the old page is still up', () => {
    expect(pendingPath('/e/x/me', '/e/x/wall')).toBe('/e/x/me');
    expect(pendingPath('/e/x/me', '/e/x/me')).toBeNull();
  });
});

describe('fetching a page ahead of the tap', () => {
  const table = { files: ['/a.js', '/b.js', '/c.js'], routes: { wall: [0, 1], me: [1, 2, 9] } };

  it('lists the files of a page it knows, and nothing for one it does not', () => {
    expect(filesFor(table, 'wall')).toEqual(['/a.js', '/b.js']);
    expect(filesFor(table, 'me')).toEqual(['/b.js', '/c.js']);
    expect(filesFor(table, 'booth')).toEqual([]);
    expect(filesFor(table, null)).toEqual([]);
    expect(filesFor(null, 'wall')).toEqual([]);
  });

  it('knows which page a link opens', () => {
    expect(routeForPath('/e/x/gallery')).toBe('me');
    expect(routeForPath('/e/x')).toBeNull();
    expect(routeForPath('/')).toBe('home');
    expect(routeForPath('/constructor')).toBeNull();
  });

  it('reads only a real table', () => {
    expect(readChunkTable(table)).toBe(table);
    for (const bad of [undefined, null, {}, { files: [] }, { files: 'x', routes: {} }, { files: [], routes: null }]) {
      expect(readChunkTable(bad)).toBeNull();
    }
  });

  it('spends no data ahead on a phone that asked to save it, or on 2G', () => {
    expect(mayPrefetch(undefined)).toBe(true);
    expect(mayPrefetch({ effectiveType: '4g' })).toBe(true);
    expect(mayPrefetch({ effectiveType: '2g' })).toBe(false);
    expect(mayPrefetch({ saveData: true, effectiveType: '4g' })).toBe(false);
  });
});
