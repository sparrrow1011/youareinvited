'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { GoogleLogin } from '@react-oauth/google';
import GoogleAuthProvider from '@/components/GoogleAuthProvider';
import { authService } from '@/lib/api';
import { nextPathFromLocation, withNext } from '@/lib/nextPath';
import { withSignupSource } from '@/lib/signupSource';
import { Arrow, Lines } from '@/components/bidden/Editorial';
import Wordmark from '@/components/bidden/Wordmark';
import InviteMorph from '@/components/bidden/InviteMorph';
import '@/components/bidden/auth.css';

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
          <Wordmark clipId="bwm-signup" accent="#73F2DD" />
        </Link>
        <BackLink />
      </div>
      <InviteMorph />
      <div className="au-quote">
        <p className="fx-lbl">Your first event</p>
        <p>
          Starts with
          <br />
          <em>one list.</em>
        </p>
      </div>
    </aside>
  );
}

export default function SignupPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [signInHref, setSignInHref] = useState('/login');

  // Keep ?next= (e.g. a team invite link) when switching to sign in.
  useEffect(() => {
    setSignInHref(withSignupSource(withNext('/login', nextPathFromLocation())));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    setLoading(true);
    try {
      await authService.register(email, password);
      router.push(nextPathFromLocation());
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Registration failed. Try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSuccess = async (credentialResponse: { credential?: string }) => {
    if (!credentialResponse.credential) {
      setError('Google sign-up failed. Please try again.');
      return;
    }
    try {
      await authService.google(credentialResponse.credential);
      router.push(nextPathFromLocation());
    } catch {
      setError('Google sign-up failed. Please try again.');
    }
  };

  const describedBy = error ? 'signup-error' : undefined;

  return (
    <div className="bidden fx au">
      <ArtPanel />
      <main className="au-main">
        <div className="au-top">
          <BackLink />
        </div>
        <div className="au-body">
          <p className="fx-lbl">Create an account</p>
          <h1 className="fx-hl">
            <Lines>
              Start your
              <br />
              <em>guest list.</em>
            </Lines>
          </h1>
          <p className="fx-lead">Invites, RSVPs and the door for every event you host, in one place.</p>

          <form onSubmit={handleSubmit} className="au-form">
            <div className="fx-field">
              <label htmlFor="signup-email">Email</label>
              <input
                id="signup-email"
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
              <label htmlFor="signup-password">Password</label>
              <div className="au-pw">
                <input
                  id="signup-password"
                  name="new-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  spellCheck={false}
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? 'signup-password-hint signup-error' : 'signup-password-hint'}
                  placeholder="Min. 8 characters"
                  className="fx-input"
                />
                <button
                  type="button"
                  className="au-pw-btn"
                  aria-pressed={showPassword}
                  aria-controls="signup-password signup-confirm-password"
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
              <p id="signup-password-hint" className="sr-only">Use at least 8 characters.</p>
            </div>

            <div className="fx-field">
              <label htmlFor="signup-confirm-password">Confirm password</label>
              <input
                id="signup-confirm-password"
                name="confirm-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                spellCheck={false}
                minLength={8}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                required
                aria-invalid={error ? true : undefined}
                aria-describedby={describedBy}
                placeholder="Type it again"
                className="fx-input"
              />
            </div>

            {error && (
              <div id="signup-error" role="alert" className="au-err">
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
                  Creating account…
                </>
              ) : (
                <>
                  Create account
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
                onError={() => setError('Google sign-up failed. Please try again.')}
                shape="pill"
                theme="outline"
                size="large"
                text="signup_with"
              />
            </GoogleAuthProvider>
          </div>

          <p style={{ marginTop: 16, fontSize: 12, lineHeight: 1.5, textAlign: 'center', opacity: 0.75 }}>
            By creating an account you agree to our{' '}
            <Link href="/terms" className="fx-link">Terms of Service</Link> and{' '}
            <Link href="/privacy" className="fx-link">Privacy Policy</Link>.
          </p>

          <div className="au-alt">
            <span>Already have an account?</span>
            <Link href={signInHref} className="fx-link">
              Sign in
              <Arrow />
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
