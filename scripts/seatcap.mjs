import { chromium } from 'playwright';
import { writeFileSync, mkdirSync } from 'fs';
mkdirSync('/tmp/cpx/seat', { recursive: true });
const isGw = (u)=>/apis\.cineplex\.com/.test(u) && !/(target\/|GetLocation|smart-banner)/i.test(u);
let n=0;
(async()=>{
  const b=await chromium.launch({headless:true,executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
  const c=await b.newContext({userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125 Safari/537.36',locale:'en-CA',viewport:{width:412,height:900},isMobile:true});
  const p=await c.newPage();
  p.on('response',async r=>{const u=r.url(); if(!isGw(u))return; let t=''; try{t=await r.text()}catch{} n++; const f='/tmp/cpx/seat/'+String(n).padStart(2,'0')+'.json'; writeFileSync(f,t.slice(0,300000)); console.log(`[${r.status()}] ${r.request().method()} ${u.split('?')[0]}  q=${decodeURIComponent((u.split('?')[1]||'').slice(0,120))}  (${t.length}b)`);});
  try{ await p.goto('https://www.cineplex.com/en-Mobile/ticketing/preview?theatreId=7115&showtimeId=253501&dbox=False',{waitUntil:'domcontentloaded',timeout:40000}); }catch(e){console.error('goto',e.message)}
  await p.waitForTimeout(9000);
  for(const sel of ['#onetrust-accept-btn-handler','button:has-text("Accept")']){try{const el=p.locator(sel).first(); if(await el.count()){await el.click({timeout:3000}); await p.waitForTimeout(4000);}}catch{}}
  await p.waitForTimeout(4000);
  await p.screenshot({path:'/tmp/cpx/seat/shot.png'}).catch(()=>{});
  await b.close();
})();
