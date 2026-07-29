import { NextResponse } from 'next/server';
import { listBookableMovies } from '@/lib/cineplex/catalog';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    return NextResponse.json(await listBookableMovies());
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
