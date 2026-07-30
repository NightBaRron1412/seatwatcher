import { chromium } from 'playwright';
const b = await chromium.launch({ headless: true, executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 760, height: 1000 }, deviceScaleFactor: 2 });
await p.addInitScript((k) => localStorage.setItem('sw_key', k), '7347dac22cf6c4c6257a3a6457b673a2');
await p.goto('https://seatwatcher.vercel.app/', { waitUntil: 'networkidle' });
await p.waitForTimeout(2500);
try {
  // click Edit on the Spider-Man card (2nd)
  const edits = p.getByRole('button', { name: 'Edit' });
  await edits.nth(1).click({ timeout: 6000 });
  await p.waitForTimeout(5000); // sample-layout load
  const sm = p.locator('.seatmap').first();
  await sm.scrollIntoViewIfNeeded();
  await p.waitForTimeout(500);
  await sm.screenshot({ path: '/tmp/wizgrid.png' });
  console.log('ok');
} catch(e){ console.log('err', e.message); await p.screenshot({path:'/tmp/wizgrid.png',fullPage:true}); }
await b.close();
