import { timingSafeEqual } from 'node:crypto';
import { NextRequest } from 'next/server';

// constant-time compare so the key can't be recovered byte-by-byte from response timing
function same(a: string | null | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export function authed(req: NextRequest): boolean {
  return same(req.headers.get('x-edit-key'), process.env.EDIT_KEY);
}
export function cronOk(req: NextRequest): boolean {
  const key = process.env.CRON_SECRET;
  const q = new URL(req.url).searchParams.get('key');
  const bearer = req.headers.get('authorization')?.replace('Bearer ', '');
  return same(q, key) || same(bearer, key);
}
