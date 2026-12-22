import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Every stylesheet under src/. */
function sheets(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sheets(path);
    return e.name.endsWith('.css') ? [path] : [];
  });
}

/** Rules that write the standard property first. The minifier then keeps only
 *  the prefixed one, which Chrome and Android ignore: glass with no blur. */
export function glassWrittenBackwards(css: string): string[] {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return Array.from(plain.matchAll(/[^{}]*\{[^{}]*\}/g), (m) => m[0]).filter((rule) => {
    const standard = rule.search(/(?<!-)backdrop-filter\s*:/);
    const prefixed = rule.lastIndexOf('-webkit-backdrop-filter');
    return standard !== -1 && prefixed > standard;
  });
}

describe('glass stays frosted on every phone', () => {
  it('spots the order that loses the blur', () => {
    expect(glassWrittenBackwards('.a{backdrop-filter:blur(2px);-webkit-backdrop-filter:blur(2px)}')).toHaveLength(1);
    expect(glassWrittenBackwards('.a{-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px)}')).toHaveLength(0);
  });

  it('writes the standard property last in every stylesheet', () => {
    const files = sheets(join(process.cwd(), 'src'));
    expect(files.length).toBeGreaterThan(3);
    const wrong = files.flatMap((f) => glassWrittenBackwards(readFileSync(f, 'utf8')).map((r) => `${f}: ${r.trim().slice(0, 80)}`));
    expect(wrong).toEqual([]);
  });
});
