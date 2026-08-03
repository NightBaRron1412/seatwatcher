import { readFileSync } from 'fs';
import ws from 'ws';
if (typeof globalThis.WebSocket === 'undefined') globalThis.WebSocket = ws;
for (const l of readFileSync('.env.local','utf8').split('\n')) { const i=l.indexOf('='); if(i>0 && !l.startsWith('#')) process.env[l.slice(0,i)]=l.slice(i+1); }
const { createClient } = await import('@supabase/supabase-js');
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth:{persistSession:false} });
for (const t of ['watchers','showtimes_seen','poll_log','app_config','cpx_cache']) {
  const { count, error } = await db.from(t).select('*',{count:'exact',head:true});
  console.log(t, error ? 'ERR '+error.message : `ok (${count} rows)`);
}
