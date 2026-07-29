import { chromium } from 'playwright';
const b = await chromium.launch({ headless: true, executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 1000, height: 1200 } });
await p.addInitScript(() => localStorage.setItem('sw_key', 'demo'));
await p.goto('http://localhost:3200/', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(1500);
await p.screenshot({ path: '/tmp/sw_dash.png' });
// open wizard
try {
  await p.getByText('New watcher').click({ timeout: 5000 });
  await p.waitForTimeout(4000); // let movies + theatres load
  // pick a movie + a couple rows to show the builder populated
  await p.selectOption('select.input', { label: 'The Odyssey' }).catch(() => {});
  await p.waitForTimeout(1500);
  for (const L of ['G', 'H', 'J']) await p.getByRole('button', { name: L, exact: true }).first().click().catch(() => {});
  await p.waitForTimeout(500);
  await p.screenshot({ path: '/tmp/sw_wizard.png', fullPage: true });
  console.log('wizard shot ok');
} catch (e) { console.log('wizard err', e.message); }
await b.close();
