// All Cineplex HTTP lives here. Undocumented endpoints — cache, throttle, fail soft, self-heal the key.
import { getKey, refreshKey } from './key';

const BASE = 'https://apis.cineplex.com/prod';
const REQUEST_TIMEOUT_MS = 12_000;
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

// tiny in-process throttle: min gap between gateway calls
let last = 0;
const GAP_MS = 250;
async function throttle() {
  const wait = last + GAP_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  last = Date.now();
}

export async function cpxGet<T>(path: string, tries = 3): Promise<T> {
  let err: unknown;
  let refreshed = false;
  for (let i = 0; i < tries; i++) {
    await throttle();
    try {
      const key = await getKey();
      const res = await fetch(BASE + path, {
        headers: { 'Ocp-Apim-Subscription-Key': key, Accept: 'application/json', 'User-Agent': UA },
        cache: 'no-store',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      // key rotated/revoked -> re-scrape a working key once, then retry
      if ((res.status === 401 || res.status === 403) && !refreshed) {
        refreshed = true;
        await refreshKey();
        continue;
      }
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) throw new Error(`HTTP ${res.status} ${path}`);
      const text = await res.text();
      // Cineplex returns an empty 200 body for dates/theatres with no data — treat as "no results", not an error.
      if (!text.trim()) return null as T;
      return JSON.parse(text) as T;
    } catch (e) {
      err = e;
      await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
  }
  throw err instanceof Error ? err : new Error('cpxGet failed');
}

export { BASE };
