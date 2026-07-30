import { svc } from './supabase';

// tiny key/value store in app_config for global settings (quiet hours, resolved key, etc.)
export async function getConfig<T>(key: string, fallback: T): Promise<T> {
  try {
    const { data } = await svc().from('app_config').select('value').eq('key', key).maybeSingle();
    return (data?.value ?? fallback) as T;
  } catch { return fallback; }
}

export async function setConfig(key: string, value: unknown): Promise<void> {
  try { await svc().from('app_config').upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' }); } catch {}
}

export interface QuietHours { start: number; end: number } // ET hours [start,end); wraps midnight if start>end
export function inQuietHours(q: QuietHours | null, hourET: number): boolean {
  if (!q) return false;
  return q.start <= q.end ? (hourET >= q.start && hourET < q.end) : (hourET >= q.start || hourET < q.end);
}
export function nowHourET(): number {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Toronto', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
}
