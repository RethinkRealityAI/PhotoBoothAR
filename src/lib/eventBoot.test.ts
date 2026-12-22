import { afterEach, describe, expect, it } from 'vitest';
import {
  BOOT_ATTR, BOOT_FALLBACK_BG, BOOT_LOOK_PREFIX, FIRST_LOOK_ID, EVENT_ROW_SELECT, EVENT_SEGMENT_ROUTES, PLATFORM_PATH_ROUTES, BOOT_LIST_MAX_AGE_MS,
  bootScript, bootStyle, chunkTable, discardBootRow, isOpaqueColor,
  isSafeColor, parseBootLook, parseEventPath, peekBootRowSync, settingsQuery, takeBootLooks, looksQueries, takeBootPosts, takeBootRow, takeBootSetting, wallPostsQuery,
} from './eventBoot';
import { firstLookPacks } from './firstLook';
import { THEME_PACKS } from './themePacks';

describe('parseEventPath', () => {
  it('reads the slug and which route chunk applies', () => {
    expect(parseEventPath('/e/foreverwedo/welcome')).toEqual({ slug: 'foreverwedo', route: 'welcome' });
    expect(parseEventPath('/e/foreverwedo/booth')).toEqual({ slug: 'foreverwedo', route: 'booth' });
    expect(parseEventPath('/e/x/experience/abc')).toEqual({ slug: 'x', route: 'booth' });
    expect(parseEventPath('/e/lynxxx-birthday')).toEqual({ slug: 'lynxxx-birthday', route: null });
    expect(parseEventPath('/e/x/wall')).toEqual({ slug: 'x', route: 'wall' });
    expect(parseEventPath('/e/x/me')).toEqual({ slug: 'x', route: 'me' });
    expect(parseEventPath('/e/x/gallery')).toEqual({ slug: 'x', route: 'me' });
    expect(parseEventPath('/e/x/join')).toEqual({ slug: 'x', route: null });
    expect(parseEventPath('/e/x/constructor')).toEqual({ slug: 'x', route: null });
  });
  it('ignores every non-event page', () => {
    for (const p of ['/', '/host', '/login', '/r/foreverwedo', '/events/x']) expect(parseEventPath(p)).toBeNull();
  });
});

describe('colours from storage', () => {
  it('accepts plain colours only', () => {
    expect(isSafeColor('#E2B04A')).toBe(true);
    expect(isSafeColor('rgb(26, 15, 11)')).toBe(true);
    expect(isSafeColor('red;background:url(x)')).toBe(false);
    expect(isSafeColor('var(--x)')).toBe(false);
  });
  it('never boots on a see-through background (it would show white)', () => {
    expect(isOpaqueColor('rgba(0, 0, 0, 0)')).toBe(false);
    expect(isOpaqueColor('rgba(10, 10, 10, 0.5)')).toBe(false);
    expect(isOpaqueColor('#00000080')).toBe(false);
    expect(isOpaqueColor('rgb(26, 15, 11)')).toBe(true);
    expect(isOpaqueColor('rgba(26, 15, 11, 1)')).toBe(true);
  });
  it('parses a stored look, dropping anything odd', () => {
    expect(parseBootLook('{"bg":"rgb(26, 15, 11)","accent":"#E2B04A"}')).toEqual({ bg: 'rgb(26, 15, 11)', accent: '#E2B04A' });
    expect(parseBootLook('{"bg":"rgb(26, 15, 11)","accent":"url(x)"}')).toEqual({ bg: 'rgb(26, 15, 11)', accent: null });
    expect(parseBootLook('{"bg":"rgba(0, 0, 0, 0)"}')).toBeNull();
    expect(parseBootLook('not json')).toBeNull();
    expect(parseBootLook(null)).toBeNull();
  });
});

describe('boot style', () => {
  it('only acts while the boot attribute is on', () => {
    expect(bootStyle()).toContain(`html[${BOOT_ATTR}]`);
    expect(bootStyle()).not.toMatch(/(^|})html\{/);
  });
});

