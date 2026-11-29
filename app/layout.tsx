import type { Metadata, Viewport } from 'next';
import './globals.css';
import { ToastHost } from './Toast';

export const metadata: Metadata = {
  title: 'SeatWatcher — the seats you want, the moment they open',
  description: 'SeatWatcher watches Cineplex showtimes and alerts you when seats that meet your rules become available.',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icon.svg', apple: '/pwa-icon?size=192' },
};
export const viewport: Viewport = {
  width: 'device-width', initialScale: 1, viewportFit: 'cover',
  themeColor: [{ media: '(prefers-color-scheme: dark)', color: '#0d0d0e' }, { media: '(prefers-color-scheme: light)', color: '#f5f3ee' }],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,400;6..72,500&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@500;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        {children}
        <ToastHost />
      </body>
    </html>
  );
}
