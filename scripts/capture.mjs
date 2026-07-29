// Step 0 capture: drive Cineplex booking flow, log apis.cineplex.com calls + save bodies.
import { chromium } from 'playwright';
import { writeFileSync, mkdirSync } from 'fs';

mkdirSync('/tmp/cpx', { recursive: true });
const HITS = [];
const isGw = (u) => /apis\.cineplex\.com/.test(u);
const boring = (u) => /(target\/|GetLocation|smart-banner|analytics|telemetry)/i.test(u);

(async () => {
  const browser = await chromium.launch({
    headless: true, executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-blink-features=AutomationControlled'],
  });
  const ctx = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
    locale: 'en-CA', viewport: { width: 1366, height: 900 },
  });
  const page = await ctx.newPage();
  let subKey = null;

  page.on('request', (req) => {
    const h = req.headers();
    if (h['ocp-apim-subscription-key']) subKey = h['ocp-apim-subscription-key'];
  });
  page.on('response', async (res) => {
    const u = res.url();
    if (!isGw(u) || boring(u)) return;
    let body = '';
    try { body = await res.text(); } catch {}
    const rec = { status: res.status(), method: res.request().method(), url: u, key: res.request().headers()['ocp-apim-subscription-key'] || null, bytes: body.length };
    HITS.push(rec);
    const fn = '/tmp/cpx/' + String(HITS.length).padStart(2, '0') + '.json';
    writeFileSync(fn, body.slice(0, 200000));
    console.log(`[${rec.status}] ${rec.method} ${u.split('?')[0]}  (${body.length}b) -> ${fn}`);
  });

  const goto = async (url, wait = 4000) => {
    try { await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 40000 }); await page.waitForTimeout(wait); }
    catch (e) { console.error('goto fail', url, e.message); }
  };
  const clickText = async (rx, wait = 4500) => {
    try {
      const el = page.getByText(rx, { exact: false }).first();
      if (await el.count()) { await el.click({ timeout: 8000 }); await page.waitForTimeout(wait); return true; }
    } catch (e) { console.error('click fail', rx, e.message); }
    return false;
  };

  const acceptCookies = async () => {
    for (const sel of ['#onetrust-accept-btn-handler', 'button:has-text("Accept All Cookies")', 'button:has-text("Accept")']) {
      try { const b = page.locator(sel).first(); if (await b.count()) { await b.click({ timeout: 4000 }); await page.waitForTimeout(800); console.log('cookies accepted via', sel); return; } } catch {}
    }
  };
  const clickTid = async (tid, wait = 5000) => {
    try { const el = page.locator(`[data-testid="${tid}"]`).first(); if (await el.count()) { await el.click({ timeout: 10000 }); await page.waitForTimeout(wait); return true; } } catch (e) { console.error('tid fail', tid, e.message); } return false;
  };

  console.log('=== homepage (buildId + key + cookies) ===');
  await goto('https://www.cineplex.com/', 4000);
  await acceptCookies();
  const buildId = await page.evaluate(() => { try { return JSON.parse(document.getElementById('__NEXT_DATA__').textContent).buildId; } catch { return null; } });
  console.log('buildId:', buildId, ' subKey:', subKey);

  console.log('=== movie: spider-man brand new day showtimes ===');
  await goto('https://www.cineplex.com/movie/spiderman-brand-new-day', 5000);
  await acceptCookies();
  await clickTid('get-tickets', 6000);
  // theatre picker inside the showtimes drawer
  await clickText(/change theatre|select.*theatre|find a theatre|add.*theatre|choose/i, 3500);
  try {
    const search = page.locator('input[type="search"], input[placeholder*="theatre" i], input[placeholder*="location" i]').first();
    if (await search.count()) { await search.fill('Fairview'); await page.waitForTimeout(2500); }
  } catch (e) { console.error('search fill', e.message); }
  await clickText(/fairview/i, 6000);
  // try to click a showtime chip (times look like 7:15 PM) to reach seat map
  try {
    const t = page.getByText(/\b\d{1,2}:\d{2}\s*(AM|PM)\b/i).first();
    if (await t.count()) { await t.click({ timeout: 8000 }); await page.waitForTimeout(7000); console.log('clicked a showtime'); }
  } catch (e) { console.error('showtime click', e.message); }
  await page.screenshot({ path: '/tmp/cpx/spider.png' }).catch(()=>{});

  console.log('=== the odyssey ===');
  await goto('https://www.cineplex.com/movie/the-odyssey', 5000);
  await acceptCookies();
  await clickTid('get-tickets', 6000);
  await clickText(/fairview/i, 5000);

  await browser.close();
  console.log('\n===== SUMMARY (' + HITS.length + ' gateway calls) =====');
  const seen = new Set();
  for (const h of HITS) {
    const k = h.method + ' ' + h.url.split('?')[0];
    if (seen.has(k)) continue; seen.add(k);
    console.log(`${h.status} ${h.method} ${h.url.split('?')[0]}`);
  }
  console.log('subKey:', subKey, ' buildId:', buildId);
  writeFileSync('/tmp/cpx/_index.json', JSON.stringify({ subKey, buildId, hits: HITS }, null, 2));
})();