/** Runs the inline script against a fake page; returns what it did. */
function runScript(pathname: string, stored: Record<string, string> = {}, fetchImpl?: (url: string, init: unknown) => Promise<unknown>) {
  const attrs = new Map<string, string>();
  const styleProps = new Map<string, string>();
  const links: Array<Record<string, string>> = [];
  const inits: unknown[] = [];
  const meta = { content: '#262566', setAttribute(_k: string, v: string) { this.content = v; } };
  const fetches: string[] = [];
  const win: Record<string, unknown> = {
    Promise,
    fetch: (url: string, init: unknown) => { fetches.push(url); inits.push(init); return fetchImpl ? fetchImpl(url, init) : new Promise(() => {}); },
  };
  const document = {
    documentElement: { setAttribute: (k: string, v: string) => attrs.set(k, v), style: { setProperty: (k: string, v: string) => styleProps.set(k, v) } },
    querySelector: () => meta,
    createElement: () => ({}) as Record<string, string>,
    head: { appendChild: (n: Record<string, string>) => links.push(n) },
  };
  const localStorage = { getItem: (k: string) => stored[k] ?? null };
  const src = bootScript({ supabaseUrl: 'https://p.supabase.co/', anonKey: 'anon', chunks: { welcome: ['/assets/W.js', '/assets/x.js'], booth: ['/assets/B.js'], wall: ['/assets/x.js', '/assets/L.js'], home: ['/assets/H.js'] }, platformFonts: ['/fonts/p.woff2'] });
  new Function('window', 'document', 'location', 'localStorage', 'fetch', src)(win, document, { pathname }, localStorage, win.fetch);
  return { attrs, styleProps, links, meta, fetches, inits, win };
}

describe('inline boot script', () => {
  it('off an event route: only the platform fonts, no event look and no requests', () => {
    const r = runScript('/pricing');
    expect(r.attrs.size).toBe(0);
    expect(r.links.map((l) => [l.rel, l.as, l.href])).toEqual([['preload', 'font', '/fonts/p.woff2']]);
    expect(r.fetches).toHaveLength(0);
    expect(r.meta.content).toBe('#262566');
  });

  it('preloads the homepage code from the HTML', () => {
    const r = runScript('/');
    expect(r.links.map((l) => [l.rel, l.href])).toEqual([['preload', '/fonts/p.woff2'], ['modulepreload', '/assets/H.js']]);
    expect(r.attrs.size).toBe(0);
  });

  it('agrees with parseEventPath on every guest route, and survives odd segments', () => {
    const chunks: Record<string, string[]> = { welcome: ['/assets/W.js', '/assets/x.js'], booth: ['/assets/B.js'], wall: ['/assets/x.js', '/assets/L.js'] };
    for (const seg of [...Object.keys(EVENT_SEGMENT_ROUTES), 'join', 'constructor', '__proto__']) {
      const route = parseEventPath(`/e/x/${seg}`)?.route ?? null;
      expect(runScript(`/e/x/${seg}`).links.map((l) => l.href), seg).toEqual(route ? chunks[route] ?? [] : []);
    }
    expect(Object.keys(PLATFORM_PATH_ROUTES)).toContain('/');
  });

  it('on the wall, asks for the photos too: plain requests that need no CORS preflight', () => {
    const r = runScript('/e/fw/wall');
    expect(r.fetches).toEqual([
      `https://p.supabase.co/rest/v1/events?select=${encodeURIComponent(EVENT_ROW_SELECT)}&slug=eq.fw&apikey=anon`,
      `https://p.supabase.co${settingsQuery('fw')}&apikey=anon`,
      `https://p.supabase.co${wallPostsQuery('fw')}&apikey=anon`,
    ]);
    // Any custom header would bring the preflight back.
    expect(r.inits).toEqual([undefined, undefined, undefined]);
    expect((r.win.__bwWallBoot as { slug: string }).slug).toBe('fw');
  });

  it('boots a first visit neutral, preloads the route and asks for the event row', () => {
    const r = runScript('/e/foreverwedo/welcome');
    expect(r.attrs.has(BOOT_ATTR)).toBe(true);
    expect(r.styleProps.size).toBe(0);
    expect(r.meta.content).toBe('#0b0a10');
    expect(r.links.map((l) => [l.rel, l.href])).toEqual([['modulepreload', '/assets/W.js'], ['modulepreload', '/assets/x.js']]);
    expect(r.fetches).toEqual([
      `https://p.supabase.co/rest/v1/events?select=${encodeURIComponent(EVENT_ROW_SELECT)}&slug=eq.foreverwedo&apikey=anon`,
      `https://p.supabase.co${settingsQuery('foreverwedo')}&apikey=anon`,
      ...looksQueries('foreverwedo').map((q) => `https://p.supabase.co${q}&apikey=anon`),
    ]);
    expect((r.win.__bwEventBoot as { slug: string }).slug).toBe('foreverwedo');
  });

  it('boots a repeat visit in the remembered colours', () => {
    const r = runScript('/e/foreverwedo/booth', { [BOOT_LOOK_PREFIX + 'foreverwedo']: '{"bg":"rgb(26, 15, 11)","accent":"#E2B04A"}' });
    expect(r.styleProps.get('--bw-boot-bg')).toBe('rgb(26, 15, 11)');
    expect(r.styleProps.get('--bw-boot-accent')).toBe('#E2B04A');
    expect(r.meta.content).toBe('rgb(26, 15, 11)');
    expect(r.links.map((l) => l.href)).toEqual(['/assets/B.js']);
  });

  it('refuses a tampered stored look', () => {
    const r = runScript('/e/x/welcome', { [BOOT_LOOK_PREFIX + 'x']: '{"bg":"red;x:url(y)","accent":"expression(1)"}' });
    expect(r.styleProps.size).toBe(0);
  });

  it('never throws, even when storage and fetch do', () => {
    expect(() => runScript('/e/x/welcome', {}, () => { throw new Error('blocked'); })).not.toThrow();
  });
});

