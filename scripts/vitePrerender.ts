/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Build half of src/lib/seoPages.ts: after the bundle is written, copies the
 * final index.html once per public page with that page's head and text, and
 * writes dist/_redirects (forced 200 rewrites to those copies) and
 * dist/llms.txt. Platform builds only: a VITE_EVENT (frozen legacy) build
 * writes nothing, so the three event sites stay byte-identical.
 *
 * Any surprise (a shell marker gone, a write failing) fails the build: a
 * silent skip would ship the blank-to-crawlers site again with nobody told.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import { llmsTxt, renderSeoPage, seoPages, seoRedirects } from '../src/lib/seoPages';

export function beamwallPrerender(legacy: boolean): Plugin {
  let outDir = 'dist';
  return {
    name: 'beamwall-prerender',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    writeBundle: {
      sequential: true,
      order: 'post',
      handler() {
        if (legacy) return;
        const shellPath = path.join(outDir, 'index.html');
        if (!existsSync(shellPath)) throw new Error(`beamwall-prerender: ${shellPath} was not written`);
        const shell = readFileSync(shellPath, 'utf8');
        const pages = seoPages();
        for (const page of pages) {
          const file = path.join(outDir, page.file);
          mkdirSync(path.dirname(file), { recursive: true });
          writeFileSync(file, renderSeoPage(shell, page));
        }
        const redirects = path.join(outDir, '_redirects');
        if (existsSync(redirects)) throw new Error('beamwall-prerender: dist/_redirects already exists; merge the rules instead of overwriting them');
        writeFileSync(redirects, seoRedirects(pages));
        writeFileSync(path.join(outDir, 'llms.txt'), llmsTxt(pages));
      },
    },
  };
}
