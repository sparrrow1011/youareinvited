'use client';

import { useCallback, useEffect, useState } from 'react';
import { isAxiosError } from 'axios';
import {
  teamService,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  type Event,
  type EventTeam,
  type MemberRole,
  type TeamInvite,
} from '@/lib/api';
import './bidden/guestpage.css';
import './bidden/sharing.css';
import './bidden/team.css';

interface EventTeamSectionProps {
  event: Event;
  currentUserId?: number;
  /** Called after the current user leaves the event. */
  onLeft: () => void;
}

const MEMBER_ROLES: MemberRole[] = ['co_host', 'planner', 'usher'];

const errorMessage = (error: unknown, fallback: string): string => {
  if (isAxiosError(error)) {
    const detail = (error.response?.data as { detail?: string } | undefined)?.detail;
    if (detail) return detail;
  }
  return fallback;
};

const whatsappShareUrl = (invite: TeamInvite, eventName: string): string => {
  const text = `You're invited to help run ${eventName} as ${ROLE_LABELS[invite.role].toLowerCase()} on bidden. Open this link to join: ${invite.url}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
};

const formatExpiry = (iso: string): string =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') || '?';

const ROLE_ICONS: Record<MemberRole, string> = {
  co_host: 'diversity_3',
  planner: 'edit_calendar',
  usher: 'qr_code_scanner',
};

/** Who helps run the event, invite links for new people, and leaving. */
export default function EventTeamSection({ event, currentUserId, onLeft }: EventTeamSectionProps) {
  const [team, setTeam] = useState<EventTeam | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [newRole, setNewRole] = useState<MemberRole>('co_host');
  const [newLabel, setNewLabel] = useState('');
  const [freshInvite, setFreshInvite] = useState<TeamInvite | null>(null);

  const load = useCallback(async () => {
    try {
      setTeam(await teamService.get(event.id));
      setLoadError(null);
    } catch (error) {
      setLoadError(errorMessage(error, 'Could not load the team. Try again.'));
    }
  }, [event.id]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (key: string, action: () => Promise<void>, fallback: string) => {
    setBusy(key);
    setActionError(null);
    setNotice(null);
    try {
      await action();
    } catch (error) {
      setActionError(errorMessage(error, fallback));
    } finally {
      setBusy(null);
    }
  };

  const copyLink = async (invite: TeamInvite) => {
    try {
      await navigator.clipboard.writeText(invite.url);
      setNotice('Invite link copied.');
    } catch {
      setNotice(`Copy this link: ${invite.url}`);
    }
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    run('create', async () => {
      const invite = await teamService.createInvite(event.id, newRole, newLabel.trim());
      setFreshInvite(invite);
      setNewLabel('');
      await load();
    }, 'Could not create the invite link.');
  };

  if (loadError) {
    return (
      <div className="ba-card ba-sh-sec">
        <p className="ba-sh-err" role="alert">{loadError}</p>
        <button type="button" onClick={load} className="ba-ghost ba-sh-copy">Try again</button>
      </div>
    );
  }

  if (!team) {
    return (
      <div className="ba-card ba-sh-sec">
        <p className="ba-sh-note" role="status">Loading team…</p>
      </div>
    );
  }

  const isOwner = team.can_manage_team;
  const me = team.members.find((member) => member.user_id === currentUserId);

  return (
    <div className={`ba-tm${isOwner ? '' : ' is-solo'}`}>
      <section aria-labelledby="team-members-title" className="ba-card ba-sh-sec">
        <header className="ba-sh-hd">
          <p className="ba-kicker">Who&apos;s helping</p>
          <h2 id="team-members-title" className="ba-sh-h">
            The <em>team</em>
          </h2>
          <p className="ba-sh-sub">People who help run this event. Only the owner can add or remove people.</p>
        </header>

        <ul className="ba-tm-list">
          <li className="ba-tm-person">
            <span className="ba-tm-av is-owner" aria-hidden="true">{initials(team.owner.name)}</span>
            <div className="ba-tm-who">
              <p className="ba-tm-name">
                {team.owner.name}
                {team.owner.user_id === currentUserId && <span className="ba-tm-you"> (you)</span>}
              </p>
              <p className="ba-tm-mail">{team.owner.email}</p>
            </div>
            <span className="ba-tm-role is-owner">Owner</span>
          </li>
          {team.members.map((member) => (
            <li key={member.id} className="ba-tm-person">
              <span className="ba-tm-av" aria-hidden="true">{initials(member.name)}</span>
              <div className="ba-tm-who">
                <p className="ba-tm-name">
                  {member.name}
                  {member.user_id === currentUserId && <span className="ba-tm-you"> (you)</span>}
                </p>
                <p className="ba-tm-mail">{member.email}</p>
              </div>
              {isOwner ? (
                <div className="ba-tm-ctrls">
                  <label htmlFor={`role-${member.id}`} className="sr-only">Role for {member.name}</label>
                  <select
                    id={`role-${member.id}`}
                    value={member.role}
                    disabled={busy !== null}
                    onChange={(e) => run(`role-${member.id}`, async () => {
                      await teamService.changeRole(event.id, member.id, e.target.value as MemberRole);
                      await load();
                      setNotice(`${member.name} is now ${ROLE_LABELS[e.target.value as MemberRole].toLowerCase()}.`);
                    }, 'Could not change the role.')}
                    className="ba-in ba-tm-select"
                  >
                    {MEMBER_ROLES.map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
                  </select>
                  <button
                    type="button"
                    disabled={busy !== null}
                    aria-label={`Remove ${member.name}`}
                    title="Remove"
                    onClick={() => {
                      if (!window.confirm(`Remove ${member.name} from this event?`)) return;
                      run(`remove-${member.id}`, async () => {
                        await teamService.removeMember(event.id, member.id);
                        await load();
                        setNotice(`${member.name} was removed.`);
                      }, 'Could not remove this person.');
                    }}
                    className="ba-icon-btn ba-sh-del"
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">person_remove</span>
                  </button>
                </div>
              ) : (
                <span className="ba-tm-role">{ROLE_LABELS[member.role]}</span>
              )}
            </li>
          ))}
        </ul>

        {team.members.length === 0 && (
          <p className="ba-sh-empty ba-tm-empty">
            <span className="material-symbols-outlined" aria-hidden="true">group_add</span>
            {isOwner ? 'No one else yet. Invite a co-host, planner or usher.' : 'No one else yet.'}
          </p>
        )}

        {me && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => {
              if (!window.confirm(`Leave ${event.name}? You will lose access until the owner invites you again.`)) return;
              run('leave', async () => {
                await teamService.removeMember(event.id, me.id);
                onLeft();
              }, 'Could not leave the event.');
            }}
            className="ba-ghost ba-tm-leave"
          >
            <span className="material-symbols-outlined" aria-hidden="true">logout</span>
            Leave event
          </button>
        )}

        {(notice || actionError) && (
          <p className={actionError ? 'ba-sh-err' : 'ba-sh-ok'} role={actionError ? 'alert' : 'status'}>
            {actionError ?? notice}
          </p>
        )}
      </section>

      {isOwner && (
        <section aria-labelledby="team-invite-title" className="ba-card ba-sh-sec">
          <header className="ba-sh-hd">
            <p className="ba-kicker">Add a helper</p>
            <h2 id="team-invite-title" className="ba-sh-h">
              Invite <em>someone</em>
            </h2>
            <p className="ba-sh-sub">Create a link and send it on WhatsApp. It works once and expires after 7 days.</p>
          </header>

          <form onSubmit={handleCreate} className="ba-tm-form">
            <fieldset className="ba-tm-roles">
              <legend className="ba-gp-lbl">Role</legend>
              {MEMBER_ROLES.map((role) => (
                <label key={role} className={`ba-tm-rolecard${newRole === role ? ' is-on' : ''}`}>
                  <input
                    type="radio"
                    name="invite-role"
                    value={role}
                    checked={newRole === role}
                    onChange={() => setNewRole(role)}
                    className="sr-only"
                  />
                  <span className="ba-tm-role-icon" aria-hidden="true">
                    <span className="material-symbols-outlined">{ROLE_ICONS[role]}</span>
                  </span>
                  <span className="ba-tm-role-text">
                    <span className="ba-tm-role-name">{ROLE_LABELS[role]}</span>
                    <span className="ba-tm-role-desc">{ROLE_DESCRIPTIONS[role]}</span>
                  </span>
                  <span className="ba-tm-radio" aria-hidden="true" />
                </label>
              ))}
            </fieldset>
            <div>
              <label htmlFor="invite-label" className="ba-gp-lbl">
                Who is it for? <span className="ba-tm-opt">(optional)</span>
              </label>
              <input
                id="invite-label"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                maxLength={100}
                placeholder="e.g. Aunty Bisi, Gate 2"
                className="ba-in"
              />
            </div>
            <button type="submit" disabled={busy !== null} className="fx-pill ba-sh-btn ba-tm-create">
              <span className="material-symbols-outlined" aria-hidden="true">link</span>
              {busy === 'create' ? 'Creating…' : 'Create invite link'}
            </button>
          </form>

          {freshInvite && (
            <div className="ba-tm-fresh" role="status">
              <p className="ba-tm-fresh-k">Link ready</p>
              <p className="ba-tm-fresh-title">
                {ROLE_LABELS[freshInvite.role]}{freshInvite.label ? ` for ${freshInvite.label}` : ''}
              </p>
              <p className="ba-tm-fresh-url">{freshInvite.url}</p>
              <div className="ba-tm-fresh-acts">
                <a
                  href={whatsappShareUrl(freshInvite, event.name)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ba-tm-wa"
                >
                  Send on WhatsApp
                </a>
                <button type="button" onClick={() => copyLink(freshInvite)} className="ba-tm-copy">
                  <span className="material-symbols-outlined" aria-hidden="true">content_copy</span>
                  Copy link
                </button>
              </div>
            </div>
          )}

          {team.invites.length > 0 && (
            <div className="ba-tm-unused">
              <p className="ba-gp-lbl">Unused links</p>
              <ul className="ba-tm-links">
                {team.invites.map((invite) => (
                  <li key={invite.id} className="ba-tm-link">
                    <span className="ba-tm-role-icon is-sm" aria-hidden="true">
                      <span className="material-symbols-outlined">{ROLE_ICONS[invite.role]}</span>
                    </span>
                    <div className="ba-tm-who">
                      <p className="ba-tm-name">
                        {ROLE_LABELS[invite.role]}{invite.label ? ` · ${invite.label}` : ''}
                      </p>
                      <p className="ba-tm-mail">Expires {formatExpiry(invite.expires_at)}</p>
                    </div>
                    <div className="ba-tm-ctrls">
                      <a
                        href={whatsappShareUrl(invite, event.name)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ba-icon-btn"
                        aria-label="Send on WhatsApp"
                        title="Send on WhatsApp"
                      >
                        <span className="material-symbols-outlined" aria-hidden="true">send</span>
                      </a>
                      <button type="button" onClick={() => copyLink(invite)} className="ba-icon-btn" aria-label="Copy link" title="Copy link">
                        <span className="material-symbols-outlined" aria-hidden="true">content_copy</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy !== null}
                        aria-label="Cancel link"
                        title="Cancel link"
                        onClick={() => run(`revoke-${invite.id}`, async () => {
                          await teamService.revokeInvite(event.id, invite.id);
                          if (freshInvite?.id === invite.id) setFreshInvite(null);
                          await load();
                          setNotice('Invite link cancelled.');
                        }, 'Could not cancel the link.')}
                        className="ba-icon-btn ba-sh-del"
                      >
                        <span className="material-symbols-outlined" aria-hidden="true">link_off</span>
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
