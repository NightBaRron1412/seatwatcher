import { ImageResponse } from 'next/og';

export const dynamic = 'force-static';

export function GET(req: Request) {
  const size = Number(new URL(req.url).searchParams.get('size') || 512);
  return new ImageResponse(
    (
      <div style={{
        width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'linear-gradient(135deg,#f43f5e,#8b5cf6)', fontSize: size * 0.5,
      }}>🎟️</div>
    ),
    { width: size, height: size },
  );
}
