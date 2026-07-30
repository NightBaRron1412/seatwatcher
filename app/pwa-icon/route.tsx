import { ImageResponse } from 'next/og';

export const dynamic = 'force-static';

export function GET(req: Request) {
  const size = Number(new URL(req.url).searchParams.get('size') || 512);
  const s = size * 0.62;
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0c0a09' }}>
        <div style={{ width: s, height: s * 0.66, borderRadius: s * 0.16, background: 'linear-gradient(135deg,#f5b642,#e4485c)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: s * 0.06 }}>
          {[0, 1, 2].map((i) => (
            <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: s * 0.06 }}>
              <div style={{ width: s * 0.12, height: s * 0.12, borderRadius: s * 0.03, background: '#1a1206' }} />
              <div style={{ width: s * 0.12, height: s * 0.12, borderRadius: s * 0.03, background: '#1a1206' }} />
            </div>
          ))}
        </div>
      </div>
    ),
    { width: size, height: size },
  );
}
