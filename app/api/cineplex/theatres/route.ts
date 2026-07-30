import { NextRequest, NextResponse } from 'next/server';
import { authed } from '@/lib/auth';
import { listTheatres } from '@/lib/cineplex/catalog';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

// Optional ?lat=&lon=&postalCode=&city= to center the "nearby" group; defaults to Toronto/Fairview.
export async function GET(req: NextRequest) {
  if (!authed(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const p = new URL(req.url).searchParams;
  const lat = p.get('lat'), lon = p.get('lon');
  const geo = (lat && lon) || p.get('postalCode') || p.get('city')
    ? { lat: lat ? Number(lat) : undefined, lon: lon ? Number(lon) : undefined, postalCode: p.get('postalCode') || undefined, city: p.get('city') || undefined, region: 'Ontario' }
    : undefined;
  try {
    return NextResponse.json(await listTheatres(geo));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
