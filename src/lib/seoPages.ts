/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Crawler-readable copies of the public marketing pages, written at build
 * time (scripts/vitePrerender.ts) — pure, no React, no DOM.
 *
 * WHY: the app is a client-rendered SPA, so every URL used to answer with
 * the same shell whose body is `<div id="root"></div>`. The crawlers behind
 * AI answers (GPTBot / OAI-SearchBot, ClaudeBot, PerplexityBot) fetch HTML
 * and do not run JavaScript, so the homepage copy, the FAQ and every guide
 * were invisible to them. Google renders JavaScript; they do not.
 *
 * WHAT: for each public page, the same shell with
 *   - its own <title>, description, Open Graph text, canonical and og:url;
 *   - its text inside #root as plain semantic HTML (headings, lists, links),
 *     built from the SAME content modules the page renders (brandLanding,
 *     homeFaq, plans, guidesContent), so a copy or price change re-words
 *     this too instead of leaving a stale promise for a crawler.
 * React's createRoot clears #root on its first commit, so people never see
 * this copy as a second page: it sits in a visually-hidden box until the app
 * replaces it with the real page (same words, so it is not cloaking — every
 * client gets the same HTML). The homepage FAQ's JSON-LD rides inside that
 * box for the same reason: BeamyPage renders its own once it mounts, so a
 * browser never ends up with two FAQPage blocks.
 *
 * Legal pages are NOT here: their text lives inside Legal.tsx, not a data
 * module, and copying it would make a second source of truth.
 */
import { FAQ_COPY, faqItems, faqJsonLd } from './homeFaq';
import { HERO, HERO_HEADLINE, STORY_COPY, STORY_STEPS, beamyPlanCards, pricingSection } from './brandLanding';
import {
  FEATURE_FILMS, FEATURE_FILMS_COPY, FRAME_PACK_BY_ID, GUIDES, GUIDE_ORDER, PROMPT_CARD_BY_ID,
  TOOL_CARD_BY_NAME, type GuideBlock, type GuideDoc,
} from './guidesContent';
import { SITE_ORIGIN } from './usePageTitle';

/** A page the build writes a crawler-readable copy of. */
export interface SeoPage {
  /** The public URL path ("/", "/guides", "/guides/first-event"). */
  path: string;
  /** Where the copy is written, relative to dist/ (served via a 200 rewrite). */
  file: string;
  title: string;
  description: string;
  /** Inner HTML of the snapshot (already escaped). */
  body: string;
}

/** The shell's own markers. The build fails if the shell ever loses one. */
export const ROOT_MARKER = '<div id="root"></div>';
const TITLE_RE = /<title>[^<]*<\/title>/;
const DESC_RE = /<meta name="description" content="[^"]*" \/>/;
const OG_TITLE_RE = /<meta property="og:title" content="[^"]*" \/>/;
const OG_DESC_RE = /<meta property="og:description" content="[^"]*" \/>/;

/** Folder the copies are written to, under dist/. Never a real route. */
export const SEO_DIR = '_p';

export function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const p = (s: string) => `<p>${esc(s)}</p>`;
const a = (href: string, label: string) => `<a href="${esc(href)}">${esc(label)}</a>`;

/** The site-wide links every copy carries, so a crawler can reach the rest. */
function siteNav(): string {
  return `<nav>${[
    a('/', 'Beamwall'),
    a('/guides', 'Guides'),
    a('/signup', HERO.primary),
    a('/login', 'Sign in'),
  ].join(' · ')}</nav>`;
}

function siteFooter(): string {
  return `<footer><p>${[
    a('/guides', 'Guides'),
    a('/privacy', 'Privacy'),
    a('/terms', 'Terms'),
  ].join(' · ')}</p></footer>`;
}

/** "January 6, 2027" in US Eastern, the zone the holiday deal is set in. */
function dealDate(iso: string): string {
  // The sale ends at 05:00Z (midnight Eastern); show the last full day.
  const d = new Date(new Date(iso).getTime() - 1);
  return d.toLocaleDateString('en-US', { timeZone: 'America/New_York', year: 'numeric', month: 'long', day: 'numeric' });
}

function homeBody(): string {
  const pricing = pricingSection();
  const plans = beamyPlanCards()
    .map((c) => {
      const deal = c.deal ? ` (${c.deal.label}: was ${c.deal.wasPrice}, until ${dealDate(c.deal.endsAt)})` : '';
      return `<li><h3>${esc(c.name)}: ${esc(c.price)} ${esc(c.unit)}${esc(deal)}</h3>${p(c.blurb)}<ul>${c.features
        .map((f) => `<li>${esc(f)}</li>`)
        .join('')}</ul></li>`;
    })
    .join('');
  const faq = faqItems()
    .map((f) => `<h3>${esc(f.q)}</h3>${f.a.map(p).join('')}`)
    .join('');
  return [
    siteNav(),
    '<main>',
    `<h1>${esc(HERO_HEADLINE)}</h1>`,
    p(`${HERO.line}. ${HERO.sub}`),
    p(HERO.note),
    `<p>${a('/signup', HERO.primary)}</p>`,
    `<section><h2>${esc(STORY_COPY.heading)}</h2><ol>${STORY_STEPS.map(
      (s) => `<li><h3>${esc(s.title)}</h3>${p(s.body)}</li>`,
    ).join('')}</ol></section>`,
    `<section><h2>${esc(pricing.heading)}</h2>${p(pricing.intro)}<ul>${plans}</ul>${p(pricing.fairUse)}${p(pricing.pro)}</section>`,
    `<section><h2>${esc(FAQ_COPY.heading)}</h2>${faq}</section>`,
    '</main>',
    siteFooter(),
    `<script type="application/ld+json">${faqJsonLd()}</script>`,
  ].join('');
}

