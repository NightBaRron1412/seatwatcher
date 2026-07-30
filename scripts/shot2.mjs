import { chromium } from 'playwright';
const b = await chromium.launch({ headless: true, executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 1000, height: 950 }, deviceScaleFactor: 2 });
await p.addInitScript((k) => localStorage.setItem('sw_key', k), '7347dac22cf6c4c6257a3a6457b673a2');
await p.goto('https://seatwatcher.vercel.app/', { waitUntil: 'networkidle' });
await p.waitForTimeout(2500);
await p.screenshot({ path: '/tmp/sw_v2.png' });
try { await p.getByTitle('Settings (quiet hours)').click({ timeout: 4000 }); await p.waitForTimeout(1200); await p.screenshot({ path: '/tmp/sw_settings.png' }); } catch(e){ console.log('settings', e.message); }
await b.close(); console.log('ok');
