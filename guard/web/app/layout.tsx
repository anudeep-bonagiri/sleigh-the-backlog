import type { Metadata } from 'next';
import { NAME, TAGLINE } from '@/lib/brand';
import './globals.css';

export const metadata: Metadata = { title: NAME, description: TAGLINE };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
