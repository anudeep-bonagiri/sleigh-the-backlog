import type { Metadata, Viewport } from 'next';
import { Familjen_Grotesk, IBM_Plex_Mono } from 'next/font/google';
import Link from 'next/link';
import { Suspense } from 'react';
import { NAME, TAGLINE } from '@/lib/brand';
import { TARGET } from './site';
import { TryIt } from './try-it';
import './globals.css';

// Familjen Grotesk for all text. IBM Plex Mono only for requests, statuses, ids, code and diffs.
const sans = Familjen_Grotesk({ subsets: ['latin'], display: 'swap', variable: '--font-sans' });
const mono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400', '500', '600'], display: 'swap', variable: '--font-mono' });

export const metadata: Metadata = {
  title: NAME,
  description: TAGLINE,
  icons: { icon: [{ url: '/favicon.svg', type: 'image/svg+xml' }, { url: '/favicon.ico', sizes: '16x16 32x32 48x48' }] },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>
        <header className="site-head">
          <div className="wrap">
            <Link href="/" className="brand">{NAME}</Link>
            <nav className="head-nav" aria-label="Site">
              <Link href="/#how">How it works</Link>
              <Suspense fallback={<button type="button" className="btn" disabled>Run a scan on the demo shop</button>}>
                <TryIt />
              </Suspense>
            </nav>
          </div>
        </header>
        {children}
        <footer className="site-foot">
          <div className="wrap">
            The demo shop is <a target="_blank" rel="noopener noreferrer" href={TARGET.url}>{TARGET.name}</a>. Its data is fake and its holes are there on purpose. <Link href="/tour">3D tour of a run</Link>. <Link href="/deck">Slides</Link>. Built at Sleigh the Backlog, Dec 13 2026.
          </div>
        </footer>
      </body>
    </html>
  );
}