/** Same words as GuideHub's hero (kept in step by seoPages.test.ts). */
export const GUIDES_HUB = {
  title: 'Guides · Beamwall',
  heading: 'Everything you need to throw the best-looking party in the room',
  intro:
    'Short, practical walkthroughs — how to get your event live in minutes with ready-made frames and no design skills, and how to run the night without touching a thing. Teams with the Studio add-on will find how to design their own frames and props here too. Free frames and copy-paste prompts included.',
  /** Same as Guides.tsx usePageMeta for the hub. */
  description:
    'Visual Beamwall guides for hosts: run your first event, make a frame, add 3D props and get the most out of your night.',
} as const;

function guidesHubBody(): string {
  const cards = GUIDE_ORDER.map((slug) => {
    const g = GUIDES[slug];
    return `<li><h2>${a(`/guides/${g.slug}`, g.title)}</h2>${p(g.hook)}</li>`;
  }).join('');
  const films = FEATURE_FILMS.map((f) => `<li><h3>${esc(f.title)}</h3>${p(f.hook)}</li>`).join('');
  return [
    siteNav(),
    '<main>',
    `<h1>${esc(GUIDES_HUB.heading)}</h1>`,
    p(GUIDES_HUB.intro),
    `<ul>${cards}</ul>`,
    `<section><h2>${esc(FEATURE_FILMS_COPY.title)}</h2>${p(FEATURE_FILMS_COPY.blurb)}<ul>${films}</ul></section>`,
    '</main>',
    siteFooter(),
  ].join('');
}

/** One guide block as text. Exhaustive over GuideBlock['kind']. */
export function blockHtml(b: GuideBlock): string {
  switch (b.kind) {
    case 'prose':
      return `${b.title ? `<h2>${esc(b.title)}</h2>` : ''}${b.body.map(p).join('')}`;
    case 'steps':
      return `<h2>${esc(b.title)}</h2><ol>${b.steps
        .map((s) => `<li><h3>${esc(s.title)}</h3>${p(s.body)}${s.tip ? p(`Tip: ${s.tip}`) : ''}</li>`)
        .join('')}</ol>`;
    case 'screens':
      return `<h2>${esc(b.title)}</h2>${p(b.blurb)}<ul>${b.items.map((i) => `<li>${esc(i.caption)}</li>`).join('')}</ul>`;
    case 'film':
      return `<h2>${esc(b.title)}</h2>${p(b.caption)}`;
    case 'prompts':
      return `<h2>${esc(b.title)}</h2>${p(b.blurb)}<ul>${b.cardIds
        .map((id) => PROMPT_CARD_BY_ID[id])
        .filter((c) => c !== undefined)
        .map((c) => `<li>${esc(c.label)}</li>`)
        .join('')}</ul>`;
    case 'downloads':
      return `<h2>${esc(b.title)}</h2>${p(b.blurb)}<ul>${b.entryIds
        .map((id) => FRAME_PACK_BY_ID[id])
        .filter((e) => e !== undefined)
        .map((e) => `<li>${esc(e.title)}: ${esc(e.blurb)}</li>`)
        .join('')}</ul>`;
    case 'tools':
      return `<h2>${esc(b.title)}</h2>${p(b.blurb)}<ul>${b.toolNames
        .map((n) => TOOL_CARD_BY_NAME[n])
        .filter((t) => t !== undefined)
        .map((t) => `<li>${esc(t.name)} (${esc(t.cost)}): ${esc(t.blurb)}</li>`)
        .join('')}</ul>`;
    case 'hotspots':
      return `<h2>${esc(b.title)}</h2>${p(b.blurb)}`;
    case 'spec':
      return `<h2>${esc(b.title)}</h2><ul>${b.rows
        .map((r) => `<li>${esc(r.label)}: ${esc(r.value)}. ${esc(r.why)}</li>`)
        .join('')}</ul>`;
    case 'callout':
      return `<aside><h2>${esc(b.title)}</h2>${p(b.body)}</aside>`;
    case 'cta':
      return `<p>${a(b.to, b.label)}</p>${p(b.blurb)}`;
  }
}

function guideBody(doc: GuideDoc): string {
  return [
    siteNav(),
    '<main><article>',
    `<p>${esc(doc.eyebrow)} · ${doc.minutes} min read</p>`,
    `<h1>${esc(doc.title)}</h1>`,
    p(doc.hook),
    ...doc.blocks.map(blockHtml),
    '</article>',
    `<p>${a('/guides', 'All guides')}</p>`,
    '</main>',
    siteFooter(),
  ].join('');
}

