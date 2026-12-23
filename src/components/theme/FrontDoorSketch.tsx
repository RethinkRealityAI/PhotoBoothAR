/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The guest welcome page drawn small, for every place a host previews it: the
 * setup wizard, quick create, the event dashboard and Branding's look picker.
 * One drawing, so the previews cannot drift from each other or from the page
 * (theme/FrontDoor + PrintDeck): the name, the deck of finished prints, the
 * one button and the bar of links, at rest. The caller paints the backdrop
 * and passes the colours; every size is a share of the screen's width.
 */
import type { CSSProperties } from 'react';
import { Album, ArrowRight, Images, Mail, Trophy, UploadCloud } from 'lucide-react';
import { BOOTH_KIND } from '../../lib/boothPitch';
import { frontNameTier } from '../../lib/printDeck';
import '../../styles/frontDoor.css';

export interface SketchPrint {
  photo: string;
  /** A frame drawn over the photo; absent when the picture already wears one. */
  frame?: string;
}

const BAR = [
  { i: Images, l: 'Live wall' },
  { i: Album, l: 'My photos' },
  { i: UploadCloud, l: 'Upload' },
  { i: Trophy, l: 'Challenges' },
  { i: Mail, l: 'Album' },
];
/** Front, right, left: the same places the page's deck rests in. */
const SLOTS = ['front', 'right', 'left'] as const;

export default function FrontDoorSketch({ name, tagline, prints, ink, muted, accent, glass, cta, display, taglineStyle, top, stage = 'live' }: {
  name: string;
  tagline?: string | null;
  /** Up to three, front one first. */
  prints: readonly SketchPrint[];
  ink: string;
  muted: string;
  /** The bar's icons and the glow behind the prints. */
  accent: string;
  glass: string;
  /** The event's button colours; the page's own accent when left out. */
  cta?: CSSProperties;
  display?: CSSProperties;
  taglineStyle?: CSSProperties;
  /** Space above the words (a phone with a camera cut-out needs more). */
  top?: string;
  /** While an event is being made: words, then prints, then the controls. */
  stage?: 'words' | 'prints' | 'live';
}) {
  return (
    <div className="fs-box" style={{ '--fs-accent': accent, color: ink } as CSSProperties}>
      <div className="fs-page" style={top ? { paddingTop: top } : undefined}>
        <p className="fs-kind" style={{ color: muted }}>{BOOTH_KIND}</p>
        <p className="fs-name" data-tier={frontNameTier(name)} style={display}>{name || 'Your event'}</p>
        {tagline && <p className="fs-tagline" style={{ color: muted, ...taglineStyle }}>{tagline}</p>}
        <div className="fs-deck" data-on={stage !== 'words' ? '' : undefined} aria-hidden>
          <div className="fs-prints">
            <span className="fs-glow" />
            {prints.slice(0, 3).map((p, i) => (
              <div key={`${p.photo}|${p.frame ?? ''}|${i}`} className="fs-print" data-slot={SLOTS[i]}>
                <img src={p.photo} alt="" decoding="async" />
                {p.frame && <img src={p.frame} crossOrigin="anonymous" alt="" className="fs-frame" />}
              </div>
            ))}
          </div>
        </div>
        <div className="fs-controls" data-on={stage === 'live' ? '' : undefined}>
          <span className="fs-cta" style={cta}>Step into the booth <ArrowRight aria-hidden /></span>
          <div className="fs-bar" style={{ background: glass }}>
            {BAR.map(({ i: Icon, l }) => <span key={l}><Icon aria-hidden />{l}</span>)}
          </div>
        </div>
      </div>
    </div>
  );
}
