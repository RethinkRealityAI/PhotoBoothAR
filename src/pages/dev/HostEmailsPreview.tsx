/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * /host-emails-preview: the admin's host emails page without signing in, on
 * deploy previews and localhost only. Nothing is read from or sent by the
 * server: its switch and its test button only pretend.
 */
import { useState } from 'react';
import { ToastProvider } from '../../components/ui/Toast';
import { normalizeSettings } from '../../lib/hostJourney';
import type { HostEmailSource } from '../../lib/hostJourney/client';
import { previewAllowed } from '../../lib/wizard/createMagic';
import NotFound from '../NotFound';
import { HostEmailsScreen } from '../admin/HostEmails';

function sampleSource(): HostEmailSource {
  let saved = normalizeSettings({});
  const at = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
  return {
    settings: async () => saved,
    save: async (s) => { saved = s; return true; },
    sent: async () => (saved.on ? [
      { id: '1', step: 'welcome', to: 'ada@sample.host', status: 'sent', error: null, at: at(1) },
      { id: '2', step: 'after_event', to: 'tolu@sample.host', status: 'sent', error: null, at: at(5) },
    ] : []),
    next: async () => (saved.on ? [{ email: 'femi@sample.host', step: 'big_day', event: 'Femi’s 40th' }] : []),
    test: async () => 'you (this preview page does not send)',
  };
}

export default function HostEmailsPreview() {
  const [source] = useState(sampleSource);
  if (!previewAllowed(window.location.hostname)) return <NotFound />;
  return (
    <div data-platform data-surface="night" className="app-bg h-dvh overflow-y-auto">
      <ToastProvider><HostEmailsScreen source={source} /></ToastProvider>
    </div>
  );
}
