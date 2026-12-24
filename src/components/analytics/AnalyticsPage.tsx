/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The analytics page itself: filters on top, one section at a time, Beamy
 * beside it (docked where there is room, a sheet on a phone). It does not know
 * whether its numbers are live or sample; the route decides.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence } from 'motion/react';
import { Check, ChevronDown, Search } from 'lucide-react';
import { PERIODS, SECTIONS, type SectionId } from '../../lib/analytics/catalog';
import { RefreshButton } from '../../pages/admin/AdminChrome';
import ResponsiveSheet from '../ui/ResponsiveSheet';
import AskPanel from './AskPanel';
import { Ai, Board, Capacity, Growth, Health, Posting, Pulse } from './Sections';
import { useAnalytics } from './store';
import '../../styles/analytics.css';

const BODY: Record<SectionId, () => React.JSX.Element> = { pulse: Pulse, posting: Posting, ai: Ai, health: Health, growth: Growth, capacity: Capacity, board: Board };
const PERIOD_NAMES: Record<(typeof PERIODS)[number], [short: string, long: string]> = {
  1: ['Today', 'Today'], 7: ['7d', 'Last 7 days'], 30: ['30d', 'Last 30 days'], 90: ['90d', 'Last 90 days'], 365: ['1y', 'Last year'],
};

/** Which event, and whether our own test events count. */
function EventPicker() {
  const { view, setView, events, names } = useAnalytics();
  const [open, setOpen] = useState(false);
  const [find, setFind] = useState('');
  const root = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); root.current?.querySelector('button')?.focus(); } };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const words = find.trim().toLowerCase();
  const list = useMemo(() => events.filter((e) => words === '' || `${e.name} ${e.slug}`.toLowerCase().includes(words)).slice(0, 60), [events, words]);
  const choose = (event: string | null) => { setView({ event }); setOpen(false); setFind(''); };
  return (
    <div ref={root} className="an-picker">
      <button type="button" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((v) => !v)} data-on={view.event !== null ? '' : undefined}>
        <span>{view.event === null ? 'All events' : names.get(view.event) ?? view.event}</span><ChevronDown aria-hidden />
      </button>
      {open && (
        <div role="dialog" aria-label="Choose an event" className="an-pop">
          <label><Search aria-hidden /><span className="sr-only">Find an event</span><input type="search" autoFocus value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find an event" /></label>
          <ul>
            {words === '' && <li><button type="button" aria-pressed={view.event === null} onClick={() => choose(null)}><span>All events</span>{view.event === null && <Check aria-hidden />}</button></li>}
            {list.map((e) => <li key={e.slug}><button type="button" aria-pressed={view.event === e.slug} onClick={() => choose(e.slug)}><span>{e.name}</span><small>{e.slug}</small>{view.event === e.slug && <Check aria-hidden />}</button></li>)}
            {list.length === 0 && <li className="an-quiet">No event by that name.</li>}
          </ul>
          <label className="an-tests"><input type="checkbox" checked={view.tests} onChange={(e) => setView({ tests: e.target.checked })} />Count our test events too</label>
        </div>
      )}
    </div>
  );
}

const WIDE = '(min-width: 1320px)';
function useWide(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches);
  useEffect(() => {
    const mq = window.matchMedia(WIDE);
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

export default function AnalyticsPage({ sample = false }: { sample?: boolean }) {
  const { view, setView, refresh, loading, pins } = useAnalytics();
  const wide = useWide();
  const [asking, setAsking] = useState(false);
  const tabs = useRef<HTMLElement | null>(null);
  const Body = BODY[view.section];
  useEffect(() => { tabs.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [view.section]);

  return (
    <div className="an-page">
      <div className="an-main">
        <header className="an-top">
          <h1>Analytics</h1>
          {sample && <p className="an-sample">Sample numbers</p>}
          <div className="an-filters">
            <EventPicker />
            <div className="an-period" role="radiogroup" aria-label="Period">
              {PERIODS.map((d) => <button key={d} type="button" role="radio" aria-checked={view.days === d} aria-label={PERIOD_NAMES[d][1]} onClick={() => setView({ days: d })}>{PERIOD_NAMES[d][0]}</button>)}
              {!(PERIODS as readonly number[]).includes(view.days) && <button type="button" role="radio" aria-checked>{view.days}d</button>}
            </div>
            <RefreshButton onClick={refresh} busy={loading} />
          </div>
        </header>
        <nav ref={tabs} className="an-tabs hide-scrollbar" aria-label="Analytics sections">
          {(Object.keys(SECTIONS) as SectionId[]).map((s) => (
            <button key={s} type="button" aria-current={view.section === s ? 'page' : undefined} onClick={() => setView({ section: s })}>
              {SECTIONS[s]}{s === 'board' && pins.length > 0 && <small>{pins.length}</small>}
            </button>
          ))}
        </nav>
        <div className="an-body" key={view.section}><Body /></div>
      </div>
      {wide ? <aside className="an-dock"><AskPanel /></aside> : (
        <button type="button" className="an-call" onClick={() => setAsking(true)}><img src="/mascot/beamy-greet.webp" alt="" width={28} height={28} />Ask Beamy</button>
      )}
      {/* on <body>, so no glass above it can trap the fixed layer */}
      {createPortal(
        <AnimatePresence>
          {!wide && asking && (
            <div key="ask" data-platform data-surface="night" className="an-layer">
              <ResponsiveSheet label="Ask Beamy" tone="dark" onClose={() => setAsking(false)} panelClassName="an-sheet"><AskPanel onClose={() => setAsking(false)} /></ResponsiveSheet>
            </div>
          )}
        </AnimatePresence>, document.body)}
    </div>
  );
}