/** Runs the boot script against a small stand-in page and hands back the card it drew. */
async function firstLook(row: unknown, o: { stored?: string; search?: string; framed?: boolean; ready?: boolean } = {}) {
  type Node = { tag: string; id?: string; src?: string; textContent?: string; kids: Node[]; vars: Record<string, string>; attrs: Record<string, string>; appendChild(n: Node): void; setAttribute(k: string, v: string): void; style: { setProperty(k: string, v: string): void } };
  const node = (tag: string): Node => {
    const n: Node = { tag, kids: [], vars: {}, attrs: {}, appendChild: (k) => { n.kids.push(k); }, setAttribute: (k, v) => { n.attrs[k] = v; }, style: { setProperty: (k, v) => { n.vars[k] = v; } } };
    return n;
  };
  const body = node('body');
  const root = node('html');
  const doc = {
    documentElement: root, body, head: node('head'), querySelector: () => null, getElementById: () => null, addEventListener: () => {},
    createElement: (t: string) => node(t),
  };
  const win: Record<string, unknown> = { Promise, fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve(row === null ? [] : [row]) }) };
  win.self = win;
  win.top = o.framed ? {} : win;
  if (o.ready) win.__bwFirstLook = 0;
  const src = bootScript({
    supabaseUrl: 'https://p.supabase.co', anonKey: 'anon', chunks: {},
    packs: { dusk: ['#14282C', '#FFF6EC', '#F6A889', 'dusk'], plain: ['#101010', '#ffffff', '#ff0000', ''] },
  });
  const img = function () { return node('img'); };
  new Function('window', 'document', 'location', 'localStorage', 'fetch', 'Image', 'setTimeout', src)(
    win, doc, { pathname: '/e/fw/booth', search: o.search ?? '' }, { getItem: () => o.stored ?? null }, win.fetch, img,
    (f: () => void, ms: number) => { if (ms < 1000) f(); },
  );
  await new Promise((r) => { setTimeout(r, 0); });
  return { card: body.kids[0] as Node | undefined, root };
}

