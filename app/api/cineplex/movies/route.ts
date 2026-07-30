import { NextRequest, NextResponse } from 'next/server';
import { authed } from '@/lib/auth';
import { listBookableMovies } from '@/lib/cineplex/catalog';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!authed(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  try {
    return NextResponse.json(await listBookableMovies());
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
