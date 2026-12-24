/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Client for the admin-analytics edge function. The page only ever talks to a
 * `Source`, so the public preview can hand it made-up numbers instead.
 */
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '../supabase';
import { fetchUsageReport, type AdminResult } from '../admin';
import type { UsageReport } from '../capacity';
import type { ChartSpec, Pin, Query, QueryResult, View } from './catalog';

export interface EventRow { slug: string; name: string; status: string; at: string }
export interface Start { events: EventRow[]; pins: Pin[]; sources: { posthog: boolean; ai: boolean } }
export interface Turn { role: 'user' | 'assistant'; text: string }
export interface AgentAnswer { answer: string; charts: { spec: ChartSpec; pin: boolean }[]; change: Partial<View>; lookups: string[] }

export interface Source {
  start(): Promise<AdminResult<Start>>;
  query(queries: Query[], tz: string): Promise<AdminResult<Record<string, QueryResult>>>;
  ask(turns: Turn[], view: View, tz: string, signal: AbortSignal): Promise<AdminResult<AgentAnswer>>;
  pin(spec: ChartSpec): Promise<AdminResult<{ pin: Pin }>>;
  unpin(id: string): Promise<AdminResult<{ ok: true }>>;
  usage(days: number): Promise<AdminResult<UsageReport>>;
}

async function call<T>(body: Record<string, unknown>, signal?: AbortSignal): Promise<AdminResult<T>> {
  try {
    const { data, error } = await supabase.functions.invoke('admin-analytics', { body, signal });
    if (error) {
      if (error instanceof FunctionsHttpError) {
        try {
          const res = (await error.context.json()) as { error?: string };
          return { data: null, error: res.error ?? 'internal' };
        } catch {
          return { data: null, error: 'internal' };
        }
      }
      return { data: null, error: 'network' };
    }
    const res = (data ?? {}) as { data?: T };
    return { data: res.data ?? null, error: res.data ? null : 'internal' };
  } catch (e) {
    console.error('[analytics]', e);
    return { data: null, error: 'network' };
  }
}

export const liveSource: Source = {
  start: () => call({ op: 'start' }),
  query: (queries, tz) => call({ op: 'query', queries, tz }),
  ask: (turns, view, tz, signal) => call({ op: 'ask', turns, view, tz }, signal),
  pin: (spec) => call({ op: 'pin', spec }),
  unpin: (id) => call({ op: 'unpin', id }),
  usage: fetchUsageReport,
};
