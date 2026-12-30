'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { isAxiosError } from 'axios';
import { GoogleLogin } from '@react-oauth/google';
import GoogleAuthProvider from '@/components/GoogleAuthProvider';
import { authService } from '@/lib/api';
import { withSignupSource } from '@/lib/signupSource';
import { Arrow, Lines } from '@/components/bidden/Editorial';
import Wordmark from '@/components/bidden/Wordmark';
import InviteMorph from '@/components/bidden/InviteMorph';
import '@/components/bidden/auth.css';

const DEFAULT_NEXT_PATH = '/dashboard';
const ALLOWED_NEXT_PATTERNS = [
  /^\/dashboard(?:\/|$|\?)/,
  /^\/events(?:\/|$|\?)/,
  /^\/join\/[A-Za-z0-9_-]+\/?$/,
];

const resolveNextPath = (next: string | null): string => {
  if (!next || !next.startsWith('/') || next.startsWith('//')) {
    return DEFAULT_NEXT_PATH;
  }
  return ALLOWED_NEXT_PATTERNS.some((pattern) => pattern.test(next))
    ? next
    : DEFAULT_NEXT_PATH;
};

function BackLink() {
  return (
    <Link href="/" className="fx-link au-back">
      <Arrow />
      Back to site
    </Link>
  );
}

function ArtPanel() {
  return (
    <aside className="au-art">
      <div className="au-art-top">
        <Link href="/" className="au-logo" aria-label="bidden, home">
          <Wordmark clipId="bwm-auth" accent="#73F2DD" />
        </Link>
        <BackLink />
      </div>
      <InviteMorph />
      <div className="au-quote">
        <p className="fx-lbl">Your events</p>
        <p>
          Every guest,
          <br />
          <em>by name.</em>
        </p>
      </div>
    </aside>
  );
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = resolveNextPath(searchParams.get('next'));
  const reason = searchParams.get('reason');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(
    reason === 'session-expired'
      ? 'Your session expired. Sign in again.'
      : reason === 'signed-out-everywhere'
        ? 'You are signed out on every device. Sign in again to continue.'
        : ''
  );
  const [loading, setLoading] = useState(false);
  const plainSignUp = next === DEFAULT_NEXT_PATH ? '/signup' : `/signup?next=${encodeURIComponent(next)}`;
  const [signUpHref, setSignUpHref] = useState(plainSignUp);

  useEffect(() => { setSignUpHref(withSignupSource(plainSignUp)); }, [plainSignUp]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await authService.login(email, password);
      router.push(next);
    } catch (err) {
      setError(isAxiosError(err) && err.response?.status === 429
        ? 'Too many tries. Please wait 10 minutes, then try again.'
        : 'Invalid email or password.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSuccess = async (credentialResponse: { credential?: string }) => {
    if (!credentialResponse.credential) {
      setError('Google sign-in failed. Please try again.');
      return;
    }
    try {
      await authService.google(credentialResponse.credential);
      router.push(next);
    } catch {
      setError('Google sign-in failed. Please try again.');
    }
  };

  const describedBy = error ? 'login-error' : undefined;

  return (
    <>
      <p className="fx-lbl">Sign in</p>
      <h1 className="fx-hl">
        <Lines>
          Welcome
          <br />
          <em>back.</em>
        </Lines>
      </h1>
      <p className="fx-lead">Your guest lists, invites and the door, right where you left them.</p>

      <form onSubmit={handleSubmit} className="au-form">
        <div className="fx-field">
          <label htmlFor="login-email">Email</label>
          <input
            id="login-email"
            name="email"
            type="email"
            autoComplete="email"
            spellCheck={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            placeholder="you@example.com"
            className="fx-input"
          />
        </div>

        <div className="fx-field">
          <label htmlFor="login-password">Password</label>
          <div className="au-pw">
            <input
              id="login-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              spellCheck={false}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              aria-invalid={error ? true : undefined}
              aria-describedby={describedBy}
              placeholder="Your password"
              className="fx-input"
            />
            <button
              type="button"
              className="au-pw-btn"
              aria-pressed={showPassword}
              aria-controls="login-password"
              onClick={() => setShowPassword((v) => !v)}
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>

        {error && (
          <div id="login-error" role="alert" className="au-err">
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <circle cx="10" cy="10" r="8" />
              <path d="M10 6v5M10 14h.01" />
            </svg>
            <p>{error}</p>
          </div>
        )}

        <button type="submit" disabled={loading} className="fx-pill au-submit">
          {loading ? (
            <>
              <span className="au-spin" aria-hidden="true" />
              Signing in…
            </>
          ) : (
            <>
              Sign in
              <Arrow />
            </>
          )}
        </button>
      </form>

      <p className="au-or">or</p>

      <div className="au-google">
        <GoogleAuthProvider>
          <GoogleLogin
            onSuccess={handleGoogleSuccess}
            onError={() => setError('Google sign-in failed. Please try again.')}
            shape="pill"
            theme="outline"
            size="large"
            text="signin_with"
          />
        </GoogleAuthProvider>
      </div>

      <div className="au-alt">
        <span>New to bidden?</span>
        <Link href={signUpHref} className="fx-link">
          Create an account
          <Arrow />
        </Link>
      </div>
    </>
  );
}

export default function LoginPage() {
  return (
    <div className="bidden fx au">
      <ArtPanel />
      <main className="au-main">
        <div className="au-top">
          <BackLink />
        </div>
        <div className="au-body">
          <Suspense fallback={<span className="au-spin" aria-label="Loading" />}>
            <LoginForm />
          </Suspense>
        </div>
      </main>
    </div>
  );
}
