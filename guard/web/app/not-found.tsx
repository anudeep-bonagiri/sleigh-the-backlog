import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="wrap">
      <p className="label">Not found</p>
      <h1>There is nothing at this address.</h1>
      <p className="lede">
        If it was a run, its records are gone or the id is wrong. <Link href="/">See the recent runs</Link>
      </p>
    </main>
  );
}
