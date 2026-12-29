'use client';

import { useEffect, useState, Suspense } from 'react';
import Wordmark from '@/components/bidden/Wordmark';
import { useRouter, useSearchParams } from 'next/navigation';
import { authService, api } from '@/lib/api';
import { setToken } from '@/lib/auth';
import Link from 'next/link';
import '@/components/bidden/solo.css';

type State = 'loading' | 'success' | 'error';

function VerifyEmailContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [state, setState] = useState<State>('loading');
  const [resendState, setResendState] = useState<'idle' | 'sent' | 'error'>('idle');

  useEffect(() => {
    const token = searchParams.get('token');
    if (!token) {
      setState('error');
      return;
    }

    api.get(`/auth/verify-email/?token=${encodeURIComponent(token)}`)
      .then((res) => {
        setToken(res.data.access);
        setState('success');
        setTimeout(() => router.push('/dashboard'), 1500);
      })
      .catch(() => setState('error'));
  }, [searchParams, router]);

  const handleResend = async () => {
    try {
      await authService.resendVerification();
      setResendState('sent');
    } catch {
      setResendState('error');
    }
  };

  if (state === 'loading') {
    return (
      <div role="status">
        <span className="ba-solo-spin" aria-hidden="true" />
        <h1 className="ba-solo-h">Checking <em>your link</em></h1>
        <p className="ba-solo-sub">Verifying your email…</p>
      </div>
    );
  }

  if (state === 'success') {
    return (
      <div>
        <span className="ba-solo-icon" aria-hidden="true"><span className="material-symbols-outlined">check_circle</span></span>
        <h1 className="ba-solo-h">Email <em>verified</em></h1>
        <p className="ba-solo-sub">Taking you to your events…</p>
      </div>
    );
  }

  return (
    <div>
      <span className="ba-solo-icon is-bad" aria-hidden="true"><span className="material-symbols-outlined">link_off</span></span>
      <h1 className="ba-solo-h">Link <em>expired</em></h1>
      <p className="ba-solo-sub">This verification link has expired or is invalid.</p>
      {resendState === 'idle' && (
        <div className="ba-solo-acts">
          <button type="button" onClick={handleResend} className="fx-pill">Send a new verification email</button>
        </div>
      )}
      {resendState === 'sent' && <p className="ba-solo-ok" role="status">Check your inbox for a new link.</p>}
      {resendState === 'error' && <p className="ba-solo-err" role="alert">Could not send email. Please sign in and try again.</p>}
      <Link href="/login" className="ba-solo-link">Back to sign in</Link>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <div className="ba-solo">
      <header className="ba-solo-top">
        <Link href="/" aria-label="bidden home">
          <Wordmark clipId="wm-verify" className="h-7 w-[100px]" />
        </Link>
      </header>
      <main className="ba-solo-main">
        <div className="ba-card ba-solo-card">
          <Suspense fallback={<span className="ba-solo-spin" aria-hidden="true" />}>
            <VerifyEmailContent />
          </Suspense>
        </div>
      </main>
    </div>
  );
}
