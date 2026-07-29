import { NextRequest } from 'next/server';

export function authed(req: NextRequest): boolean {
  const key = process.env.EDIT_KEY;
  return !!key && req.headers.get('x-edit-key') === key;
}
export function cronOk(req: NextRequest): boolean {
  const key = process.env.CRON_SECRET;
  const q = new URL(req.url).searchParams.get('key');
  const bearer = req.headers.get('authorization')?.replace('Bearer ', '');
  return !!key && (q === key || bearer === key);
}
