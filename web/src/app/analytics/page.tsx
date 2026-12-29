'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  AuthUser,
  InvitationAnalytics,
  authService,
  invitationService,
} from '@/lib/api';
import AppTopBar from '@/components/bidden/AppTopBar';
import VerificationBanner from '@/components/VerificationBanner';
import '@/components/bidden/home.css';
import '@/components/bidden/analytics.css';

const formatPercent = (value: number) => `${Math.round(value)}%`;

const formatEventDate = (value: string) => {
  try {
    return new Date(value).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return value;
  }
};

type MetricProps = {
  label: string;
  value: string | number;
  icon: string;
  detail: string;
};

function Metric({ label, value, icon, detail }: MetricProps) {
  return (
    <div className="ba-card ba-an-metric">
      <div className="ba-an-metric-top">
        <p className="ba-an-metric-label">{label}</p>
        <span className="material-symbols-outlined" aria-hidden="true">{icon}</span>
      </div>
      <p className="ba-an-metric-value">{value}</p>
      <p className="ba-an-metric-detail">{detail}</p>
    </div>
  );
}

const pct = (part: number, whole: number) => (whole ? Math.min(100, (part / whole) * 100) : 0);

export default function AnalyticsPage() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [analytics, setAnalytics] = useState<InvitationAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      authService.me(),
      invitationService.getAnalytics(),
    ])
      .then(([me, overview]) => {
        setUser(me);
        setAnalytics(overview);
      })
      .catch(() => setError('Failed to load analytics.'))
      .finally(() => setLoading(false));
  }, []);

  const handleExport = async () => {
    setExporting(true);
    setError('');

    try {
      const blob = await invitationService.exportAnalytics();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'bidden-analytics-report.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      setError('Failed to export analytics.');
    } finally {
      setExporting(false);
    }
  };

  const firstName = (user?.display_name || 'there').split(/\s+/)[0];

  const topTagMax = useMemo(() => (
    analytics?.tag_breakdown.length
      ? Math.max(...analytics.tag_breakdown.map((item) => item.count))
      : 1
  ), [analytics?.tag_breakdown]);

  const peakHourMax = useMemo(() => (
    analytics?.peak_check_in_times.length
      ? Math.max(...analytics.peak_check_in_times.map((item) => item.count))
      : 1
  ), [analytics?.peak_check_in_times]);

  const exportButton = (
    <button type="button" onClick={handleExport} disabled={exporting || !analytics} className="ba-ghost ba-an-export">
      <span className="material-symbols-outlined" aria-hidden="true">download</span>
      {exporting ? 'Exporting…' : 'Export CSV'}
    </button>
  );

  if (loading) {
    return (
      <div className="ba-home min-h-screen">
        <AppTopBar user={user} current="analytics" />
        <main className="ba-home-main">
          <div className="ba-an-skel" role="status" aria-label="Loading analytics">
            <i className="is-hero" /><i /><i /><i /><i />
          </div>
        </main>
      </div>
    );
  }

  if (!analytics || !user) {
    return (
      <div className="ba-home min-h-screen">
        <AppTopBar user={user} current="analytics" />
        <main className="ba-home-main">
          <div className="ba-card ba-an-empty">
            <p className="ba-an-err" role="alert">{error || 'Unable to load analytics.'}</p>
            <Link href="/dashboard" className="ba-ghost">
              <span className="material-symbols-outlined" aria-hidden="true">arrow_back</span>
              Back to home
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const { totals, funnel } = analytics;
  const hasInvitations = totals.invitations_sent > 0;
  const funnelSteps = [
    { label: 'Invites created', value: funnel.created, rate: 100, note: 'Every guest you added' },
    { label: 'Opened', value: funnel.viewed, rate: totals.view_rate, note: 'Opened their invite at least once' },
    { label: 'Arrived', value: funnel.arrived, rate: totals.check_in_rate, note: 'Checked in at the gate' },
  ];
  const statusTotal = analytics.guest_status.checked_in + analytics.guest_status.pending;

  return (
    <div className="ba-home min-h-screen">
      <AppTopBar user={user} current="analytics" />

      {!user.email_verified && <VerificationBanner />}

      <main className="ba-home-main">
        <div className="ba-hello">
          <div>
            <p className="ba-kicker">Across all your events</p>
            <h1 className="ba-title">How guests are <em>moving,</em> {firstName}.</h1>
          </div>
          {exportButton}
        </div>

        {error && <p className="ba-an-alert" role="alert">{error}</p>}
        {analytics.warning && <p className="ba-an-alert">{analytics.warning}</p>}

        <section aria-labelledby="an-funnel-title" className="ba-an-funnel">
          <div className="ba-an-funnel-hd">
            <p id="an-funnel-title" className="ba-an-funnel-k">From invite to the door</p>
            <p className="ba-an-funnel-sub">
              {totals.total_events} event{totals.total_events === 1 ? '' : 's'} · {totals.invitations_sent} invitation{totals.invitations_sent === 1 ? '' : 's'}
            </p>
          </div>
          <ol className="ba-an-steps">
            {funnelSteps.map((step, i) => (
              <li key={step.label} className="ba-an-step">
                <p className="ba-an-step-label">
                  <span>{String(i + 1).padStart(2, '0')}</span> {step.label}
                </p>
                <p className="ba-an-step-num">{step.value}</p>
                <div className="ba-an-step-bar" aria-hidden="true"><i style={{ width: `${Math.min(step.rate, 100)}%` }} /></div>
                <p className="ba-an-step-note">
                  <b>{formatPercent(step.rate)}</b> {step.note}
                </p>
              </li>
            ))}
          </ol>
        </section>

        <div className="ba-an-metrics">
          <Metric
            label="Invitations sent"
            value={totals.invitations_sent}
            icon="mail"
            detail={`${totals.total_events} active event${totals.total_events === 1 ? '' : 's'} in your workspace.`}
          />
          <Metric
            label="Invite opens"
            value={totals.invitation_opens}
            icon="visibility"
            detail={`${totals.viewed_invitations} unique invitation${totals.viewed_invitations === 1 ? '' : 's'} viewed.`}
          />
          <Metric
            label="Shares"
            value={totals.total_shares}
            icon="share"
            detail={`${totals.whatsapp_shares} on WhatsApp, ${totals.link_shares} by link.`}
          />
          <Metric
            label="Check-in rate"
            value={formatPercent(totals.check_in_rate)}
            icon="how_to_reg"
            detail={`${totals.checked_in} checked in, ${totals.pending} still to come.`}
          />
        </div>

        {!hasInvitations ? (
          <div className="ba-card ba-an-empty">
            <span className="ba-an-empty-icon" aria-hidden="true">
              <span className="material-symbols-outlined">analytics</span>
            </span>
            <h2 className="ba-an-empty-h">No numbers <em>yet</em></h2>
            <p className="ba-an-empty-sub">
              Add guests to your events and share invitation links first. This fills in as people open invites, share
              them, and get checked in at the venue.
            </p>
            <div className="ba-an-empty-acts">
              <Link href="/events/new" className="fx-pill ba-an-pill">
                <span className="material-symbols-outlined" aria-hidden="true">add</span>
                Create event
              </Link>
              <Link href="/dashboard" className="ba-ghost">Back to home</Link>
            </div>
          </div>
        ) : (
          <div className="ba-an-grid">
            <section aria-labelledby="an-events-title" className="ba-card ba-an-sec ba-an-events">
              <header className="ba-an-hd">
                <div>
                  <p className="ba-kicker">Event by event</p>
                  <h2 id="an-events-title" className="ba-an-h">Which events <em>convert</em></h2>
                </div>
                <p className="ba-an-count">{analytics.event_comparison.length} event{analytics.event_comparison.length === 1 ? '' : 's'}</p>
              </header>

              <div className="ba-an-table-wrap">
                <table className="ba-an-table">
                  <thead>
                    <tr>
                      <th scope="col">Event</th>
                      <th scope="col">Sent</th>
                      <th scope="col">Opened</th>
                      <th scope="col">Opens</th>
                      <th scope="col">Shares</th>
                      <th scope="col">Arrived</th>
                      <th scope="col">View rate</th>
                      <th scope="col">Check-in rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.event_comparison.map((row) => (
                      <tr key={row.event_id}>
                        <td>
                          <Link href={`/events/${row.event_id}`} className="ba-an-ev">{row.event_name}</Link>
                          <span className="ba-an-ev-date">{formatEventDate(row.event_date)}</span>
                        </td>
                        <td>{row.invitations_sent}</td>
                        <td>{row.viewed_invitations}</td>
                        <td>{row.invitation_opens}</td>
                        <td>{row.total_shares}</td>
                        <td>{row.checked_in}</td>
                        <td><span className="ba-an-rate"><i style={{ width: `${(Math.min(row.view_rate, 100) * 48) / 100}px` }} />{formatPercent(row.view_rate)}</span></td>
                        <td><span className="ba-an-rate is-teal"><i style={{ width: `${(Math.min(row.check_in_rate, 100) * 48) / 100}px` }} />{formatPercent(row.check_in_rate)}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <ul className="ba-an-cards">
                {analytics.event_comparison.map((row) => (
                  <li key={row.event_id} className="ba-an-card">
                    <div className="ba-an-card-hd">
                      <div>
                        <Link href={`/events/${row.event_id}`} className="ba-an-ev">{row.event_name}</Link>
                        <span className="ba-an-ev-date">{formatEventDate(row.event_date)}</span>
                      </div>
                      <Link href={`/events/${row.event_id}`} className="ba-icon-btn" aria-label={`Open ${row.event_name}`}>
                        <span className="material-symbols-outlined" aria-hidden="true">north_east</span>
                      </Link>
                    </div>
                    <dl className="ba-an-card-nums">
                      <div><dt>Sent</dt><dd>{row.invitations_sent}</dd></div>
                      <div><dt>Opened</dt><dd>{row.viewed_invitations}</dd></div>
                      <div><dt>Shares</dt><dd>{row.total_shares}</dd></div>
                      <div><dt>Arrived</dt><dd>{row.checked_in}</dd></div>
                      <div><dt>View rate</dt><dd>{formatPercent(row.view_rate)}</dd></div>
                      <div><dt>Check-in rate</dt><dd>{formatPercent(row.check_in_rate)}</dd></div>
                    </dl>
                  </li>
                ))}
              </ul>
            </section>

            <div className="ba-an-side">
              <section aria-labelledby="an-status-title" className="ba-card ba-an-sec">
                <p className="ba-kicker">Guest status</p>
                <h2 id="an-status-title" className="ba-an-h">Here <em>vs</em> on the way</h2>
                <div className="ba-an-split" aria-hidden="true">
                  <i className="is-in" style={{ width: `${pct(analytics.guest_status.checked_in, statusTotal)}%` }} />
                  <i className="is-pending" style={{ width: `${pct(analytics.guest_status.pending, statusTotal)}%` }} />
                </div>
                <dl className="ba-an-legend">
                  <div><dt><i className="is-in" />Checked in</dt><dd>{analytics.guest_status.checked_in}</dd></div>
                  <div><dt><i className="is-pending" />Pending</dt><dd>{analytics.guest_status.pending}</dd></div>
                </dl>
              </section>

              <section aria-labelledby="an-peak-title" className="ba-card ba-an-sec">
                <p className="ba-kicker">Peak check-in times</p>
                <h2 id="an-peak-title" className="ba-an-h">Busiest <em>arrivals</em></h2>
                {analytics.peak_check_in_times.length > 0 ? (
                  <ul className="ba-an-bars">
                    {analytics.peak_check_in_times.map((slot) => (
                      <li key={slot.hour}>
                        <span className="ba-an-bar-label">{slot.label}</span>
                        <span className="ba-an-bar"><i style={{ width: `${pct(slot.count, peakHourMax)}%` }} /></span>
                        <span className="ba-an-bar-v">{slot.count}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="ba-an-none">Check-in activity shows up here once guests start arriving.</p>
                )}
              </section>

              <section aria-labelledby="an-tags-title" className="ba-card ba-an-sec">
                <p className="ba-kicker">Guest tags</p>
                <h2 id="an-tags-title" className="ba-an-h">By <em>category</em></h2>
                {analytics.tag_breakdown.length > 0 ? (
                  <ul className="ba-an-tags">
                    {analytics.tag_breakdown.map((tag) => (
                      <li key={tag.tag}>
                        <div className="ba-an-tag-row">
                          <span className="ba-an-tag-name">{tag.tag}</span>
                          <span className="ba-an-tag-count">{tag.count}</span>
                        </div>
                        <span className="ba-an-bar"><i style={{ width: `${pct(tag.count, topTagMax)}%` }} /></span>
                        <p className="ba-an-tag-meta">
                          {tag.checked_in} checked in · {tag.pending} pending · {formatPercent(tag.check_in_rate)}
                        </p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="ba-an-none">Tag your guests (Family, VIP…) to see how each group shows up.</p>
                )}
              </section>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
