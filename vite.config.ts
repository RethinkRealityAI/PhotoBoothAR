import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {existsSync} from 'fs';
import path from 'path';
import {defineConfig, loadEnv, type Plugin, type Rollup} from 'vite';
import {bootScript, bootStyle, type BootRoute} from './src/lib/eventBoot';
import {firstLookPacks} from './src/lib/firstLook';
import {beamwallPwa} from './scripts/vitePwa';
import {beamwallPrerender} from './scripts/vitePrerender';

/**
 * index.html carries the PLATFORM head (brand v2 font preloads, dusk
 * theme-color). The three legacy single-event sites are frozen, so a
 * VITE_EVENT build gets the head they shipped with back, byte-for-byte:
 * each [platform, legacy] pair below is swapped in the emitted HTML. If a
 * pair stops matching index.html the build FAILS rather than silently
 * changing a frozen site's head.
 */
const LEGACY_HEAD: ReadonlyArray<readonly [string, string]> = [
  ['<meta name="theme-color" content="#262566" />', '<meta name="theme-color" content="#05060B" />'],
  // The installable app manifest (standalone, opens /host) is the platform's;
  // the frozen sites keep the plain browser-display manifest they shipped with.
  ['<link rel="manifest" href="/app.webmanifest" />', '<link rel="manifest" href="/manifest.webmanifest" />'],
  // "Virtual photo booth" positioning (2026-11-25) is platform copy only.
  ['choose ready-made Looks (frames, 3D props and effects); guests', 'choose ready-made frames and filters; guests'],
  ['choose ready-made Looks (frames, 3D props and effects), and', 'choose ready-made frames and filters, and'],
  ['<meta name="description" content="An immersive virtual photo booth on every guest phone. Think Snapchat and Instagram, in the browser with no sign-in. Every shot beams to your live wall. Free to start." />', '<meta name="description" content="Every guest phone becomes the booth. Guests scan, snap in AR, and every shot beams to your live wall. No app for guests, and free to start." />'],
  ['<meta property="og:title" content="Beamwall · Your immersive virtual photo booth" />', '<meta property="og:title" content="Beamwall · Your immersive photo booth" />'],
  ['<meta property="og:description" content="An immersive virtual photo booth on every guest phone. Think Snapchat and Instagram, in the browser with no sign-in. Free to start." />', '<meta property="og:description" content="Every guest phone becomes the booth. Guests scan, snap in AR, and every shot beams to your live wall. Free to start." />'],
  ['<title>Beamwall · Your immersive virtual photo booth</title>', '<title>Beamwall · Your immersive photo booth</title>'],
  ['    <meta property="og:site_name" content="Beamwall" />\n', ''],
  ['    <meta property="og:image:alt" content="Beamwall, your immersive photo booth, with Beamy the mascot on a dusk-blue background" />\n', ''],
  [
    `         remote, frozen) at runtime.
         PRELOADS = the brand v2 faces every platform page actually paints
         (Geist = UI text, Bricolage = display; @font-face in styles/brand.css).
         Without these the browser only discovers them after the CSS + JS
         have run (~3.5s on a throttled phone) while the old Inter/Cormorant
         preloads downloaded fonts the platform never renders. Legacy
         (VITE_EVENT) builds get their original two preloads and theme-color
         back byte-for-byte from the legacyFrozenHead plugin in vite.config.ts. -->
    <link rel="preload" href="/fonts/geist-var-latin.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="preload" href="/fonts/bricolage-grotesque-var-latin.woff2" as="font" type="font/woff2" crossorigin />`,
    `         remote, frozen) at runtime. -->
    <link rel="preload" href="/fonts/inter-400-latin.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="preload" href="/fonts/cormorant-garamond-500-latin.woff2" as="font" type="font/woff2" crossorigin />`,
  ],
];

function legacyFrozenHead(legacy: boolean): Plugin {
  return {
    name: 'legacy-frozen-head',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        if (!legacy) return html;
        let out = html;
        for (const [platform, frozen] of LEGACY_HEAD) {
          if (!out.includes(platform)) {
            throw new Error(`legacy-frozen-head: index.html no longer contains:\n${platform.slice(0, 120)}`);
          }
          out = out.replace(platform, frozen);
        }
        return out;
      },
    },
  };
}

/** Where the boot tags go: right after the theme-color meta, i.e. BEFORE the
 *  stylesheet links, so the script never waits on CSS (a script after a
 *  stylesheet does) and its theme-color swap finds the tag already parsed. */
const BOOT_ANCHOR = '<meta name="theme-color" content="#262566" />';

const PLATFORM_FONT_PRELOAD = /[ \t]*<link rel="preload" href="(\/fonts\/[^"]+)" as="font"[^>]*>\n/g;

/** A route chunk plus every chunk it statically imports that the entry has
 *  not already loaded — the set Vite's own preload helper would fetch. */
function routeChunkUrls(bundle: Rollup.OutputBundle | undefined, source: string): string[] {
  if (!bundle) return [];
  const chunks = Object.values(bundle).filter((c): c is Rollup.OutputChunk => c.type === 'chunk');
  const byName = new Map(chunks.map((c) => [c.fileName, c]));
  const eager = new Set<string>();
  const walk = (name: string, into: Set<string>, stop?: Set<string>) => {
    if (into.has(name) || stop?.has(name)) return;
    into.add(name);
    for (const dep of byName.get(name)?.imports ?? []) walk(dep, into, stop);
  };
  for (const c of chunks) if (c.isEntry) walk(c.fileName, eager);
  // A route that itself lazy-loads chunks sharing its modules (Booth → its AR
  // stages) is emitted WITHOUT a facade, so fall back to the dynamic-entry
  // chunk that holds the module.
  const holds = (c: Rollup.OutputChunk) => c.moduleIds.some((m) => m.replace(/\\/g, '/').endsWith(source));
  const route = chunks.find((c) => c.facadeModuleId?.replace(/\\/g, '/').endsWith(source))
    ?? chunks.find((c) => c.isDynamicEntry && holds(c));
  if (!route) throw new Error(`event-boot: no chunk for ${source} — was the route renamed?`);
  const out = new Set<string>();
  walk(route.fileName, out, eager);
  return [...out].map((f) => `/${f}`);
}

