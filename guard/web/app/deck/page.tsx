// The stage deck: /deck. Arrow keys or click to move, F for full screen. Every number on it comes from
// the run records or from a sourced report, the same ones docs/SUBMISSION.md cites.
import type { Metadata } from 'next';
import { Geist_Mono, Schibsted_Grotesk } from 'next/font/google';
import { Deck } from './deck';
import './deck.css';

const display = Schibsted_Grotesk({ subsets: ['latin'], weight: ['400', '500', '700', '800', '900'], variable: '--font-deck' });
const code = Geist_Mono({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-deck-mono' });

export const metadata: Metadata = {
  title: 'Riposte: the talk',
  robots: { index: false },
};

export default function DeckPage() {
  return (
    <div className={`${display.variable} ${code.variable}`}>
      <Deck />
    </div>
  );
}
