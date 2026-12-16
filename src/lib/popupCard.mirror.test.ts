/**
 * The edge functions keep their own copies of the pop-up card rules (Deno
 * cannot import src/). This pins each copy to lib/popupCard.ts, so changing
 * an ink, a font, a limit or the unlock price in one place without the other
 * goes red here instead of silently rejecting signers or mischarging hosts.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  INK_MAX_BYTES,
  SHOWPIECE_UNLOCK_CREDITS,
  SIGN_FONTS,
  SIGN_INKS,
  VOICE_MAX_BYTES,
  VOICE_MAX_SEC,
} from './popupCard';

const fn = (name: string) => readFileSync(resolve(__dirname, `../../supabase/functions/${name}/index.ts`), 'utf8');
const contribute = fn('card-contribute');
const publish = fn('card-publish');

/** `const NAME = [ 'a', 'b' ];` → ['a', 'b'] */
function stringList(src: string, name: string): string[] {
  const m = src.match(new RegExp(`const ${name} = \\[([^\\]]*)\\]`));
  if (!m) throw new Error(`${name} not found`);
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
}

/** `const NAME = <arithmetic>;` evaluated (digits, * and spaces only). */
function numberConst(src: string, name: string): number {
  const m = src.match(new RegExp(`const ${name} = ([0-9_ *]+);`));
  if (!m) throw new Error(`${name} not found`);
  return m[1]
    .replace(/_/g, '')
    .split('*')
    .map((p) => Number(p.trim()))
    .reduce((a, b) => a * b, 1);
}

describe('pop-up card rules: edge-function mirrors', () => {
  it('card-contribute accepts exactly the client inks and fonts', () => {
    expect(stringList(contribute, 'STYLE_INKS')).toEqual(SIGN_INKS.map((i) => i.id));
    expect(stringList(contribute, 'STYLE_FONTS')).toEqual(SIGN_FONTS.map((f) => f.id));
  });
  it('card-contribute enforces the client size and length limits', () => {
    expect(numberConst(contribute, 'MAX_INK_BYTES')).toBe(INK_MAX_BYTES);
    expect(numberConst(contribute, 'MAX_VOICE_BYTES')).toBe(VOICE_MAX_BYTES);
    expect(numberConst(contribute, 'VOICE_MAX_SEC')).toBe(VOICE_MAX_SEC);
  });
  it('card-publish charges the price the host is shown', () => {
    expect(numberConst(publish, 'SHOWPIECE_UNLOCK_CREDITS')).toBe(SHOWPIECE_UNLOCK_CREDITS);
  });
});
