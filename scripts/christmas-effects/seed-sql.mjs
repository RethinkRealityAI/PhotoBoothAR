#!/usr/bin/env node
/**
 * SQL for the Christmas gesture Effects (effects.json) as experiences rows:
 * a seasonal shader (src/lib/shaders.ts) plus a face-cue burst
 * (src/lib/burstFx.ts). Same row shape as scripts/motion-frames/seed-sql.mjs.
 *
 *   node scripts/christmas-effects/seed-sql.mjs --event <slug>   → rows on one event (preview/test)
 *   node scripts/christmas-effects/seed-sql.mjs --library        → shared-library rows (is_global), Christmas shelf
 *
 * Face cues only (smile / mouthOpen / wink / browRaise): guest booths run with
 * hand tracking off. Prints SQL; it never touches a database.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const effects = JSON.parse(readFileSync(join(here, 'effects.json'), 'utf8'));
const args = process.argv.slice(2);
const library = args.includes('--library');
const at = args.indexOf('--event');
const event = library ? null : at >= 0 ? args[at + 1] : undefined;
if (!library && !event) throw new Error('pass --event <slug> or --library');

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
let sort = 520;
const rows = Object.entries(effects).map(([id, e]) => {
  const triggers = e.triggers.map((t, i) => ({ id: `fx-${id}-t${i}`, ...t }));
  return { name: e.name, config: { shader: { shaderId: e.shaderId }, triggers }, category: e.category, sort: sort++ };
});

const sql = rows.map((r) => {
  const cat = `(select id from library_categories where slug = ${q(r.category)})`;
  return `insert into experiences (name, kind, asset_url, thumbnail_url, config, is_published, featured, sort_order, event_id, is_global, source${library ? ', library_category_id, library_access' : ''})
values (${q(r.name)}, 'shader', null, null, ${q(JSON.stringify(r.config))}::jsonb, true, false, ${r.sort}, ${library ? 'null' : q(event)}, ${library}, 'upload'${library ? `, ${cat}, 'everyone'` : ''});`;
}).join('\n');
process.stdout.write(sql + '\n');
