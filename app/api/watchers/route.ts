import { NextRequest, NextResponse } from 'next/server';
import { authed } from '@/lib/auth';
import { svc } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { data, error } = await svc().from('watchers').select('*').order('created_at', { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

export async function POST(req: NextRequest) {
  if (!authed(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const b = await req.json();
  const row = {
    label: b.label || b.movie_title,
    status: 'active',
    film_id: b.film_id,
    movie_title: b.movie_title,
    poster_url: b.poster_url || null,
    theatre_ids: b.theatre_ids,
    theatre_names: b.theatre_names || [],
    target_date: b.target_date || null,
    date_range_start: b.date_range_start || null,
    date_range_end: b.date_range_end || null,
    format_filter: b.format_filter || null,
    rules: b.rules,
    channels: b.channels || { email: true, telegram: true },
    next_poll_at: new Date().toISOString(),
  };
  if (!row.film_id || !row.theatre_ids?.length || !row.rules)
    return NextResponse.json({ error: 'film_id, theatre_ids, rules required' }, { status: 400 });
  const { data, error } = await svc().from('watchers').insert(row).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}
