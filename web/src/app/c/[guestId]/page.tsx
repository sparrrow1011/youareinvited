'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import {
  celebrationService,
  invitationService,
  type Invitation,
  type PublicCelebrationEvent,
  type PublicCelebrationGuest,
} from '@/lib/api';
import GuestPage from '@/components/guest/GuestPage';
import '@/components/guest/guest.css';

/** The event to open first: the one the link names, else the next one coming up, else the last. */
function firstEvent(events: PublicCelebrationEvent[], wanted: string | null): PublicCelebrationEvent | undefined {
  const named = wanted ? events.find((e) => e.event_id === wanted) : undefined;
  if (named) return named;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return events.find((e) => new Date(`${e.date}T00:00:00`) >= today) ?? events[events.length - 1];
}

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

/** A celebration guest's one page (/c/<guest id>): every event they're invited to, as tabs. */
export default function CelebrationGuestPage() {
  const params = useParams();
  const guestId = params.guestId as string;
  const [data, setData] = useState<PublicCelebrationGuest | null>(null);
  const [invitations, setInvitations] = useState<Record<string, Invitation>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  // Opening a tab counts as a view for that event, once per visit.
  const viewed = useRef(new Set<string>());

  const load = useCallback(async (wanted: string | null) => {
    const guest = await celebrationService.publicGuest(guestId);
    const first = firstEvent(guest.events, wanted);
    const loaded = await Promise.all(guest.events.map((e) => {
      const track = e.invitation_id === first?.invitation_id && !viewed.current.has(e.invitation_id);
      if (track) viewed.current.add(e.invitation_id);
      return invitationService.getById(e.invitation_id, { trackView: track });
    }));
    setInvitations(Object.fromEntries(loaded.map((inv) => [inv.id, inv])));
    setData(guest);
    setSelected((current) => (current && loaded.some((inv) => inv.id === current) ? current : first?.invitation_id ?? null));
  }, [guestId]);

  useEffect(() => {
    load(new URLSearchParams(window.location.search).get('e')).catch(() => setFailed(true));
    // Only on first open; the ?e= link picks the starting tab.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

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
      invitationService.getById(invitationId, { trackView: true })
        .then((inv) => setInvitations((all) => ({ ...all, [inv.id]: inv })))
        .catch(() => {});
    }
  };

  const update = (inv: Invitation) => setInvitations((all) => ({ ...all, [inv.id]: inv }));

  const removeDetails = async () => {
    await celebrationService.removeMyDetails(guestId);
    await load(null);
  };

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