/**
 * Event boot (src/lib/eventBoot.ts): an inline style + script that make
 * /e/<slug>/* paint the event's look (never the platform's) from the first
 * frame, and start the event row + the route's chunk from the HTML.
 * Platform builds only: the frozen legacy sites never get it.
 */
function eventBoot(legacy: boolean, env: Record<string, string>): Plugin {
  const routes: Record<BootRoute, string> = {
    welcome: 'src/components/GuestWelcome.tsx',
    booth: 'src/components/Booth.tsx',
    wall: 'src/components/Wall.tsx',
    me: 'src/components/MyPhotos.tsx',
    upload: 'src/components/UploadToWall.tsx',
    challenges: 'src/components/ChallengesPage.tsx',
    home: 'src/pages/beamy/BeamyPage.tsx',
    login: 'src/pages/auth/Login.tsx',
    signup: 'src/pages/auth/Signup.tsx',
    host: 'src/pages/host/HostLayout.tsx',
  };
  return {
    name: 'event-boot',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (legacy) return html;
        if (!html.includes(BOOT_ANCHOR)) throw new Error('event-boot: index.html no longer has the theme-color meta it anchors on');
        // The platform's font preloads move into the script, which adds them on
        // every page EXCEPT an event's: there they are fonts nothing paints
        // with, downloaded ahead of the page's own code.
        const platformFonts: string[] = [];
        const page = html.replace(PLATFORM_FONT_PRELOAD, (_tag, href: string) => { platformFonts.push(href); return ''; });
        if (platformFonts.length === 0) throw new Error('event-boot: index.html no longer preloads the platform fonts');
        const chunks: Partial<Record<BootRoute, string[]>> = {};
        for (const [k, src] of Object.entries(routes) as [BootRoute, string][]) chunks[k] = routeChunkUrls(ctx.bundle, src);
        const tags =
          `\n    <style id="bw-event-boot-style">${bootStyle()}</style>` +
          `\n    <script>${bootScript({
            supabaseUrl: env.VITE_SUPABASE_URL ?? '',
            anonKey: env.VITE_SUPABASE_ANON_KEY ?? '',
            chunks,
            platformFonts,
            packs: firstLookPacks((id) => existsSync(path.resolve(process.cwd(), `public/theme-packs/${id}/portrait.webp`))),
          })}</script>`;
        return page.replace(BOOT_ANCHOR, BOOT_ANCHOR + tags);
      },
    },
  };
}

export default defineConfig(({mode}) => {
  const viteEnv = {...loadEnv(mode, process.cwd(), 'VITE_'), ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith('VITE_')))} as Record<string, string>;
  const legacy = (process.env.VITE_EVENT ?? viteEnv.VITE_EVENT ?? '').trim() !== '';
  return {
    // beamwallPwa: service worker + cache versioning (scripts/vitePwa.ts), platform builds only.
    // beamwallPrerender: crawler-readable copies of the public pages (src/lib/seoPages.ts), platform builds only.
    plugins: [react(), tailwindcss(), legacyFrozenHead(legacy), eventBoot(legacy, viteEnv), beamwallPwa(legacy, viteEnv), beamwallPrerender(legacy)],
    // Workers are created as `{ type: 'module' }` (frameKey, mp4Export), and
    // the MP4 one loads its converter on demand, which IIFE cannot split.
    worker: { format: 'es' },
    build: {
      rollupOptions: {
        output: {
          // Stable vendor chunks: the 3D stack (reached only via lazy imports —
          // Booth/studio/showcase/event Backgrounds), gsap (Landing scroll
          // choreography) and supabase-js cache independently of app code.
          // Function form on purpose: the object form let Rollup hoist shared
          // deps (react itself) into the three chunk, which made the eager
          // entry import — and so preload — the whole 3D stack again.
          manualChunks(id: string) {
            // Vite's preload-helper is a virtual module (no node_modules in
            // its id) — check it before the node_modules guard.
            if (id.includes('vite/preload-helper')) return 'react';
            if (!id.includes('node_modules')) return undefined;
            // Modules shared between the eager app and the 3D stack must be
            // pinned to an eagerly-loaded chunk: left unassigned, Rollup folds
            // them into 'three' (fiber needs them too), which makes the eager
            // entry statically import the 1.3 MB 3D chunk again. Applies to
            // react + router, zustand (app store AND fiber), and Vite's
            // dynamic-import preload helper virtual module.
            if (
              /node_modules\/(react|react-dom|scheduler|react-router|react-router-dom|zustand|use-sync-external-store)\//.test(id) ||
              id.includes('vite/preload-helper')
            ) {
              return 'react';
            }
            if (/node_modules\/(three|@react-three)\//.test(id)) return 'three';
            if (id.includes('node_modules/gsap/')) return 'gsap';
            if (id.includes('node_modules/@supabase/')) return 'supabase';
            return undefined;
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
