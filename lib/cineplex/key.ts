// Cineplex's Azure-APIM subscription key. It's public (shipped in Cineplex's own JS) but can rotate.
// We resolve it from env/DB, and auto-refresh by re-scraping + testing candidates when calls start failing.
import { getConfig, setConfig } from '../config';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';
let cached: string | null = null;

export async function getKey(): Promise<string> {
  if (cached) return cached;
  const fromDb = await getConfig<string | null>('cineplex_key', null);
  cached = fromDb || process.env.CINEPLEX_SUB_KEY || '';
  return cached;
}

async function testKey(k: string): Promise<boolean> {
  try {
    const r = await fetch('https://apis.cineplex.com/prod/cpx/theatrical/api/v1/theatres?language=en',
      { headers: { 'Ocp-Apim-Subscription-Key': k, Accept: 'application/json', 'User-Agent': UA } });
    if (!r.ok) return false;
    const t = await r.text();
    return t.toLowerCase().includes('theatre');
  } catch { return false; }
}

// scrape candidate 32-hex keys from the site's JS, rank those near "subscription/apim/key", test, store the winner
export async function refreshKey(): Promise<string | null> {
  try {
    const html = await (await fetch('https://www.cineplex.com/', { headers: { 'User-Agent': UA } })).text();
    const chunks = [...new Set(html.match(/\/_next\/static\/chunks\/[^"']+\.js/g) || [])].slice(0, 45);
    const ranked = new Map<string, number>(); // key -> score (higher = more likely)
    for (const c of chunks) {
      let body = '';
      try { body = await (await fetch('https://www.cineplex.com' + c, { headers: { 'User-Agent': UA } })).text(); } catch { continue; }
      for (const m of body.matchAll(/[0-9a-f]{32}/g)) {
        const key = m[0];
        const ctx = body.slice(Math.max(0, m.index! - 40), m.index! + 32).toLowerCase();
        const score = /subscription|ocp-apim|apimkey|subkey/.test(ctx) ? 2 : /key/.test(ctx) ? 1 : 0;
        ranked.set(key, Math.max(ranked.get(key) ?? 0, score));
      }
      if ([...ranked.values()].filter((v) => v >= 2).length >= 4) break;
    }
    const candidates = [...ranked.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k).slice(0, 10);
    for (const k of candidates) {
      if (await testKey(k)) { cached = k; await setConfig('cineplex_key', k); return k; }
    }
  } catch { /* fall through */ }
  return null;
}
