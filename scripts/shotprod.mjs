import { chromium } from 'playwright';
const b = await chromium.launch({ headless: true, executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 1000, height: 1100 } });
await p.addInitScript(() => localStorage.setItem('sw_key', '7347dac22cf6c4c6257a3a6457b673a2'));
await p.goto('https://seatwatcher.vercel.app/', { waitUntil: 'networkidle' });
await p.waitForTimeout(2500);
try { await p.getByText('Details').first().click({ timeout: 8000 }); await p.waitForTimeout(6000); } catch(e){ console.log('expand:', e.message); }
await p.screenshot({ path: '/tmp/sw_prod.png', fullPage: true });
console.log('shot ok');
await b.close();
