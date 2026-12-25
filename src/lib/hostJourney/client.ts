/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * What /admin/host-emails and /email-preferences read and write. Nothing here
 * throws; a failure is a value the page can word.
 */
import { supabase } from '../supabase';
import { normalizeSettings, type JourneySettings, type StepId } from '.';

export interface SentEmail { id: string; step: string; to: string; status: string; error: string | null; at: string }
export interface NextEmail { email: string; step: string; event: string | null }

export interface HostEmailSource {
  settings: () => Promise<JourneySettings | null>;
  save: (s: JourneySettings) => Promise<boolean>;
  /** null = could not be read. */
  sent: () => Promise<SentEmail[] | null>;
  next: () => Promise<NextEmail[] | null>;
  /** The address it went to, or null. */
  test: (step: StepId) => Promise<string | null>;
}

const KEY = 'host_journey';

export const liveSource: HostEmailSource = {
  settings: async () => {
    const { data, error } = await supabase.from('platform_settings').select('value').eq('key', KEY).maybeSingle();
    if (error) { console.warn('[hostJourney] settings', error); return null; }
    return normalizeSettings(data?.value);
  },
  save: async (s) => {
    // upsert + select: a write that touched no row must not look saved.
    const { data, error } = await supabase.from('platform_settings').upsert({ key: KEY, value: s }, { onConflict: 'key' }).select('key');
    if (error) console.warn('[hostJourney] save', error);
    return error === null && (data ?? []).length === 1;
  },
  sent: async () => {
    const { data, error } = await supabase.from('host_emails')
      .select('id, step, to_email, status, error, created_at').order('created_at', { ascending: false }).limit(100);
    if (error) { console.warn('[hostJourney] sent', error); return null; }
    return (data ?? []).map((r) => ({
      id: r.id as string, step: r.step as string, to: r.to_email as string,
      status: r.status as string, error: r.error as string | null, at: r.created_at as string,
    }));
  },
  next: async () => {
    const { data, error } = await supabase.functions.invoke('host-journey', { body: { op: 'next' } });
    if (error) { console.warn('[hostJourney] next', error); return null; }
    return (data as { next?: NextEmail[] }).next ?? [];
  },
  test: async (step) => {
    const { data, error } = await supabase.functions.invoke('host-journey', { body: { op: 'test', step } });
    if (error) { console.warn('[hostJourney] test', error); return null; }
    return (data as { sentTo?: string }).sentTo ?? null;
  },
};

export type UnsubscribeResult = 'done' | 'bad_link' | 'failed';

export async function setTips(token: string, wanted: boolean): Promise<UnsubscribeResult> {
  const { error } = await supabase.functions.invoke('host-journey', { body: { op: 'unsub', token, undo: wanted } });
  if (!error) return 'done';
  const status = (error as { context?: { status?: number } }).context?.status;
  return status === 400 || status === 404 ? 'bad_link' : 'failed';
}
