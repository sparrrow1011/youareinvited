'use client';

import { GoogleOAuthProvider } from '@react-oauth/google';

/** Loads Google's sign-in script, so wrap only the sign-in button, never a whole page tree. */
export default function GoogleAuthProvider({ children }: { children: React.ReactNode }) {
  return (
    <GoogleOAuthProvider clientId={process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? ''}>
      {children}
    </GoogleOAuthProvider>
  );
}