describe('the first look', () => {
  const live = { slug: 'fw', name: 'Row Name', status: 'live', config: { theme: { pack: 'dusk' }, copy: { eventName: 'Eden <b>Christmas</b>' } } };

  it('shows the event in its own colours, over its own painting, as plain text', async () => {
    const { card, root } = await firstLook(live);
    expect(card?.id).toBe(FIRST_LOOK_ID);
    expect(card?.vars).toEqual({ '--b': '#14282C', '--f': '#FFF6EC', '--a': '#F6A889' });
    expect(card?.kids.map((k) => k.tag)).toEqual(['img', 'p', 'i']);
    expect(card?.kids[0].src).toBe('/theme-packs/dusk/thumb.webp');
    expect(card?.kids[1].textContent).toBe('Eden <b>Christmas</b>');
    expect(root.vars['--bw-boot-bg']).toBe('#14282C');
  });

  it('works with no theme: the event name, its accent, and ink that reads on the background', async () => {
    const plain = { ...live, config: { accentHexes: ['#E2B04A'] } };
    const dark = (await firstLook(plain)).card;
    expect(dark?.kids.map((k) => k.tag)).toEqual(['p', 'i']);
    expect(dark?.kids[0].textContent).toBe('Row Name');
    expect(dark?.vars).toEqual({ '--b': BOOT_FALLBACK_BG, '--f': '#ffffff', '--a': '#E2B04A' });
    expect((await firstLook(plain, { stored: '{"bg":"#FFF4E8"}' })).card?.vars['--f']).toBe('#17151f');
    expect((await firstLook(plain, { stored: '{"bg":"rgb(255, 244, 232)"}' })).card?.vars['--f']).toBe('#17151f');
  });

  it('opens an event that wears the Beamwall look in that look', async () => {
    expect((await firstLook({ ...live, config: { look: 'beamwall' } })).card?.vars['--b']).toBe('#262566');
  });

  it('never puts an unsafe colour in the page', async () => {
    const { card } = await firstLook({ ...live, config: { theme: { pack: 'dusk', colors: { accent: 'url(x)', brandBg: 'red;}' } } } });
    expect(card?.vars).toEqual({ '--b': '#14282C', '--f': '#FFF6EC', '--a': '#F6A889' });
  });

  it('stays away when it is not wanted', async () => {
    expect((await firstLook(null)).card).toBeUndefined();
    expect((await firstLook({ ...live, status: 'ended' })).card).toBeUndefined();
    expect((await firstLook({ ...live, slug: 'other' })).card).toBeUndefined();
    expect((await firstLook(live, { ready: true })).card).toBeUndefined();
    expect((await firstLook(live, { framed: true })).card).toBeUndefined();
    expect((await firstLook(live, { search: '?ar=abc' })).card).toBeUndefined();
  });

  it('gives every theme pack its look', () => {
    const packs = firstLookPacks((id) => id === 'riviera-christmas');
    expect(Object.keys(packs)).toEqual(THEME_PACKS.map((p) => p.id));
    expect(packs['riviera-christmas'][3]).toBe('riviera-christmas');
    expect(packs['island-golden-hour'][3]).toBe('');
    for (const [bg, ink, accent] of Object.values(packs)) expect([bg, ink, accent].every(isSafeColor)).toBe(true);
  });
});

describe('chunk table', () => {
  it('lists every shared file once', () => {
    expect(chunkTable({ wall: ['a', 'b'], me: ['b', 'c'] })).toEqual({ files: ['a', 'b', 'c'], routes: { wall: [0, 1], me: [1, 2] } });
  });
});

describe('taking a setting', () => {
  const g = globalThis as { __bwSettingsBoot?: unknown };
  afterEach(() => { delete g.__bwSettingsBoot; });

  it('hands each setting over once, and says nothing about one it did not get', async () => {
    g.__bwSettingsBoot = { slug: 'fw', at: 1000, p: Promise.resolve([{ key: 'wall', value: { showQR: false } }]) };
    await expect(takeBootSetting('fw', 'wall', 1100)).resolves.toEqual({ showQR: false });
    await expect(takeBootSetting('fw', 'wall', 1100)).resolves.toBeUndefined();
    await expect(takeBootSetting('fw', 'branding', 1100)).resolves.toBeUndefined();
    await expect(takeBootSetting('fw', 'upload', 1100)).resolves.toBeUndefined();
  });

  it('never answers for another event, an old request or a failed one', async () => {
    g.__bwSettingsBoot = { slug: 'fw', at: 1000, p: Promise.resolve([{ key: 'wall', value: {} }]) };
    await expect(takeBootSetting('other', 'wall', 1100)).resolves.toBeUndefined();
    await expect(takeBootSetting('fw', 'wall', 1000 + BOOT_LIST_MAX_AGE_MS + 1)).resolves.toBeUndefined();
    g.__bwSettingsBoot = { slug: 'fw', at: 1000, p: Promise.resolve(null) };
    await expect(takeBootSetting('fw', 'wall', 1100)).resolves.toBeUndefined();
  });
});

