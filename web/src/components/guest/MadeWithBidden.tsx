import Link from 'next/link';
import type { AsoEbiTarget } from '@/lib/api';
import { signupHref } from '@/lib/signupSource';

/** Foot of the gift screens. Invites the guest to host their own, except at a celebration of life. */
export default function MadeWithBidden({ target }: { target: AsoEbiTarget }) {
  return (
    <p className="mt-10 text-center text-xs text-on-surface-variant">
      Made with <Link href="/" className="font-semibold text-on-surface">bidden</Link>
      {target.occasion !== 'remembrance' && (
        <>
          <br />
          <Link
            href={signupHref('guest_gift', target.type === 'event' ? target.id : undefined)}
            className="inline-flex min-h-[44px] items-center font-semibold text-brand underline underline-offset-4"
          >
            Planning an event? Create your own
          </Link>
        </>
      )}
    </p>
  );
}
