import type { Metadata } from 'next';
import Link from 'next/link';
import { LoopwellHybridHero } from './LoopwellHybridHero';

export const metadata: Metadata = {
  title: 'Loopwell — Sealed by hand, opened online',
  description: 'Six occasions, each a hand-sealed invitation that opens into a live digital invite.',
  robots: { index: false, follow: false },
};

export default function LoopwellPage() {
  return (
    <main className="bg-[#c5cfea]">
      <LoopwellHybridHero />
      <section className="flex min-h-[60vh] flex-col items-center justify-center gap-6 px-6 text-center text-[#24304f]">
        <h2 style={{ fontFamily: 'var(--font-noto-serif), Georgia, serif' }} className="max-w-2xl text-4xl leading-tight md:text-5xl">
          The ritual of paper. The reach of a link.
        </h2>
        <p className="max-w-md text-base opacity-75">
          RSVPs, countdowns, registries and directions live inside every invite you send.
        </p>
        <Link
          href="/signup"
          className="rounded-full bg-[#24304f] px-6 py-3 text-sm font-medium text-white transition hover:opacity-90"
        >
          Create your invitation
        </Link>
      </section>
    </main>
  );
}
