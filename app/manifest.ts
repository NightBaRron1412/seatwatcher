import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'SeatWatcher',
    short_name: 'SeatWatcher',
    description: 'Watch Cineplex seats — get pinged when your row opens up.',
    start_url: '/',
    display: 'standalone',
    background_color: '#0a0b0f',
    theme_color: '#0a0b0f',
    icons: [
      { src: '/pwa-icon?size=192', sizes: '192x192', type: 'image/png' },
      { src: '/pwa-icon?size=512', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/pwa-icon?size=512', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
