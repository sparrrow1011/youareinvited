'use client';

import { useEffect, useState } from 'react';
import { invitationService, type Invitation } from '@/lib/api';
import GuestPage from '@/components/guest/GuestPage';
import '@/components/guest/guest.css';

export default function InviteClient({ id }: { id: string }) {
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    invitationService.getById(id, { trackView: true })
      .then(setInvitation)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) {
    return (
      <div className="gp">
        <div className="gp-state" aria-busy="true">
          <div className="gp-spin" />
        </div>
      </div>
    );
  }

  if (!invitation) {
    return (
      <div className="gp">
        <div className="gp-state">
          <div>
            <p className="gp-k">bidden</p>
            <h1 className="gp-h">We could not find this invitation</h1>
            <p className="gp-p">The link may be wrong, or the host may have removed it. Ask the host to send it again.</p>
          </div>
        </div>
      </div>
    );
  }

  return <GuestPage invitation={invitation} onChange={setInvitation} />;
}
