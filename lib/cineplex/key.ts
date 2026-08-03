// Cineplex's Azure-APIM subscription key. It's public (shipped in Cineplex's own JS) but can rotate.
// We resolve it from env/DB, and auto-refresh by re-scraping + testing candidates when calls start failing.
import { getConfig, setConfig } from '../config';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';
const PAGE_TIMEOUT_MS = 8_000;
const CHUNK_TIMEOUT_MS = 3_500;
const KEY_TEST_TIMEOUT_MS = 3_000;
let cached: string | null = null;

async function fetchText(url: string, timeoutMs: number): Promise<string> {
  const response = await fetch(url, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

export async function getKey(): Promise<string> {
  if (cached) return cached;
  const fromDb = await getConfig<string | null>('cineplex_key', null);
  cached = fromDb || process.env.CINEPLEX_SUB_KEY || '';
  return cached;
}

async function testKey(k: string): Promise<boolean> {
  try {
    const r = await fetch('https://apis.cineplex.com/prod/cpx/theatrical/api/v1/theatres?language=en', {
      headers: { 'Ocp-Apim-Subscription-Key': k, Accept: 'application/json', 'User-Agent': UA },
      signal: AbortSignal.timeout(KEY_TEST_TIMEOUT_MS),
    });
    if (!r.ok) return false;
    const t = await r.text();
    return t.toLowerCase().includes('theatre');
  } catch { return false; }
}

// scrape candidate 32-hex keys from the site's JS, rank those near "subscription/apim/key", test, store the winner
export async function refreshKey(): Promise<string | null> {
  try {
    const html = await fetchText('https://www.cineplex.com/', PAGE_TIMEOUT_MS);
    const chunks = [...new Set(html.match(/\/_next\/static\/chunks\/[^"']+\.js/g) || [])].slice(0, 24);
    const ranked = new Map<string, number>(); // key -> score (higher = more likely)
    for (let i = 0; i < chunks.length; i += 6) {
      const bodies = await Promise.all(chunks.slice(i, i + 6).map(async (chunk) => {
        try { return await fetchText('https://www.cineplex.com' + chunk, CHUNK_TIMEOUT_MS); }
        catch { return ''; }
      }));
      for (const body of bodies) {
        for (const m of body.matchAll(/[0-9a-f]{32}/g)) {
          const key = m[0];
          const ctx = body.slice(Math.max(0, m.index! - 40), m.index! + 32).toLowerCase();
          const score = /subscription|ocp-apim|apimkey|subkey/.test(ctx) ? 2 : /key/.test(ctx) ? 1 : 0;
          ranked.set(key, Math.max(ranked.get(key) ?? 0, score));
        }
      }
      if ([...ranked.values()].filter((v) => v >= 2).length >= 4) break;
    }
    const candidates = [...ranked.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k).slice(0, 5);
    for (const k of candidates) {
      if (await testKey(k)) { cached = k; await setConfig('cineplex_key', k); return k; }
    }
  } catch { /* fall through */ }
  return null;
}
