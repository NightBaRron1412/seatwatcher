import { chromium } from 'playwright';
const b = await chromium.launch({ headless: true, executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const key = '7347dac22cf6c4c6257a3a6457b673a2';
// desktop
const d = await b.newPage({ viewport: { width: 1200, height: 900 } });
await d.addInitScript((k) => localStorage.setItem('sw_key', k), key);
await d.goto('https://seatwatcher.vercel.app/', { waitUntil: 'networkidle' });
await d.waitForTimeout(2500);
await d.screenshot({ path: '/tmp/a_desk.png', fullPage: true });
// expanded
try { await d.getByText('Details').first().click({ timeout: 5000 }); await d.waitForTimeout(5000); await d.screenshot({ path: '/tmp/a_expanded.png', fullPage: true }); } catch(e){ console.log('exp', e.message); }
// mobile
const m = await b.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
await m.addInitScript((k) => localStorage.setItem('sw_key', k), key);
await m.goto('https://seatwatcher.vercel.app/', { waitUntil: 'networkidle' });
await m.waitForTimeout(2500);
await m.screenshot({ path: '/tmp/a_mobile.png', fullPage: true });
// locked (no key)
const l = await b.newPage({ viewport: { width: 1200, height: 700 } });
await l.goto('https://seatwatcher.vercel.app/', { waitUntil: 'networkidle' });
await l.waitForTimeout(1500);
await l.screenshot({ path: '/tmp/a_locked.png' });
await b.close(); console.log('done');
