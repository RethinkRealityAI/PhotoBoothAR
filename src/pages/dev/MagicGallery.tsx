/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * /magic-preview: every polished moment on one page, in any event theme,
 * with no sign-in and nothing written. For review on a deploy preview or
 * localhost ONLY (lib/wizard/createMagic.previewAllowed); on beamwall.app
 * this renders the not-found page.
 *
 * `?kit=christmas` picks the theme, `?only=<id>` shows one moment alone.
 */
import { lazy, Suspense, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { EVENT_KITS, eventKitById } from '../../lib/wizard/eventKits';
import { previewAllowed } from '../../lib/wizard/createMagic';
import { themePackVars } from '../../lib/themePacks';
import ThemePackBackdrop, { hasThemeBackdrop } from '../../components/theme/ThemePackBackdrop';
import { kitMagic, MagicScope } from '../../components/magic/Magic';
import type { MagicSample } from '../../components/magic/moments/types';
import { SAMPLES as hostWizard } from '../../components/magic/moments/hostWizard';
import { SAMPLES as hostHome } from '../../components/magic/moments/hostHome';
import { SAMPLES as hostEvent } from '../../components/magic/moments/hostEvent';
import { SAMPLES as guestBooth } from '../../components/magic/moments/guestBooth';
import { SAMPLES as guestWall } from '../../components/magic/moments/guestWall';
import { SAMPLES as guestKeep } from '../../components/magic/moments/guestKeep';
import { SAMPLES as keepPhotos } from '../../components/magic/moments/keepPhotos';
import { SAMPLES as guestPhotoAi } from '../../components/magic/moments/guestPhotoAi';
import { SAMPLES as platform } from '../../components/magic/moments/platform';

const NotFound = lazy(() => import('../NotFound'));

const GROUPS: { title: string; samples: MagicSample[] }[] = [
  { title: 'Host: setting up', samples: hostWizard },
  { title: 'Host: home, plans and support', samples: hostHome },
  { title: 'Host: inside an event', samples: hostEvent },
  { title: 'Guest: booth and photos', samples: guestBooth },
  { title: 'Guest: keeping the night (album email, photo hand-off)', samples: guestKeep },
  { title: 'Guest: keeping photos in an account', samples: keepPhotos },
  { title: 'Guest: Photo AI (caption ideas, the check)', samples: guestPhotoAi },
  { title: 'Guest: live wall and leaderboard', samples: guestWall },
  { title: 'Everywhere: loading, errors, cards and reveals', samples: platform },
];

export default function MagicGallery() {
  const [params, setParams] = useSearchParams();
  const [replay, setReplay] = useState(1);
  const kit = eventKitById(params.get('kit'));
  const only = params.get('only');
  const magic = useMemo(() => kitMagic(kit), [kit]);
  const theme = kit.pack ? { pack: kit.pack } : undefined;
  const allowed = typeof window !== 'undefined' && previewAllowed(window.location.hostname);
  if (!allowed) return <Suspense fallback={null}><NotFound /></Suspense>;

  const ctx = { magic, kitId: kit.id, pack: kit.pack, replay };
  const groups = GROUPS
    .map((g) => ({ ...g, samples: g.samples.filter((s) => !only || s.id === only) }))
    .filter((g) => g.samples.length > 0);

  return (
    <div data-platform className="relative isolate min-h-dvh app-bg text-brand-fg">
      <header className="sticky top-0 z-[95] flex flex-wrap items-center gap-2 border-b border-white/10 bg-black/60 px-4 py-2.5 backdrop-blur-md">
        <p className="mr-auto font-display text-sm font-semibold">Magic preview <span className="font-sans font-normal opacity-60">(test page, not on beamwall.app)</span></p>
        <div role="group" aria-label="Event theme" className="flex flex-wrap gap-1.5">
          {EVENT_KITS.map((k) => (
            <button
              key={k.id}
              type="button"
              aria-pressed={k.id === kit.id}
              onClick={() => { const next = new URLSearchParams(params); next.set('kit', k.id); setParams(next, { replace: true }); setReplay((n) => n + 1); }}
              className={`min-h-9 rounded-full px-3 text-xs font-medium transition ${k.id === kit.id ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/20'}`}
            >
              {k.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => setReplay((n) => n + 1)} className="min-h-9 rounded-full bg-[color:var(--color-accent)] px-3 text-xs font-semibold text-[color:var(--on-accent,#fff)]">Replay effects</button>
        {only && (
          <button type="button" onClick={() => { const next = new URLSearchParams(params); next.delete('only'); setParams(next, { replace: true }); }} className="min-h-9 rounded-full bg-white/10 px-3 text-xs">Show all</button>
        )}
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 py-8">
        {groups.length === 0 && <p className="text-sm opacity-70">Nothing to show for this link.</p>}
        {groups.map((g) => (
          <section key={g.title}>
            <h2 className="mb-4 font-display text-xl font-semibold">{g.title}</h2>
            <div className={`grid gap-5 ${only ? '' : 'lg:grid-cols-2'}`}>
              {g.samples.map((s) => (
                <article key={s.id} id={s.id} className={s.full && !only ? 'lg:col-span-2' : undefined}>
                  <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                    <h3 className="text-sm font-semibold">{s.title}</h3>
                    <span className="text-xs opacity-60">{s.audience === 'everyone' ? 'Everyone' : s.audience === 'host' ? 'Hosts' : 'Guests'} · {s.where}</span>
                    {!only && (
                      <a className="ml-auto text-xs underline opacity-70 hover:opacity-100" href={`?kit=${kit.id}&only=${s.id}`}>Open alone</a>
                    )}
                  </div>
                  {/* The stage wears the picked theme the way a real event page
                      does: pack colours on the element, painted backdrop behind. */}
                  <div
                    data-event-theme={kit.pack ?? undefined}
                    style={themePackVars(theme) ?? undefined}
                    className={`relative isolate overflow-hidden rounded-3xl border border-white/10 ${kit.pack ? 'bg-brand-bg text-brand-fg' : 'glass'} ${s.full ? 'min-h-[70vh]' : 'min-h-[260px]'} flex`}
                  >
                    {theme && hasThemeBackdrop(theme) && <div className="absolute inset-0 -z-10" aria-hidden><ThemePackBackdrop theme={theme} compact /></div>}
                    <MagicScope magic={magic} className="flex w-full min-w-0 flex-col items-stretch justify-center p-5">
                      {s.render(ctx)}
                    </MagicScope>
                  </div>
                </article>
              ))}
            </div>
          </section>
        ))}
      </main>
    </div>
  );
}
