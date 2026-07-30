import { NextRequest, NextResponse } from 'next/server';
import { authed } from '@/lib/auth';

export const dynamic = 'force-dynamic';

// GET /api/auth -> 200 {ok:true} if x-edit-key is valid, else 401. Used to validate unlock.
export async function GET(req: NextRequest) {
  if (!authed(req)) return NextResponse.json({ ok: false }, { status: 401 });
  return NextResponse.json({ ok: true });
}
