/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Ask Beamy: questions about the numbers, answered in words and charts, and
 * asked-for changes to the page. It reads and it steers the view; it cannot
 * change any data, and every page change it makes can be taken back.
 */
import { Fragment, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowUp, Square, Undo2, X } from 'lucide-react';
import type { ChartSpec, SectionId, View } from '../../lib/analytics/catalog';
import type { Turn } from '../../lib/analytics/client';
import { describeChange } from '../../lib/analytics/model';
import { SpecChart } from './parts';
import { useAnalytics } from './store';

interface Line {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  charts?: { spec: ChartSpec; pin: boolean }[];
  lookups?: string[];
  /** What the page changed to, and what it was, so it can be put back. */
  change?: { said: string; back: Partial<View>; undone?: boolean };
  failed?: boolean;
}

const IDEAS: Record<SectionId, string[]> = {
  pulse: ['What changed this week?', 'Which event is busiest?', 'What did AI cost in the last 7 days?'],
  posting: ['Where do guests drop off?', 'When do people post the most?', 'Which Looks get used most?'],
  ai: ['What is driving AI cost?', 'Which AI feature fails the most?', 'Show AI cost by feature for 90 days'],
  health: ['What broke most often?', 'Which browser has the most trouble?', 'Is camera trouble getting better?'],
  growth: ['How many new hosts this month?', 'What kind of events are made most?', 'Where are visitors from?'],
  capacity: ['Which event was busiest last month?', 'When is our busiest hour?', 'Show posts by day for 90 days'],
  board: ['Pin posts by weekday and hour', 'Pin AI cost by feature', 'Pin new hosts for 90 days'],
};

const ERRORS: Record<string, string> = {
  ai_not_configured: 'I need the Gemini key before I can answer. It goes in Supabase secrets as GEMINI_API_KEY.',
  rate_limited: 'That is a lot of questions in one hour. Try again in a few minutes.',
  ai_busy: 'The AI service is busy. Try again in a minute.',
  network: 'I could not reach the server. Check the connection and try again.',
};

/** The little formatting the agent may use: **bold** and "- " lines. Never HTML. */
function Said({ text }: { text: string }) {
  const bold = (s: string): ReactNode => s.split(/\*\*(.+?)\*\*/g).map((p, i) => (i % 2 === 1 ? <strong key={i}>{p}</strong> : <Fragment key={i}>{p}</Fragment>));
  const out: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => { if (list.length > 0) { out.push(<ul key={out.length}>{list.map((l, i) => <li key={i}>{bold(l)}</li>)}</ul>); list = []; } };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const item = /^[-*•]\s+(.*)$/.exec(line);
    if (item) { list.push(item[1]); continue; }
    flush();
    if (line !== '') out.push(<p key={out.length}>{bold(line)}</p>);
  }
  flush();
  return <div className="an-said">{out}</div>;
}

