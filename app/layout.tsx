import type { Metadata, Viewport } from 'next';
import './globals.css';
import { ToastHost } from './Toast';

export const metadata: Metadata = {
  title: 'SeatWatcher',
  description: 'Watch Cineplex seats — get pinged when your row opens up.',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icon.svg' },
};
export const viewport: Viewport = { themeColor: '#0a0b0f' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@500;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>{children}<ToastHost /></body>
    </html>
  );
}
