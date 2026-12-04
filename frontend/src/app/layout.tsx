import type { Metadata, Viewport } from 'next';
import { connection } from 'next/server';
import './globals.css';
import { Providers } from './providers';

export const metadata: Metadata = {
  title: 'MarketLens',
  description:
    'MarketLens is an open-source trading terminal with TradingView-style charts, 87 drawing tools, Market Replay, alerts, journaling, analytics, and risk-checked multi-account MT5 execution.',
  // Home Screen launches as a web app (no Safari chrome): required for iOS push.
  appleWebApp: {
    capable: true,
    title: 'MarketLens',
    statusBarStyle: 'black',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#070a12' },
    { media: '(prefers-color-scheme: light)', color: '#eef2f8' },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // A nonce is unique per request, so the root must not be statically cached.
  await connection();
  return (
    <html lang="en" className="theme-dark" suppressHydrationWarning>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
