/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * /analytics-preview: the whole admin analytics page on made-up numbers, for
 * review without signing in. Deploy previews and localhost only
 * (previewAllowed); beamwall.app shows the not-found page. It never calls the
 * server, so no real figure can appear here.
 */
import { useState } from 'react';
import { ToastProvider } from '../../components/ui/Toast';
import { sampleSource } from '../../lib/analytics/sample';
import { previewAllowed } from '../../lib/wizard/createMagic';
import NotFound from '../NotFound';
import { AnalyticsRoute } from '../admin/Analytics';

export default function AnalyticsPreview() {
  const [source] = useState(sampleSource);
  if (!previewAllowed(window.location.hostname)) return <NotFound />;
  return (
    <div data-platform data-surface="night" className="app-bg h-dvh overflow-y-auto">
      <ToastProvider><AnalyticsRoute base="/analytics-preview" source={source} sample /></ToastProvider>
    </div>
  );
}