export default function AskPanel({ onClose }: { onClose?: () => void }) {
  const { view, setView, source, tz, names, sources, pin, reloadPins } = useAnalytics();
  const [lines, setLines] = useState<Line[]>([]);
  const [draft, setDraft] = useState('');
  const [asking, setAsking] = useState(false);
  const stop = useRef<AbortController | null>(null);
  const next = useRef(1);
  const end = useRef<HTMLDivElement | null>(null);
  const box = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => () => stop.current?.abort(), []);
  useEffect(() => {
    const log = end.current?.parentElement;
    if (log && lines.length > 0) log.scrollTo({ top: log.scrollHeight, behavior: 'smooth' });
  }, [lines, asking]);

  const add = (l: Omit<Line, 'id'>) => { const id = next.current; next.current += 1; setLines((all) => [...all, { ...l, id }]); };

  const ask = async (text: string) => {
    const said = text.trim();
    if (said === '' || asking) return;
    const turns: Turn[] = [...lines.filter((l) => !l.failed).map(({ role, text: t }) => ({ role, text: t })), { role: 'user', text: said }];
    add({ role: 'user', text: said });
    setDraft('');
    setAsking(true);
    const run = new AbortController();
    stop.current = run;
    const res = await source.ask(turns, view, tz, run.signal);
    if (run.signal.aborted) return;
    setAsking(false);
    if (res.data === null) { add({ role: 'assistant', text: ERRORS[res.error ?? ''] ?? 'I could not work that out just now. Try asking again.', failed: true }); return; }
    const { answer, charts, change, lookups } = res.data;
    // only what really differs is a change worth showing, or undoing
    const moved = Object.fromEntries(Object.entries(change).filter(([k, v]) => view[k as keyof View] !== v)) as Partial<View>;
    const back = Object.fromEntries(Object.keys(moved).map((k) => [k, view[k as keyof View]])) as Partial<View>;
    const any = Object.keys(moved).length > 0;
    if (any) setView(moved);
    if (charts.some((c) => c.pin)) reloadPins();
    add({ role: 'assistant', text: answer, charts, lookups, ...(any ? { change: { said: describeChange(moved, names), back } } : {}) });
  };

  const halt = () => { stop.current?.abort(); setAsking(false); add({ role: 'assistant', text: 'Stopped.', failed: true }); box.current?.focus(); };
  const undo = (l: Line) => {
    if (!l.change) return;
    setView(l.change.back);
    setLines((all) => all.map((x) => (x.id === l.id && x.change ? { ...x, change: { ...x.change, undone: true } } : x)));
  };
  const submit = (e: FormEvent) => { e.preventDefault(); void ask(draft); };
  const enter = (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(draft); } };

  const off = sources !== null && !sources.ai;
  return (
    <div className="an-ask">
      <header>
        <img src="/mascot/beamy-greet.webp" alt="" width={36} height={36} data-busy={asking ? '' : undefined} />
        <div><h2>Ask Beamy</h2><p>Reads the numbers, moves the page</p></div>
        {onClose && <button type="button" className="an-tool" aria-label="Close" onClick={onClose}><X aria-hidden /></button>}
      </header>

      <div className="an-log" role="log" aria-live="polite" tabIndex={0} aria-label="Conversation">
        {lines.length === 0 && (
          <div className="an-ideas">
            <p>{off ? ERRORS.ai_not_configured : 'Ask in your own words, or start with one of these.'}</p>
            {!off && IDEAS[view.section].map((i) => <button key={i} type="button" onClick={() => void ask(i)}>{i}</button>)}
          </div>
        )}
        {lines.map((l) => (l.role === 'user' ? <p key={l.id} className="an-you">{l.text}</p> : (
          <div key={l.id} className="an-beamy">
            <Said text={l.text} />
            {l.change && (
              <p className="an-changed">
                <span>{l.change.undone ? 'Put back' : <>Now showing {l.change.said}</>}</span>
                {!l.change.undone && <button type="button" onClick={() => undo(l)}><Undo2 aria-hidden />Undo</button>}
              </p>
            )}
            {l.charts?.map((c, i) => <SpecChart key={i} spec={c.spec} height={170} onKeep={c.pin ? undefined : () => void pin(c.spec)} />)}
            {l.charts?.some((c) => c.pin) && <p className="an-changed"><span>Kept on the board</span></p>}
            {l.lookups && l.lookups.length > 0 && (
              <details><summary>Looked at {l.lookups.length} {l.lookups.length === 1 ? 'number' : 'numbers'}</summary><ul>{l.lookups.map((x) => <li key={x}>{x}</li>)}</ul></details>
            )}
          </div>
        )))}
        {asking && <p className="an-reading">Reading the numbers</p>}
        <div ref={end} />
      </div>

      <form onSubmit={submit}>
        <label className="sr-only" htmlFor="an-question">Your question</label>
        <textarea id="an-question" ref={box} rows={1} value={draft} maxLength={1000} disabled={off} placeholder="Ask about your numbers" onChange={(e) => setDraft(e.target.value)} onKeyDown={enter} />
        {asking
          ? <button type="button" onClick={halt} aria-label="Stop"><Square aria-hidden /></button>
          : <button type="submit" disabled={draft.trim() === '' || off} aria-label="Ask"><ArrowUp aria-hidden /></button>}
      </form>
    </div>
  );
}
