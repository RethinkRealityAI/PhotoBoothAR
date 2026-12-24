/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * What the event dashboard's Photo AI card looks like (DashboardCard decides
 * when). Props only, so the preview gallery can show it.
 */
import { Link } from 'react-router-dom';
import { ArrowRight, X } from 'lucide-react';
import { BeamyNote, MagicScope, type KitMagic } from '../magic/Magic';
import { waitingLine } from '../../lib/photoAi/moderation';
import { PHOTO_AI_FEATURES, type PhotoAiFeatures } from '../../lib/photoAi/spec';
import { FEATURE_ICON } from './featureIcons';

// The same veil as the other moments on this page: the painted event backdrop
// under it can be light and busy.
const VEIL = { background: 'rgba(20, 18, 60, 0.84)' } as const;
const MAIN = 'pressable inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-foil px-5 font-sans text-sm font-semibold text-[color:var(--on-accent)] glow-accent';
const SIDE = 'pressable inline-flex min-h-11 items-center justify-center rounded-full border border-white/20 bg-white/[0.08] px-5 font-sans text-sm font-medium text-white hover:bg-white/[0.14] transition-colors';

export default function PhotoAiNote({ kind, waiting, on, magic, base, onDismiss }: {
  kind: 'waiting' | 'hello';
  waiting: number;
  on: PhotoAiFeatures | null;
  magic?: KitMagic;
  /** /host/events/<id> */
  base: string;
  onDismiss?: () => void;
}) {
  const running = PHOTO_AI_FEATURES.filter((f) => on?.[f.id]);
  const held = kind === 'waiting';
  return (
    <MagicScope magic={magic} style={VEIL} className="liquid-glass overflow-hidden rounded-3xl px-5 py-5 text-white sm:px-6 animate-rise-in">
      {!held && onDismiss && (
        <button type="button" onClick={onDismiss} aria-label="Hide this note" className="absolute right-1.5 top-1.5 z-10 grid h-11 w-11 place-items-center rounded-full text-white/70 hover:text-white">
          <X className="h-5 w-5" aria-hidden />
        </button>
      )}
      <BeamyNote
        layout="row"
        size="sm"
        className="relative"
        line={held ? 'Have a quick look?' : 'I’ll keep an eye out.'}
        title={held ? waitingLine(waiting) : 'Photo AI looks after your photos'}
        body={held
          ? 'The safety check held them back, so guests cannot see them. Show them or leave them out.'
          : running.length > 0 ? 'A quick look at every new photo. Already on for this event:' : 'Choose what it does for your event.'}
      >
        {!held && running.length > 0 && (
          <ul className="mb-2 flex w-full flex-wrap justify-center gap-1.5 sm:justify-start">
            {running.map((f) => {
              const Icon = FEATURE_ICON[f.id];
              return (
                <li key={f.id} className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.12] px-3 py-1.5 font-sans text-[13px]">
                  <Icon className="h-3.5 w-3.5" aria-hidden />{f.label}
                </li>
              );
            })}
          </ul>
        )}
        {held && <Link to={`${base}/moderation`} className={MAIN}>Look at {waiting === 1 ? 'it' : 'them'}<ArrowRight className="h-4 w-4" aria-hidden /></Link>}
        <Link to={`${base}/settings?tab=ai`} className={held ? SIDE : MAIN}>{held ? 'Photo AI settings' : 'See what it does'}</Link>
      </BeamyNote>
    </MagicScope>
  );
}
