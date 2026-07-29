import { chromium } from 'playwright';
const b = await chromium.launch({ headless: true, executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 1000, height: 1150 } });
await p.addInitScript(() => localStorage.setItem('sw_key', '7347dac22cf6c4c6257a3a6457b673a2'));
await p.goto('https://seatwatcher.vercel.app/', { waitUntil: 'networkidle' });
await p.waitForTimeout(2500);
await p.screenshot({ path: '/tmp/sw_final_dash.png', fullPage: true });
// open new-watcher wizard, choose movie+theatre to trigger real-rows + show new date controls
try {
  await p.getByText('New watcher').click({ timeout: 6000 }); await p.waitForTimeout(3500);
  await p.selectOption('select.input', { label: 'The Odyssey' }).catch(()=>{});
  await p.waitForTimeout(1200);
  await p.getByText('Fairview', { exact: false }).first().click().catch(()=>{});
  await p.waitForTimeout(4500); // sample-layout load
  await p.getByText('Pick days').click().catch(()=>{});
  await p.waitForTimeout(600);
  await p.screenshot({ path: '/tmp/sw_final_wizard.png', fullPage: true });
  console.log('ok');
} catch(e){ console.log('err', e.message); }
await b.close();
