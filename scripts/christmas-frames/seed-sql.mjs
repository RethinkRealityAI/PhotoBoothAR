#!/usr/bin/env node
/**
 * SQL for the Christmas Frames (manifest.json) as experiences rows.
 *
 *   node scripts/christmas-frames/seed-sql.mjs --event <slug>   → rows on one event (preview/test)
 *   node scripts/christmas-frames/seed-sql.mjs --library        → shared-library rows (is_global, 'christmas')
 *
 * Asset URLs are site-relative (/library/christmas/...), like the motion
 * frames and the starters, so they resolve on whichever deploy serves the
 * booth. Frames with a manifest `lettering` carry it at config level, where
 * the booth reads it (Booth.tsx normalizeGuestLettering): 'guestName' asks the
 * guest for their name, 'eventText' prints the host's line for their event
 * (events.config.arContent.frameText[<row id>], lib/frameText.ts).
 *
 * Idempotent: each insert is skipped when a row with the same name and asset
 * already exists in the same scope.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const frames = JSON.parse(readFileSync(join(here, 'manifest.json'), 'utf8'));
const args = process.argv.slice(2);
const library = args.includes('--library');
const event = library ? null : args[args.indexOf('--event') + 1];
if (!library && (!event || args.indexOf('--event') < 0)) throw new Error('pass --event <slug> or --library');

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const T0 = { scale: 1, x: 0, y: 0, rotation: 0 };
let sort = 110;
const sql = Object.entries(frames).map(([id, f]) => {
  const url = (file) => `/library/christmas/${id}/${file}.webp`;
  const layers = f.layers.map((l, i) => {
    const layer = { id: `xf-${id}-${i}`, kind: 'border', name: l.name, opacity: 1, asset_url: url(l.file), transform: T0 };
    for (const k of ['animation', 'intro', 'introDelayMs', 'pivot']) if (l[k] !== undefined) layer[k] = l[k];
    return layer;
  });
  const config = { layers, opacity: 1, transform: T0, ...(f.lettering ? { lettering: f.lettering } : {}) };
  const cat = `(select id from library_categories where slug = ${q(f.category)})`;
  const scope = library ? 'is_global and event_id is null' : `event_id = ${q(event)}`;
  return `insert into experiences (name, kind, asset_url, thumbnail_url, config, is_published, featured, sort_order, event_id, is_global, source${library ? ', library_category_id, library_access' : ''})
select ${q(f.name)}, 'border', ${q(url('flat'))}, ${q(url('thumb'))}, ${q(JSON.stringify(config))}::jsonb, true, false, ${sort++}, ${library ? 'null' : q(event)}, ${library}, 'upload'${library ? `, ${cat}, 'everyone'` : ''}
where not exists (select 1 from experiences where ${scope} and name = ${q(f.name)} and asset_url = ${q(url('flat'))});`;
}).join('\n');
process.stdout.write(sql + '\n');
