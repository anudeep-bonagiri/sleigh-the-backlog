import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import { NAME, TAGLINE } from '@/lib/brand';
import { TARGET } from './site';
import './globals.css';

export const metadata: Metadata = {
  title: NAME,
  description: TAGLINE,
  icons: { icon: [{ url: '/favicon.svg', type: 'image/svg+xml' }, { url: '/favicon.ico', sizes: '16x16 32x32 48x48' }] },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="site-head">
          <div className="wrap">
            <Link href="/" className="brand">{NAME}</Link>
          </div>
        </header>
        {children}
        <footer className="site-foot">
          <div className="wrap">
            The demo shop is <a href={TARGET.url}>{TARGET.name}</a>. Its data is fake and its holes are there on purpose. Built at Sleigh the Backlog, Dec 13 2026.
          </div>
        </footer>
      </body>
    </html>
  );
}
