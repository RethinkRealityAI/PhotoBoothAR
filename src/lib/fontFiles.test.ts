import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/* Google Fonts serves one variable file for every weight of a family. Saved
 * under one name per weight, a phone downloads the same 47 KB once per weight
 * used on the page, at the highest priority, ahead of everything a guest sees. */
describe('self-hosted fonts', () => {
  for (const css of ['fonts.css', 'theme-packs.css']) {
    it(`${css}: no two names for the same bytes`, () => {
      const used = new Set([...readFileSync(`public/fonts/${css}`, 'utf8').matchAll(/url\((\/fonts\/[^)]+)\)/g)].map((m) => m[1]));
      expect(used.size).toBeGreaterThan(0);
      const byHash = new Map<string, string>();
      for (const url of used) {
        const hash = createHash('md5').update(readFileSync(`public${url}`)).digest('hex');
        expect(byHash.get(hash), `${url} is the same file`).toBeUndefined();
        byHash.set(hash, url);
      }
    });
  }
});
