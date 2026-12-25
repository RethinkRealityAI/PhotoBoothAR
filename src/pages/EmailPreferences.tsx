/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * /email-preferences?t=<token>: where "Stop these tips" in a host email leads.
 * One tap to stop, one to change your mind, no sign-in. It never acts on load:
 * mail scanners open links, and nobody should be unsubscribed by one.
 */
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { BeamyNote, MagicScope } from '../components/magic/Magic';
import { setTips } from '../lib/hostJourney/client';
import { usePageTitle } from '../lib/usePageTitle';
import { useNoIndex } from './sales/components/pageMeta';

const MAIN = 'pressable inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-foil px-7 font-sans text-[15px] font-semibold text-[color:var(--on-accent)] glow-accent disabled:opacity-60';
const QUIET = 'inline-flex min-h-11 items-center justify-center rounded-full px-5 font-sans text-sm text-brand-fg underline underline-offset-4 disabled:opacity-60';

type State = 'ask' | 'stopped' | 'back_on' | 'bad_link' | 'failed';

const WORDS: Record<State, { title: string; body: string }> = {
  ask: { title: 'Stop the hosting tips?', body: 'You will still get emails you need, like sign-in links, receipts and replies from support.' },
  stopped: { title: 'Done. No more tips', body: 'You will still get emails you need, like sign-in links, receipts and replies from support.' },
  back_on: { title: 'Good to have you back', body: 'We will keep it to the things that help your event.' },
  bad_link: { title: 'This link does not work', body: 'Reply to the email you came from and say “stop”, and a person will take you off the list.' },
  failed: { title: 'That did not go through', body: 'Check your connection and try again.' },
};

export default function EmailPreferences() {
  const [params] = useSearchParams();
  const token = params.get('t') ?? '';
  const [state, setState] = useState<State>(token === '' ? 'bad_link' : 'ask');
  const [busy, setBusy] = useState(false);
  usePageTitle('Email preferences · Beamwall');
  useNoIndex();

  const go = async (wanted: boolean) => {
    setBusy(true);
    const r = await setTips(token, wanted);
    setBusy(false);
    setState(r === 'done' ? (wanted ? 'back_on' : 'stopped') : r);
  };

  return (
    <div data-platform data-surface="night" className="app-bg min-h-dvh text-brand-fg">
      <MagicScope field count={12} className="grid min-h-dvh place-items-center px-5 py-10">
        <main className="liquid-glass relative w-full max-w-md rounded-3xl p-7 sm:p-10" aria-live="polite">
          <BeamyNote size="lg" title={WORDS[state].title} body={WORDS[state].body}>
            {(state === 'ask' || state === 'failed') && (
              <button type="button" className={MAIN} disabled={busy} onClick={() => void go(false)}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Stop the tips
              </button>
            )}
            {state === 'stopped' && <button type="button" className={QUIET} disabled={busy} onClick={() => void go(true)}>I changed my mind</button>}
            {(state === 'back_on' || state === 'bad_link') && <Link to="/" className={QUIET}>Go to Beamwall</Link>}
          </BeamyNote>
        </main>
      </MagicScope>
    </div>
  );
}
