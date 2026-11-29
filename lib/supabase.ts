import { createClient } from '@supabase/supabase-js';
import ws from 'ws';

// supabase-js v2 needs a global WebSocket at client construction; Node 20 lacks it.
if (typeof (globalThis as { WebSocket?: unknown }).WebSocket === 'undefined') {
  (globalThis as { WebSocket?: unknown }).WebSocket = ws;
}

// Test seam: engine tests swap in an in-memory fake. Never set in app code.
let override: ReturnType<typeof createClient> | null = null;
export function __setSvcForTests(c: unknown) { override = c as ReturnType<typeof createClient> | null; }

// Service-role client: server-only (API routes / poll engine). Bypasses RLS.
export function svc() {
  if (override) return override;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  return createClient(url, key, { auth: { persistSession: false } });
}