/** Same title and description the homepage's shell carries. */
export const HOME_TITLE = 'Beamwall · Your immersive virtual photo booth';
export const HOME_DESCRIPTION =
  'An immersive virtual photo booth on every guest phone. Think Snapchat and Instagram, in the browser with no sign-in. Every shot beams to your live wall. Free to start.';

/** Every page the build writes a copy of, homepage first. */
export function seoPages(): SeoPage[] {
  return [
    { path: '/', file: `${SEO_DIR}/index.html`, title: HOME_TITLE, description: HOME_DESCRIPTION, body: homeBody() },
    {
      path: '/guides',
      file: `${SEO_DIR}/guides.html`,
      title: GUIDES_HUB.title,
      description: GUIDES_HUB.description,
      body: guidesHubBody(),
    },
    ...GUIDE_ORDER.map((slug) => {
      const g = GUIDES[slug];
      return {
        path: `/guides/${g.slug}`,
        file: `${SEO_DIR}/guides-${g.slug}.html`,
        // Same as Guides.tsx usePageTitle / usePageMeta for a guide.
        title: `${g.title} · Beamwall guides`,
        description: g.hook,
        body: guideBody(g),
      };
    }),
  ];
}

/** Visually hidden, still in the document (screen readers, text extraction). */
const SEO_STYLE =
  '<style>.bw-seo{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);border:0}</style>';

function replaceOnce(html: string, re: RegExp, next: string, what: string): string {
  if (!re.test(html)) throw new Error(`seoPages: the HTML shell has no ${what}`);
  return html.replace(re, () => next);
}

/** The shell, re-headed and filled for one page. Throws on a shell it does not recognise. */
export function renderSeoPage(shell: string, page: SeoPage): string {
  const url = `${SITE_ORIGIN}${page.path}`;
  let html = shell;
  html = replaceOnce(html, TITLE_RE, `<title>${esc(page.title)}</title>`, '<title>');
  html = replaceOnce(html, DESC_RE, `<meta name="description" content="${esc(page.description)}" />`, 'meta description');
  html = replaceOnce(html, OG_TITLE_RE, `<meta property="og:title" content="${esc(page.title)}" />`, 'og:title');
  html = replaceOnce(html, OG_DESC_RE, `<meta property="og:description" content="${esc(page.description)}" />`, 'og:description');
  if (!html.includes('</head>')) throw new Error('seoPages: the HTML shell has no </head>');
  html = html.replace(
    '</head>',
    () => `<link rel="canonical" href="${esc(url)}" />\n    <meta property="og:url" content="${esc(url)}" />\n    ${SEO_STYLE}\n  </head>`,
  );
  if (html.split(ROOT_MARKER).length !== 2) throw new Error('seoPages: the HTML shell needs exactly one empty #root');
  return html.replace(ROOT_MARKER, () => `<div id="root"><div class="bw-seo">${page.body}</div></div>`);
}

/**
 * Netlify rewrites (200, forced) from each public path to its copy. Written
 * to dist/_redirects, which Netlify reads BEFORE netlify.toml's rules, so
 * these win over the SPA fallback; every other path still gets the shell.
 */
export function seoRedirects(pages: SeoPage[]): string {
  const lines = ['# Generated by scripts/vitePrerender.ts (src/lib/seoPages.ts). Do not edit.'];
  for (const pg of pages) {
    lines.push(`${pg.path}  /${pg.file}  200!`);
    if (pg.path !== '/') lines.push(`${pg.path}/  /${pg.file}  200!`);
  }
  return `${lines.join('\n')}\n`;
}

/** /llms.txt: a short, honest map of the site in Markdown (llmstxt.org). */
export function llmsTxt(pages: SeoPage[]): string {
  const home = pages.find((pg) => pg.path === '/');
  const guides = pages.filter((pg) => pg.path.startsWith('/guides/'));
  return [
    '# Beamwall',
    '',
    `> ${home?.description ?? HOME_DESCRIPTION}`,
    '',
    'Beamwall is a virtual event photo booth that runs in the guest\'s phone browser. Hosts create an event, guests scan one QR code (no app, no sign-in), dress up in augmented-reality Looks (Frames, 3D Props, face Paint, Effects), and every photo or video appears on a live photo wall. Photo challenges and digital keepsakes are included. The first event is free.',
    '',
    '## Pages',
    '',
    `- [Home](${SITE_ORIGIN}/): what Beamwall does, how it works, pricing and FAQ`,
    `- [Guides](${SITE_ORIGIN}/guides): visual walkthroughs for hosts`,
    ...guides.map((g) => `- [${g.title.replace(/ · Beamwall guides$/, '')}](${SITE_ORIGIN}${g.path}): ${g.description}`),
    `- [Create a free event](${SITE_ORIGIN}/signup)`,
    `- [Privacy](${SITE_ORIGIN}/privacy)`,
    `- [Terms](${SITE_ORIGIN}/terms)`,
    '',
  ].join('\n');
}
