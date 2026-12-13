import Link from 'next/link';
import { TARGET } from './site';

export default function NotFound() {
  return (
    <main className="wrap">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/">{TARGET.name}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Not found</span>
      </nav>
      <h1>There is nothing at this address.</h1>
      <p className="lede">
        If it was a run, its records are gone or the id is wrong. <Link href="/#runs">See the recent runs</Link>
      </p>
    </main>
  );
}
