/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The pieces the welcome page and the booth splash share, so the two read as
 * one place: the calm backdrop, the one big button in the event's colours,
 * and the quiet bar of other things to do (styles/frontDoor.css).
 * Platform events only; coded legacy events keep their own pages.
 */
import type { ComponentType, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import type { Post } from '../../types';
import type { EventTheme } from '../../lib/themePacks';
import type { ScenePageBorder } from '../../lib/sceneThemes';
import EventBackground from '../ui/EventBackground';
import LiveWallField from './LiveWallField';
import PageBorder from './PageBorder';
import ThemePackBackdrop from './ThemePackBackdrop';
import '../../styles/frontDoor.css';

/** The event's name, the largest thing on the page. A long one steps down a
 *  size so it stays within two or three lines. */
export function frontNameClass(name: string): string {
  const words = name.trim().split(/\s+/);
  // One long word ("#ForeverWeDO") cannot wrap, so it counts as a longer name.
  const n = Math.max(name.trim().length, Math.max(...words.map((w) => w.length)) > 10 ? 21 : 0);
  return `sc-display mt-1 text-balance break-words font-semibold leading-[0.98] sc-ink lg:mt-3 ${n > 28
    ? 'max-w-[24ch] text-[clamp(28px,7.8vw,56px)] lg:text-[clamp(34px,min(3.7vw,6.6vh),60px)]'
    : n > 20
      ? 'max-w-[20ch] text-[clamp(30px,8.6vw,64px)] lg:text-[clamp(38px,min(4.6vw,8vh),76px)]'
      : 'max-w-[16ch] text-[clamp(36px,11vw,84px)] lg:text-[clamp(46px,min(6.2vw,11vh),100px)]'}`;
}

/** The event's own scene, softened where the words sit. A theme pack paints
 *  its picture; any other event shows its live wall, far back and faint. */
export function FrontBackdrop({ theme, replay, border, photos, fresh }: {
  theme?: EventTheme;
  replay: { key: number; fullMotion: boolean };
  border?: ScenePageBorder;
  photos: readonly Post[];
  fresh: ReadonlySet<string>;
}) {
  return (
    <div className="pointer-events-none fixed inset-0 z-0" aria-hidden>
      {theme ? (
        <>
          <ThemePackBackdrop key={replay.key} theme={theme} intro fullMotion={replay.fullMotion} />
          <div className="fd-veil" />
        </>
      ) : (
        <>
          <EventBackground density={40} sparkle={0.6} />
          <LiveWallField photos={photos} fresh={fresh} soft />
          {border && <PageBorder border={border} />}
        </>
      )}
    </div>
  );
}

/** The way in. A link, or a button when `onClick` is given. */
export function FrontCta({ to = '', linkState, onClick, children }: {
  to?: string;
  linkState?: unknown;
  onClick?: () => void;
  children: ReactNode;
}) {
  const inner = (
    <span className="vf-cta fd-cta">
      <span>{children}</span>
      <ArrowRight className="fd-arrow" aria-hidden />
    </span>
  );
  const cls = 'vf-shutter fd-way-in group';
  return onClick
    ? <button type="button" onClick={onClick} className={cls}>{inner}</button>
    : <Link to={to} state={linkState} className={cls}>{inner}</Link>;
}

export interface FrontLink {
  icon: ComponentType<{ className?: string }>;
  /** The visible word on a phone. */
  short: string;
  /** The visible words from tablets up; also what a screen reader hears. */
  title: string;
  to?: string;
  onClick?: () => void;
}

/** Every other thing to do, in one quiet glass bar. */
export function FrontBar({ links, phoneOnly = false }: {
  links: readonly FrontLink[];
  /** The welcome page's panel takes over from tablets up. */
  phoneOnly?: boolean;
}) {
  return (
    <nav aria-label="More to do here" data-phone={phoneOnly ? '' : undefined} className="sc-glass fd-bar" style={{ gridTemplateColumns: `repeat(${links.length}, minmax(0, 1fr))` }}>
      {links.map((l) => {
        const body = (
          <>
            <l.icon className="h-5 w-5" />
            <span>{l.short}</span>
          </>
        );
        return l.to
          ? <Link key={l.short} to={l.to} aria-label={l.title} className="pressable">{body}</Link>
          : <button key={l.short} type="button" onClick={l.onClick} aria-label={l.title} className="pressable">{body}</button>;
      })}
    </nav>
  );
}
