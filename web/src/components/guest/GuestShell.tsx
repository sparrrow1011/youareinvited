import type { ReactNode } from 'react';
import './guest.css';
import './shell.css';
import { LOOKS, pageColourVars } from '@/themes/colourways';

/** Dresses a guest screen (aso-ebi, gifts, receipts) in the event's theme, so it
 *  matches the guest page the guest came from (B4). */
export default function GuestShell({ look, colourway, children }: {
  look?: string | null;
  /** The host's colour option for that theme (B6). */
  colourway?: string | null;
  children: ReactNode;
}) {
  const themed = look && LOOKS.has(look) ? look : 'bidden';
  return (
    <div className="gp gs" data-look={themed} style={pageColourVars(themed, colourway)}>
      <div className="gs-band" aria-hidden="true" />
      {children}
    </div>
  );
}
