/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Event boot: what a guest sees between tapping an event link and the event's
 * own page, and how much sooner that page can arrive.
 *
 * Before this, /e/<slug>/* painted a white page, then the Beamwall platform
 * screen ("Photo Booth · Setting the stage…" on periwinkle), then the event.
 * Now a tiny script inlined into index.html (platform builds only — the
 * `eventBoot` plugin in vite.config.ts; legacy builds never get it):
 *
 *  1. paints the event's remembered background (or a neutral near-black on a
 *     first visit) before any CSS or JS loads, and keeps the Beamwall
 *     background off the page until the event's theme is applied;
 *  2. starts the events-row request straight from the HTML, so it runs while
 *     the app bundle downloads instead of after it (loadEventConfig takes the
 *     answer, once);
 *  3. modulepreloads the route's own chunk, which used to start only after the
 *     event had resolved (guest pages), or only after the app bundle had run
 *     (the homepage and sign-in);
 *  4. starts the two settings every guest page reads (the host's wall choices and
 *     their colours), plus the photo list on the live wall and the Looks on the
 *     welcome page and the booth, so none of them wait on the bundle (db.ts takes each answer, once);
 *  5. shows the FIRST LOOK: the moment the event's row is here (about half a
 *     second on a phone), the event's own name over its own painting and
 *     colours, with a light running under it. Before, a first-time guest
 *     looked at a plain dark screen for the seconds the app took to arrive.
 *     The page's first commit fades it away (endFirstLook).
 *
 * These requests carry the public key in the address instead of in headers: a
 * plain GET needs no CORS preflight, which on a phone is a whole extra round
 * trip before the real request can leave.
 *
 * Everything here is pure or guarded: no storage, network or DOM access can
 * throw out of it.
 */

/** The columns loadEventConfig reads. The boot request must ask for exactly these. */
export const EVENT_ROW_SELECT = 'id, slug, name, event_type, status, config, plan_tier, starts_at';

/** localStorage key prefix for an event's remembered boot look. */
export const BOOT_LOOK_PREFIX = 'bw.boot.';

/** Set on <html> while an event route is booting (removed by endEventBoot). */
export const BOOT_ATTR = 'data-event-boot';

/** First-visit background: neutral, not the Beamwall periwinkle. */
export const BOOT_FALLBACK_BG = '#0b0a10';

/** Only plain colours go into CSS from storage. */
const SAFE_COLOR_RE = /^(#[0-9a-fA-F]{3,8}|rgba?\(\s*[\d.]+%?\s*,\s*[\d.]+%?\s*,\s*[\d.]+%?\s*(,\s*[\d.]+%?\s*)?\))$/;

export function isSafeColor(v: unknown): v is string {
  return typeof v === 'string' && SAFE_COLOR_RE.test(v.trim());
}

/** Opaque colours only for a page background (a transparent one shows white). */
export function isOpaqueColor(v: unknown): v is string {
  if (!isSafeColor(v)) return false;
  const s = v.trim();
  if (s.startsWith('#')) return s.length === 4 || s.length === 7 || (s.length === 9 && /ff$/i.test(s)) || (s.length === 5 && /f$/i.test(s));
  const m = /^rgba\(.*,\s*([\d.]+%?)\s*\)$/.exec(s);
  return !m || m[1] === '1' || m[1] === '100%';
}

export interface BootLook {
  bg: string;
  accent: string | null;
}

/** Parse a stored boot look; anything unexpected is null. */
export function parseBootLook(raw: string | null): BootLook | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { bg?: unknown; accent?: unknown };
    if (!isOpaqueColor(v?.bg)) return null;
    return { bg: v.bg.trim(), accent: isSafeColor(v.accent) ? v.accent.trim() : null };
  } catch {
    return null;
  }
}

/** Which preloaded chunk set applies: a guest page under /e/<slug>/, or one
 *  of the platform's own front doors. */
export type EventBootRoute = 'welcome' | 'booth' | 'wall' | 'me' | 'upload' | 'challenges';
export type PlatformBootRoute = 'home' | 'login' | 'signup' | 'host';
export type BootRoute = EventBootRoute | PlatformBootRoute;

