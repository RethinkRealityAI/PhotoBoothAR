import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  GUIDES_HUB, HOME_DESCRIPTION, HOME_TITLE, ROOT_MARKER, blockHtml, esc, llmsTxt, renderSeoPage, seoPages, seoRedirects,
} from './seoPages';
import { faqItems } from './homeFaq';
import { GUIDES, GUIDE_ORDER } from './guidesContent';
import { STORY_STEPS } from './brandLanding';

const read = (rel: string) => readFileSync(path.resolve(process.cwd(), rel), 'utf8');
const shell = read('index.html');

/** Visible text of an HTML fragment: tags out, entities back, spaces collapsed. */
function text(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

describe('seoPages: which pages', () => {
  it('covers the homepage, the guides hub and every guide, each once', () => {
    const paths = seoPages().map((p) => p.path);
    expect(paths).toEqual(['/', '/guides', ...GUIDE_ORDER.map((s) => `/guides/${s}`)]);
    expect(new Set(seoPages().map((p) => p.file)).size).toBe(paths.length);
  });

  it('only copies pages the sitemap already lists', () => {
    const listed = [...read('public/sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
    for (const p of seoPages()) expect(listed).toContain(p.path);
  });
});

describe('seoPages: words match the pages', () => {
  it('homepage title and description are the shell\'s own', () => {
    expect(shell).toContain(`<title>${HOME_TITLE}</title>`);
    expect(shell).toContain(`<meta name="description" content="${HOME_DESCRIPTION}" />`);
  });

  it('the guides hub copy is GuideHub\'s and Guides.tsx\'s', () => {
    const hub = text(read('src/components/guides/GuideHub.tsx'));
    expect(hub).toContain(GUIDES_HUB.heading);
    expect(hub).toContain(GUIDES_HUB.intro);
    expect(read('src/pages/Guides.tsx').replace(/\s+/g, ' ')).toContain(`'${GUIDES_HUB.description}'`);
  });

  it('the homepage copy carries every step, every plan and every FAQ answer', () => {
    const home = seoPages()[0];
    const t = text(home.body);
    for (const s of STORY_STEPS) expect(t).toContain(s.title);
    for (const f of faqItems()) {
      expect(t).toContain(f.q);
      for (const para of f.a) expect(t).toContain(para);
    }
    for (const name of ['Free', 'Event Pass', 'Beamwall Plus']) expect(t).toContain(name);
    expect(home.body).toContain('"@type":"FAQPage"');
  });

  it('every guide copy carries its title, hook and every block, of every kind', () => {
    for (const slug of GUIDE_ORDER) {
      const g = GUIDES[slug];
      const page = seoPages().find((p) => p.path === `/guides/${slug}`)!;
      const t = text(page.body);
      expect(t).toContain(g.title);
      expect(t).toContain(g.hook);
      for (const b of g.blocks) {
        expect(blockHtml(b).length).toBeGreaterThan(0);
        if (b.kind === 'steps') for (const s of b.steps) expect(t).toContain(s.title);
        if (b.kind === 'prose') for (const para of b.body) expect(t).toContain(para);
      }
    }
  });
});

describe('renderSeoPage', () => {
  const home = seoPages()[0];
  const guide = seoPages()[2];

  it('re-heads the shell for the page', () => {
    const html = renderSeoPage(shell, guide);
    expect(html.match(/<title>/g)).toHaveLength(1);
    expect(html).toContain(`<title>${esc(guide.title)}</title>`);
    expect(html).toContain(`<link rel="canonical" href="https://beamwall.app${guide.path}" />`);
    expect(html).toContain(`<meta property="og:url" content="https://beamwall.app${guide.path}" />`);
    expect(html).toContain(`<meta name="description" content="${esc(guide.description)}" />`);
    expect(html.match(/<meta name="description"/g)).toHaveLength(1);
    expect(html.match(/<link rel="canonical"/g)).toHaveLength(1);
  });

  it('fills #root with the page text, inside the visually-hidden box', () => {
    const html = renderSeoPage(shell, home);
    expect(html).not.toContain(ROOT_MARKER);
    expect(html).toContain(`<div id="root"><div class="bw-seo">${home.body}</div></div>`);
    expect(html).toContain('.bw-seo{position:absolute');
  });

  it('leaves the rest of the shell alone (scripts, Organization data)', () => {
    const html = renderSeoPage(shell, home);
    expect(html).toContain('"@type": "SoftwareApplication"');
    expect(html.match(/<script/g)!.length).toBe(shell.match(/<script/g)!.length + 1); // + the FAQ data
  });

  it('fails loudly on a shell it does not recognise', () => {
    expect(() => renderSeoPage(shell.replace(ROOT_MARKER, '<div id="root"> </div>'), home)).toThrow(/#root/);
    expect(() => renderSeoPage(shell.replace(/<title>[^<]*<\/title>/, ''), home)).toThrow(/<title>/);
    expect(() => renderSeoPage(shell.replace(/<meta name="description"[^>]*>/, ''), home)).toThrow(/description/);
  });

  it('escapes page text, so copy can never open a tag', () => {
    const html = renderSeoPage(shell, { ...home, title: 'A <b>"x"</b> & y', body: '' });
    expect(html).toContain('<title>A &lt;b&gt;&quot;x&quot;&lt;/b&gt; &amp; y</title>');
    expect(esc(`<script>'`)).toBe('&lt;script&gt;&#39;');
  });

  it('a "$" in page text is not read as a replacement pattern', () => {
    const html = renderSeoPage(shell, { ...home, title: 'Only $& $1', body: '<p>$29 $\'</p>' });
    expect(html).toContain('<title>Only $&amp; $1</title>');
    expect(html).toContain('<p>$29 $\'</p>');
  });
});

describe('seoRedirects / llmsTxt', () => {
  it('rewrites each path (and its trailing-slash twin) to its copy, forced', () => {
    const r = seoRedirects(seoPages());
    expect(r).toContain('/  /_p/index.html  200!\n');
    expect(r).not.toContain('//  ');
    for (const p of seoPages().slice(1)) {
      expect(r).toContain(`${p.path}  /${p.file}  200!\n`);
      expect(r).toContain(`${p.path}/  /${p.file}  200!\n`);
    }
  });

  it('llms.txt links every copied page by its public URL', () => {
    const t = llmsTxt(seoPages());
    expect(t.startsWith('# Beamwall\n')).toBe(true);
    for (const p of seoPages()) expect(t).toContain(`(https://beamwall.app${p.path})`);
  });
});