describe('taking the Looks', () => {
  const g = globalThis as { __bwLooksBoot?: unknown };
  afterEach(() => { delete g.__bwLooksBoot; });

  it('hands each list over once, and an empty list is an answer', async () => {
    g.__bwLooksBoot = [{ slug: 'fw', at: 1000, p: Promise.resolve([{ id: 'a' }]) }, { slug: 'fw', at: 1000, p: Promise.resolve([]) }];
    await expect(takeBootLooks('fw', 0, 1500)).resolves.toEqual([{ id: 'a' }]);
    await expect(takeBootLooks('fw', 0, 1500)).resolves.toBeNull();
    await expect(takeBootLooks('fw', 1, 1500)).resolves.toEqual([]);
  });

  it('is no answer when it failed, is old, or is about another event', async () => {
    const set = (v: Record<string, unknown>) => { g.__bwLooksBoot = [{ slug: 'fw', at: 1000, p: Promise.resolve([]), ...v }, null]; };
    set({ p: Promise.resolve(null) });
    await expect(takeBootLooks('fw', 0, 1500)).resolves.toBeNull();
    set({});
    await expect(takeBootLooks('fw', 0, 1000 + BOOT_LIST_MAX_AGE_MS + 1)).resolves.toBeNull();
    set({ slug: 'other' });
    await expect(takeBootLooks('fw', 0, 1500)).resolves.toBeNull();
    await expect(takeBootLooks('fw', 1, 1500)).resolves.toBeNull();
  });
});

describe('taking the wall photos', () => {
  const g = globalThis as { __bwWallBoot?: unknown };
  afterEach(() => { delete g.__bwWallBoot; });
  const post = { id: 'p1', event_id: 'fw' };

  it('hands the list over once', async () => {
    g.__bwWallBoot = { slug: 'fw', at: 1000, p: Promise.resolve([post]) };
    await expect(takeBootPosts('fw', 1500)).resolves.toEqual([post]);
    await expect(takeBootPosts('fw', 1600)).resolves.toBeNull();
  });

  it('is not an answer when it is empty, failed, old, or about another event', async () => {
    const set = (v: Record<string, unknown>) => { g.__bwWallBoot = { slug: 'fw', at: 1000, p: Promise.resolve([post]), ...v }; };
    set({ p: Promise.resolve([]) });
    await expect(takeBootPosts('fw', 1500)).resolves.toBeNull();
    set({ p: Promise.resolve(null) });
    await expect(takeBootPosts('fw', 1500)).resolves.toBeNull();
    set({ p: Promise.reject(new Error('x')) });
    await expect(takeBootPosts('fw', 1500)).resolves.toBeNull();
    set({});
    await expect(takeBootPosts('fw', 1000 + BOOT_LIST_MAX_AGE_MS + 1)).resolves.toBeNull();
    set({ slug: 'other' });
    await expect(takeBootPosts('fw', 1500)).resolves.toBeNull();
    set({ p: Promise.resolve([{ id: 'p2', event_id: 'other' }]) });
    await expect(takeBootPosts('fw', 1500)).resolves.toBeNull();
  });
});

describe('taking the boot answer', () => {
  const g = globalThis as { __bwEventBoot?: unknown };
  afterEach(() => { delete g.__bwEventBoot; });
  const row = { id: 'u1', slug: 'fw', status: 'live' };

  it('peeks without consuming, so a re-render after suspending sees it again', () => {
    g.__bwEventBoot = { slug: 'fw', rows: [row] };
    expect(peekBootRowSync('fw')).toEqual(row);
    expect(peekBootRowSync('fw')).toEqual(row);
    discardBootRow();
    expect(peekBootRowSync('fw')).toBeNull();
  });

  it('ignores another slug, an empty answer and an unfinished request', () => {
    g.__bwEventBoot = { slug: 'other', rows: [row] };
    expect(peekBootRowSync('fw')).toBeNull();
    g.__bwEventBoot = { slug: 'fw', rows: [] };
    expect(peekBootRowSync('fw')).toBeNull();
    g.__bwEventBoot = { slug: 'fw', p: new Promise(() => {}) };
    expect(peekBootRowSync('fw')).toBeNull();
  });

  it('waits for an in-flight answer once, then hands over to the network', async () => {
    g.__bwEventBoot = { slug: 'fw', p: Promise.resolve([row]) };
    await expect(takeBootRow('fw')).resolves.toEqual(row);
    await expect(takeBootRow('fw')).resolves.toBeNull();
  });

  it('a failed or missing answer falls back (a host may see their own draft)', async () => {
    g.__bwEventBoot = { slug: 'fw', p: Promise.resolve(null) };
    await expect(takeBootRow('fw')).resolves.toBeNull();
    g.__bwEventBoot = { slug: 'fw', p: Promise.reject(new Error('x')) };
    await expect(takeBootRow('fw')).resolves.toBeNull();
  });
});