/** /e/<slug>/<segment> → route (the same component answers both spellings). */
export const EVENT_SEGMENT_ROUTES: Readonly<Record<string, EventBootRoute>> = {
  welcome: 'welcome',
  booth: 'booth',
  experience: 'booth',
  wall: 'wall',
  me: 'me',
  gallery: 'me',
  upload: 'upload',
  challenges: 'challenges',
};

/** Exact platform paths → route. */
export const PLATFORM_PATH_ROUTES: Readonly<Record<string, PlatformBootRoute>> = {
  '/': 'home',
  '/login': 'login',
  '/signup': 'signup',
  '/host': 'host',
};

export function parseEventPath(pathname: string): { slug: string; route: EventBootRoute | null } | null {
  const m = /^\/e\/([^/?#]+)(?:\/([^/?#]+))?/.exec(pathname);
  if (!m) return null;
  let slug: string;
  try { slug = decodeURIComponent(m[1]); } catch { return null; }
  const seg = m[2];
  const route = seg !== undefined && Object.prototype.hasOwnProperty.call(EVENT_SEGMENT_ROUTES, seg) ? EVENT_SEGMENT_ROUTES[seg] : null;
  return { slug, route };
}

/* ── index.html half (built by the vite plugin) ───────────────────────── */

export interface BootScriptOptions {
  supabaseUrl: string;
  anonKey: string;
  /** Absolute URLs of each route's chunk + its not-yet-loaded imports. */
  chunks: Partial<Record<BootRoute, string[]>>;
  /** Fonts the platform's own pages paint with. Event pages dress in their
   *  event's fonts, so there these would only compete with the page itself. */
  platformFonts?: string[];
  /** Theme pack id → its look (lib/firstLook.ts). */
  packs?: Record<string, FirstLookPack>;
}

/** background, text, accent, folder under /theme-packs/ ('' = no painting). */
export type FirstLookPack = readonly [bg: string, ink: string, accent: string, painting: string];

/** The first-look card's element id. */
export const FIRST_LOOK_ID = 'bw-first';
/** A page that opens sooner than this never shows the card at all. */
const FIRST_LOOK_AFTER_MS = 250;
/** Whatever happens, nobody is left looking at the card. */
const FIRST_LOOK_MAX_MS = 15_000;

/** The wall's own list query (db.fetchPostsResult with no options), as a URL. */
export function wallPostsQuery(slug: string): string {
  return `/rest/v1/posts?select=*&event_id=eq.${encodeURIComponent(slug)}&order=created_at.desc&hidden=eq.false&approved=eq.true`;
}

/** The event's own Looks, and the shared ones it links (db.fetchExperiencesResult
 *  with publishedOnly, db.fetchLinkedGlobalExperiences), as URLs. */
export function looksQueries(slug: string): readonly [own: string, linked: string] {
  const id = encodeURIComponent(slug);
  return [
    `/rest/v1/experiences?select=*&event_id=eq.${id}&order=sort_order.asc,created_at.asc&is_published=eq.true`,
    `/rest/v1/event_catalog_links?select=experiences(*)&event_id=eq.${id}`,
  ];
}

/** The settings every guest page reads as it opens (db getWallSettingsResult, getBranding). */
export const BOOT_SETTING_KEYS = ['wall', 'branding'] as const;
export type BootSettingKey = (typeof BOOT_SETTING_KEYS)[number];
export function settingsQuery(slug: string): string {
  return `/rest/v1/app_settings?select=key,value&event_id=eq.${encodeURIComponent(slug)}&key=in.(${BOOT_SETTING_KEYS.join(',')})`;
}

/** Stands in for the slug in the inline script (untouched by encodeURIComponent). */
const SLUG_SLOT = '__SLUG__';

/** Each file once, and every route as positions in that list: the routes
 *  share most of their chunks, and this sits in the HTML of every page. */
export function chunkTable(chunks: Partial<Record<BootRoute, string[]>>): { files: string[]; routes: Record<string, number[]> } {
  const files: string[] = [];
  const at = new Map<string, number>();
  const routes: Record<string, number[]> = {};
  for (const [route, list] of Object.entries(chunks)) {
    routes[route] = (list ?? []).map((f) => {
      const known = at.get(f);
      if (known !== undefined) return known;
      files.push(f);
      at.set(f, files.length - 1);
      return files.length - 1;
    });
  }
  return { files, routes };
}

/** CSS that keeps the platform background off an event route while it boots. */
export function bootStyle(): string {
  return (
    `html[${BOOT_ATTR}]{background:var(--bw-boot-bg,${BOOT_FALLBACK_BG});color-scheme:dark}` +
    `html[${BOOT_ATTR}] body,html[${BOOT_ATTR}] #root>div{background:transparent!important}` +
    // Taps go straight through the card: it must never swallow one. The picture
    // is the painting's small copy (about 20 KB), softened: the full one would
    // compete with the page's own code for the network.
    `#${FIRST_LOOK_ID}{position:fixed;inset:0;z-index:2147482000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:24px;padding:0 28px;overflow:hidden;text-align:center;font:16px Georgia,serif;pointer-events:none;background:var(--b);color:var(--f);opacity:0;transition:opacity .4s ease}` +
    `#${FIRST_LOOK_ID}[data-on]{opacity:1}` +
    `#${FIRST_LOOK_ID} img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .7s ease;filter:blur(7px);transform:scale(1.06)}` +
    `#${FIRST_LOOK_ID} img[data-on]{opacity:1}` +
    `#${FIRST_LOOK_ID}::before{content:"";position:absolute;inset:0;z-index:1;opacity:.72;background:radial-gradient(90% 46% at 50% 50%,var(--b) 30%,transparent)}` +
    `#${FIRST_LOOK_ID} p{position:relative;z-index:2;margin:0;max-width:13ch;overflow-wrap:break-word;text-wrap:balance;font:600 clamp(34px,10vw,68px)/1.04 ui-serif,"New York",Georgia,serif}` +
    `#${FIRST_LOOK_ID} i{position:relative;z-index:2;display:block;width:136px;height:3px;border-radius:9px;overflow:hidden}` +
    `#${FIRST_LOOK_ID} i::before{content:"";position:absolute;inset:0;background:var(--a);opacity:.26}` +
    `#${FIRST_LOOK_ID} i::after{content:"";position:absolute;inset:0 62% 0 0;border-radius:9px;background:var(--a);animation:bw-first-beam 1.15s ease-in-out infinite alternate}` +
    `@keyframes bw-first-beam{to{transform:translateX(164%)}}` +
    `@media (prefers-reduced-motion:reduce){#${FIRST_LOOK_ID} i::after{animation-duration:2.6s}}`
  );
}

/**
 * The inline script. ES5, self-contained, wrapped in try/catch: a failure
 * here must only ever mean "no head start", never a broken page. Mirrors
 * parseEventPath / parseBootLook / isOpaqueColor (eventBoot.test.ts runs it
 * against those to keep the two halves in step).
 */
export function bootScript(o: BootScriptOptions): string {
  const table = chunkTable(o.chunks);
  const cfg = JSON.stringify({
    u: o.supabaseUrl.replace(/\/+$/, ''),
    k: o.anonKey,
    s: EVENT_ROW_SELECT,
    p: BOOT_LOOK_PREFIX,
    a: BOOT_ATTR,
    f: BOOT_FALLBACK_BG,
    c: table.files,
    r: table.routes,
    e: EVENT_SEGMENT_ROUTES,
    q: PLATFORM_PATH_ROUTES,
    n: o.platformFonts ?? [],
    w: wallPostsQuery(SLUG_SLOT),
    g: settingsQuery(SLUG_SLOT),
    t: o.packs ?? {},
    l: looksQueries(SLUG_SLOT),
  }).replace(/</g, '\\u003c');
  return `(function(){try{var C=${cfg},H=Object.prototype.hasOwnProperty,i;
function A(rel,href,as){var n=document.createElement('link');n.rel=rel;if(as){n.as=as;n.type='font/woff2'}n.crossOrigin='';n.href=href;document.head.appendChild(n)}
function P(k){var L=k&&H.call(C.r,k)?C.r[k]:[];for(var j=0;j<L.length;j++)A('modulepreload',C.c[L[j]])}
window.__bwChunks={files:C.c,routes:C.r};
var path=location.pathname,m=/^\\/e\\/([^\\/?#]+)(?:\\/([^\\/?#]+))?/.exec(path);
if(!m){for(i=0;i<C.n.length;i++)A('preload',C.n[i],'font');
path=path.replace(/(.)\\/+$/,'$1');P(H.call(C.q,path)?C.q[path]:'');return}
var slug=decodeURIComponent(m[1]),r=document.documentElement;r.setAttribute(C.a,'');
var bg=C.f,known=0,R=${SAFE_COLOR_RE.toString()};try{var l=JSON.parse(localStorage.getItem(C.p+slug)||'null');
if(l&&R.test(l.bg)&&!/^rgba\\(.*,\\s*0?\\.\\d+\\s*\\)$/.test(l.bg)){bg=l.bg;known=1;r.style.setProperty('--bw-boot-bg',bg)}
if(l&&R.test(l.accent))r.style.setProperty('--bw-boot-accent',l.accent)}catch(e){}
var t=document.querySelector('meta[name="theme-color"]');if(t)t.setAttribute('content',bg);
var k=m[2]&&H.call(C.e,m[2])?C.e[m[2]]:'';P(k);
if(C.u&&C.k&&window.fetch&&window.Promise){
function G(q){return fetch(C.u+q+'&apikey='+encodeURIComponent(C.k)).then(function(x){return x.ok?x.json():null}).then(function(j){return Array.isArray(j)?j:null})}
var w={slug:slug};
w.p=G('/rest/v1/events?select='+encodeURIComponent(C.s)+'&slug=eq.'+encodeURIComponent(slug)).then(function(j){w.rows=j;return j},function(){w.rows=null;return null});
window.__bwEventBoot=w;
w.p.then(function(j){try{F(j&&j.length===1?j[0]:null)}catch(e){}});
function F(row){
if(!row||row.slug!==slug||row.status!=='live'||window.__bwFirstLook===0||window.top!==window.self||/[?&]ar=/.test(location.search))return;
if(document.getElementById('ar-switch-boot'))return;
if(!document.body){document.addEventListener('DOMContentLoaded',function(){F(row)});return}
var c=row.config||{},y=c.theme&&H.call(C.t,c.theme.pack)?C.t[c.theme.pack]:c.look==='beamwall'?['#262566','#ffffff','#b9b7ff','']:null,o=c.theme&&c.theme.colors||{},S=function(v,d){return typeof v==='string'&&R.test(v)?v:d};
var b=known?bg:y?S(o.brandBg,y[0]):bg,x=/^#[0-9a-f]{6}/i.test(b)?[parseInt(b.slice(1,3),16),parseInt(b.slice(3,5),16),parseInt(b.slice(5,7),16)]:b.match(/\\d+/g)||[0,0,0],lum=.3*x[0]+.59*x[1]+.11*x[2];
if(!known&&y){r.style.setProperty('--bw-boot-bg',b);if(t)t.setAttribute('content',b)}
var name=c.copy&&typeof c.copy.eventName==='string'&&c.copy.eventName.trim()||row.name;if(typeof name!=='string'||!name)return;
var d=document.createElement('div');d.id='${FIRST_LOOK_ID}';d.setAttribute('role','status');
d.style.setProperty('--b',b);d.style.setProperty('--f',y?S(o.brandFg,y[1]):lum>150?'#17151f':'#ffffff');
d.style.setProperty('--a',y?S(o.accent,y[2]):S(c.accentHexes&&c.accentHexes[0],lum>150?'#17151f':'#ffffff'));
if(y&&y[3]){var g=new Image();g.alt='';g.decoding='async';g.setAttribute('fetchpriority','high');g.onload=function(){g.setAttribute('data-on','')};
g.src='/theme-packs/'+y[3]+'/thumb.webp';d.appendChild(g)}
var h=document.createElement('p');h.textContent=name.slice(0,80);d.appendChild(h);d.appendChild(document.createElement('i'));
setTimeout(function(){if(window.__bwFirstLook===0)return;document.body.appendChild(d);d.offsetWidth;d.setAttribute('data-on','');
setTimeout(function(){if(d.parentNode)d.parentNode.removeChild(d)},${FIRST_LOOK_MAX_MS})},Math.max(0,${FIRST_LOOK_AFTER_MS}-(window.performance?performance.now():0)))}
function B(q){return{slug:slug,at:Date.now(),p:G(q.replace('${SLUG_SLOT}',encodeURIComponent(slug))).then(null,function(){return null})}}
if(k)window.__bwSettingsBoot=B(C.g);
if(k==='wall')window.__bwWallBoot=B(C.w);
if(k==='booth'||k==='welcome')window.__bwLooksBoot=[B(C.l[0]),B(C.l[1])];
}}catch(e){}})();`;
}

/* ── app half ─────────────────────────────────────────────────────────── */

interface BootPrefetch {
  slug: string;
  /** undefined = still in flight; null = failed / unusable. */
  rows?: unknown[] | null;
  p?: Promise<unknown[] | null>;
}

function bootGlobal(): { __bwEventBoot?: BootPrefetch } {
  return globalThis as unknown as { __bwEventBoot?: BootPrefetch };
}

function usableRow(rows: unknown[] | null | undefined, slug: string): Record<string, unknown> | null {
  if (!Array.isArray(rows) || rows.length !== 1) return null;
  const row = rows[0] as Record<string, unknown> | null;
  if (!row || typeof row !== 'object' || row.slug !== slug || typeof row.id !== 'string') return null;
  return row;
}

/**
 * The boot request's row for this slug if it has ALREADY arrived. NOT
 * consumed: React throws away the state of a first render that suspends (the
 * route chunk still loading), so the render that finally commits must be able
 * to read it again. EventProvider calls discardBootRow once it has committed.
 * A missing row is not an answer: a draft is invisible to the anon request
 * but visible to its signed-in host, so "no row" always falls back to the
 * app's own (session-carrying) query.
 */
export function peekBootRowSync(slug: string): Record<string, unknown> | null {
  const w = bootGlobal().__bwEventBoot;
  if (!w || w.slug !== slug || w.rows === undefined) return null;
  return usableRow(w.rows, slug);
}

/** Forget the boot answer, so a later retry / refreshConfig asks the network. */
export function discardBootRow(): void {
  delete bootGlobal().__bwEventBoot;
}

/** Same, waiting for the boot request if it is still in flight. Consumed once,
 *  so a retry or refreshConfig always asks the network again. */
export async function takeBootRow(slug: string): Promise<Record<string, unknown> | null> {
  const g = bootGlobal();
  const w = g.__bwEventBoot;
  if (!w || w.slug !== slug) return null;
  delete g.__bwEventBoot;
  try {
    const rows = w.rows !== undefined ? w.rows : await w.p;
    return usableRow(rows ?? null, slug);
  } catch {
    return null;
  }
}

interface ListBoot {
  slug: string;
  /** When the request left, ms. */
  at: number;
  p: Promise<unknown[] | null>;
}

/** Past this age the page asks again: these answers were read for THIS page load. */
export const BOOT_LIST_MAX_AGE_MS = 20_000;

/**
 * The wall photos the boot script asked for, once, for the first list read of
 * this page load. null = nothing usable, ask the network. An EMPTY list also
 * counts as nothing usable: the boot request is anonymous, and a host looking
 * at their own unpublished event may see photos that it could not.
 */
export async function takeBootPosts(slug: string, now: number = Date.now()): Promise<Record<string, unknown>[] | null> {
  const g = globalThis as unknown as { __bwWallBoot?: ListBoot };
  const w = g.__bwWallBoot;
  if (!w) return null;
  delete g.__bwWallBoot;
  if (w.slug !== slug || now - w.at > BOOT_LIST_MAX_AGE_MS) return null;
  try {
    const rows = await w.p;
    if (!Array.isArray(rows) || rows.length === 0) return null;
    const ok = rows.every((x) => typeof x === 'object' && x !== null && (x as { event_id?: unknown }).event_id === slug);
    return ok ? (rows as Record<string, unknown>[]) : null;
  } catch {
    return null;
  }
}

/**
 * The Looks the boot script asked for, once each: the event's own (0) or the
 * shared ones linked to it (1). Unlike the photos, an empty list IS an answer
 * (most events link nothing, and these reads are the same for everybody on a
 * live event), so long as it is only used where published Looks are wanted.
 */
export async function takeBootLooks(slug: string, which: 0 | 1, now: number = Date.now()): Promise<Record<string, unknown>[] | null> {
  const pair = (globalThis as unknown as { __bwLooksBoot?: (ListBoot | null)[] }).__bwLooksBoot;
  const w = pair?.[which];
  if (!pair || !w) return null;
  pair[which] = null;
  if (w.slug !== slug || now - w.at > BOOT_LIST_MAX_AGE_MS) return null;
  try {
    const rows = await w.p;
    return Array.isArray(rows) && rows.every((x) => typeof x === 'object' && x !== null) ? (rows as Record<string, unknown>[]) : null;
  } catch {
    return null;
  }
}

const settingTakenKeys = new WeakMap<ListBoot, Set<string>>();

/**
 * One of the settings the boot script asked for, once per key. undefined = no
 * answer, ask the network; that includes a setting with no row, because the
 * boot request is anonymous and a host may be allowed to see more.
 */
export async function takeBootSetting(slug: string, key: string, now: number = Date.now()): Promise<unknown> {
  const w = (globalThis as unknown as { __bwSettingsBoot?: ListBoot }).__bwSettingsBoot;
  if (!w || w.slug !== slug || now - w.at > BOOT_LIST_MAX_AGE_MS) return undefined;
  const taken = settingTakenKeys.get(w) ?? new Set<string>();
  if (taken.has(key) || !(BOOT_SETTING_KEYS as readonly string[]).includes(key)) return undefined;
  settingTakenKeys.set(w, taken.add(key));
  try {
    const rows = await w.p;
    const row = rows?.find((r) => typeof r === 'object' && r !== null && (r as { key?: unknown }).key === key) as { value?: unknown } | undefined;
    return row?.value ?? undefined;
  } catch {
    return undefined;
  }
}

/** The event's theme is on the page (or an error screen is): hand the
 *  background back to the app's own CSS. */
export function endEventBoot(): void {
  try {
    const r = document.documentElement;
    r.removeAttribute(BOOT_ATTR);
    r.style.removeProperty('--bw-boot-bg');
    r.style.removeProperty('--bw-boot-accent');
  } catch { /* no DOM */ }
}

/**
 * The page is on screen (or an error screen is): fade the first look away, and
 * stop a late one from appearing. Safe to call any number of times.
 */
export function endFirstLook(): void {
  try {
    const g = globalThis as unknown as { __bwFirstLook?: 0 };
    g.__bwFirstLook = 0;
    const el = document.getElementById(FIRST_LOOK_ID);
    if (el === null || el.dataset.leaving !== undefined) return;
    el.dataset.leaving = '';
    // A beat for the page's own entrance to begin underneath.
    setTimeout(() => {
      el.removeAttribute('data-on');
      setTimeout(() => el.remove(), 450);
    }, 120);
  } catch { /* no DOM */ }
}

/** Remember how this event looks, so the next visit boots in its colours. */
export function rememberBootLook(slug: string): void {
  try {
    const bg = getComputedStyle(document.body).backgroundColor;
    if (!isOpaqueColor(bg)) return;
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--color-accent').trim();
    const look: BootLook = { bg, accent: isSafeColor(accent) ? accent : null };
    localStorage.setItem(BOOT_LOOK_PREFIX + slug, JSON.stringify(look));
  } catch { /* private mode / no DOM: next visit boots neutral */ }
}
