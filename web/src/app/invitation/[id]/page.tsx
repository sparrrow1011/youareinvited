import { permanentRedirect } from 'next/navigation';

interface Props {
  params: { id: string };
}

/** The old guest page. Links already sent to guests now open the one guest page. */
export default function OldInvitationPage({ params }: Props) {
  permanentRedirect(`/invite/${encodeURIComponent(params.id)}`);
}
