import { NextRequest, NextResponse } from 'next/server';
import { authed } from '@/lib/auth';
import { bookableDates } from '@/lib/cineplex/catalog';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!authed(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const filmId = Number(new URL(req.url).searchParams.get('filmId'));
  if (!filmId) return NextResponse.json({ error: 'filmId required' }, { status: 400 });
  try {
    return NextResponse.json(await bookableDates(filmId));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
