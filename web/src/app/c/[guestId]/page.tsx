'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { isAxiosError } from 'axios';
import {
  celebrationService,
  type Invitation,
  type PublicCelebrationGuest,
} from '@/lib/api';
import GuestPage from '@/components/guest/GuestPage';
import '@/components/guest/guest.css';

function GuestState({ title, body, busy = false }: { title?: string; body?: string; busy?: boolean }) {
  return (
    <div className="gp">
      <div className="gp-state" aria-busy={busy || undefined}>
        {busy ? <div className="gp-spin" /> : (
          <div>
            <p className="gp-k">bidden</p>
            <h1 className="gp-h">{title}</h1>
            <p className="gp-p">{body}</p>
          </div>
        )}
      </div>
    </div>
  );
}

/** A celebration guest's one page (/c/<guest id>): every event they're invited to, as tabs.
 *  Everything comes back in one request: many guests share one address (venue Wi-Fi),
 *  and the API limits requests per address for people not signed in. */
export default function CelebrationGuestPage() {
  const params = useParams();
  const guestId = params.guestId as string;
  const [data, setData] = useState<PublicCelebrationGuest | null>(null);
  const [invitations, setInvitations] = useState<Record<string, Invitation>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [failed, setFailed] = useState<'' | 'missing' | 'busy'>('');
  // Opening a tab counts as a view for that event, once per visit.
  const viewed = useRef(new Set<string>());

  const show = useCallback((guest: PublicCelebrationGuest) => {
    const list = guest.invitations ?? [];
    setInvitations(Object.fromEntries(list.map((inv) => [inv.id, inv])));
    setData(guest);
    setSelected((current) => (
      current && list.some((inv) => inv.id === current) ? current : guest.open_invitation_id ?? list[0]?.id ?? null
    ));
  }, []);

  useEffect(() => {
    // The ?e= link picks the starting tab; the server counts that view.
    const open = new URLSearchParams(window.location.search).get('e');
    celebrationService.publicGuest(guestId, { open })
      .then((guest) => {
        if (guest.open_invitation_id) viewed.current.add(guest.open_invitation_id);
        show(guest);
      })
      .catch((err) => setFailed(isAxiosError(err) && err.response?.status === 429 ? 'busy' : 'missing'));
  }, [guestId, show]);

  const select = (invitationId: string) => {
    setSelected(invitationId);
    const event = data?.events.find((e) => e.invitation_id === invitationId);
    if (event) {
      const url = new URL(window.location.href);
      url.searchParams.set('e', event.event_id);
      window.history.replaceState(null, '', url.toString());
    }
    if (!viewed.current.has(invitationId)) {
      viewed.current.add(invitationId);
      celebrationService.publicGuest(guestId, { view: invitationId }).then(show).catch(() => {});
    }
  };

  const update = (inv: Invitation) => setInvitations((all) => ({ ...all, [inv.id]: inv }));

  const removeDetails = async () => {
    show(await celebrationService.removeMyDetails(guestId));
  };

  if (failed === 'busy') {
    return <GuestState title="Too many tries" body="Please wait a minute, then open your link again." />;
  }
  if (failed) {
    return (
      <GuestState
        title="We could not find this invitation"
        body="The link may be wrong, or the host may have removed it. Ask the host to send it again."
      />
    );
  }
  if (!data) return <GuestState busy />;
  if (data.events.length === 0 || !selected || !invitations[selected]) {
    return (
      <GuestState
        title={data.celebration.name}
        body="The host hasn't added you to an event yet. Check back soon."
      />
    );
  }

  const look = (data.look_invitation_id && invitations[data.look_invitation_id]) || invitations[selected];

  return (
    <GuestPage
      invitation={invitations[selected]}
      onChange={update}
      celebration={{
        name: data.celebration.name,
        guestId,
        guestRef: data.guest.ref,
        look,
        tabs: data.events.map((e) => ({
          invitationId: e.invitation_id,
          name: e.name,
          date: e.date,
          startTime: e.start_time,
        })),
        onSelect: select,
        asoEbis: data.aso_ebis ?? [],
        onRemoveDetails: removeDetails,
        detailsRemoved: Boolean(data.guest.details_removed_at),
      }}
    />
  );
}
