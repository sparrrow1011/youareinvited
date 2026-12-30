import type { Metadata } from 'next';

const BACKEND_URL = (
  process.env.BACKEND_URL ??
  (process.env.NODE_ENV === 'development' ? 'http://127.0.0.1:8000' : 'https://backend.v0.youare-invited.com')
).replace(/\/$/, '');
const SERVER_API_BASE_URL = `${BACKEND_URL}/api`;
const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? SERVER_API_BASE_URL;
const API_ORIGIN = (() => {
  try { return new URL(API_BASE_URL).origin; } catch { return ''; }
})();

const resolveMedia = (path?: string | null): string => {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  return `${API_ORIGIN}${path.startsWith('/') ? path : `/${path}`}`;
};

// A guest's own page: their link is their key, so keep it out of search engines.
const PRIVATE = { index: false, follow: false };

/** The WhatsApp link preview: the guest's name, the celebration, and the card of
 *  the invitation that dresses their page. */
export async function generateMetadata({ params }: { params: { guestId: string } }): Promise<Metadata> {
  try {
    const res = await fetch(`${SERVER_API_BASE_URL}/celebration-guests/${params.guestId}/`, { cache: 'no-store' });
    if (!res.ok) throw new Error('not found');
    const data = await res.json();
    const lookId: string | undefined = data.look_invitation_id || data.events?.[0]?.invitation_id;
    let imageUrl = '';
    if (lookId) {
      const inv = await fetch(`${SERVER_API_BASE_URL}/invitations/${lookId}/`, { cache: 'no-store' });
      if (inv.ok) imageUrl = resolveMedia((await inv.json()).e_invite_image);
    }
    const title = `${data.guest.name}'s Invitation`;
    const description = `You're invited — ${data.celebration.name}`;
    return {
      title,
      description,
      robots: PRIVATE,
      openGraph: {
        title,
        description,
        images: imageUrl ? [{ url: imageUrl, width: 600, height: 900, alt: title }] : [],
        type: 'website',
      },
      twitter: { card: 'summary_large_image', title, images: imageUrl ? [imageUrl] : [] },
    };
  } catch {
    return { title: 'Your invitation', robots: PRIVATE };
  }
}

export default function CelebrationGuestLayout({ children }: { children: React.ReactNode }) {
  return children;
}
