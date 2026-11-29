import { ImageResponse } from 'next/og';

export const dynamic = 'force-static';

// App icon: the SeatWatcher mark (screen line + seat) in projector amber on near-black.
export function GET(req: Request) {
  const size = Math.min(1024, Math.max(16, Number(new URL(req.url).searchParams.get('size') || 512)));
  const u = size / 24;
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', position: 'relative', background: '#0d0d0e' }}>
        <div style={{ position: 'absolute', left: 5 * u, top: 5 * u, width: 14 * u, height: 1.6 * u, borderRadius: u, background: '#f0b44c' }} />
        <div style={{ position: 'absolute', left: 8 * u, top: 10 * u, width: 8 * u, height: 7.5 * u, borderRadius: 1.8 * u, background: '#f0b44c' }} />
        <div style={{ position: 'absolute', left: 6.2 * u, top: 12.5 * u, width: 1.6 * u, height: 5 * u, borderRadius: u, background: '#f0b44c', opacity: 0.55 }} />
        <div style={{ position: 'absolute', left: 16.2 * u, top: 12.5 * u, width: 1.6 * u, height: 5 * u, borderRadius: u, background: '#f0b44c', opacity: 0.55 }} />
      </div>
    ),
    { width: size, height: size },
  );
}
