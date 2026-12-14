// The stage deck: /deck. Arrow keys or click to move, F for full screen. Every number on it comes from
// the run records or from a sourced report, the same ones docs/SUBMISSION.md cites.
import type { Metadata } from 'next';
import { Deck } from './deck';
import './deck.css';

export const metadata: Metadata = {
  title: 'Riposte: the talk',
  robots: { index: false },
};

export default function DeckPage() {
  return <Deck />;
}
