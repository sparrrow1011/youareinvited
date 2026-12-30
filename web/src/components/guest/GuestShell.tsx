import type { ReactNode } from 'react';
import './guest.css';
import './shell.css';

const LOOKS = new Set(['wedding', 'trad', 'birthday', 'owambe', 'naming', 'thanksgiving', 'remembrance']);

/** Dresses a guest screen (aso-ebi, gifts, receipts) in the event's theme, so it
 *  matches the guest page the guest came from (B4). */
export default function GuestShell({ look, children }: { look?: string | null; children: ReactNode }) {
  return (
    <div className="gp gs" data-look={look && LOOKS.has(look) ? look : 'bidden'}>
      <div className="gs-band" aria-hidden="true" />
      {children}
    </div>
  );
}
