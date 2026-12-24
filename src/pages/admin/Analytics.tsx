/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * /admin/analytics/:section?. The address bar is the state: which section,
 * which dates, which event. So a view can be sent as a link, Back works, and
 * the agent steers the page the same way a person does.
 */
import { useCallback, useMemo, useRef } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import AnalyticsPage from '../../components/analytics/AnalyticsPage';
import { AnalyticsStore } from '../../components/analytics/store';
import type { View } from '../../lib/analytics/catalog';
import { liveSource, type Source } from '../../lib/analytics/client';
import { readViewParams, viewPath } from '../../lib/analytics/model';

export function AnalyticsRoute({ base, source, sample }: { base: string; source: Source; sample?: boolean }) {
  const { section } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const view = useMemo(() => readViewParams(section, params), [section, params]);
  const latest = useRef(view);
  latest.current = view;
  const setView = useCallback((change: Partial<View>) => {
    const next = { ...latest.current, ...change };
    latest.current = next;
    // a new section is a place to come back to; a filter is not
    void navigate(viewPath(base, next), { replace: change.section === undefined });
  }, [navigate, base]);
  return <AnalyticsStore view={view} setView={setView} source={source}><AnalyticsPage sample={sample} /></AnalyticsStore>;
}

export default function Analytics() {
  return <AnalyticsRoute base="/admin/analytics" source={liveSource} />;
}
