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

const sectionCard = 'bg-white/70 backdrop-blur-xl rounded-3xl border border-white/40 shadow-xl p-5 sm:p-6';
const sectionLabel = 'text-xs font-label font-semibold text-brand uppercase tracking-widest';
const smallButton =
  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border border-outline-variant/30 text-on-surface hover:border-brand/40 hover:text-brand transition-colors disabled:opacity-50';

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
      <div className={sectionCard}>
        <p className="text-sm text-red-600" role="alert">{loadError}</p>
        <button type="button" onClick={load} className={`${smallButton} mt-3`}>Try again</button>
      </div>
    );
  }

  if (!team) {
    return <div className={sectionCard}><p className="text-sm text-on-surface-variant" role="status">Loading team…</p></div>;
  }

  const isOwner = team.can_manage_team;
  const me = team.members.find((member) => member.user_id === currentUserId);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8">
      <section aria-labelledby="team-members-title" className={sectionCard}>
        <p id="team-members-title" className={`${sectionLabel} mb-1`}>Team</p>
        <p className="text-sm text-on-surface-variant mb-5">
          People who help run this event. Only the owner can add or remove people.
        </p>

        <ul className="divide-y divide-outline-variant/15">
          <li className="flex items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-on-surface truncate">
                {team.owner.name}
                {team.owner.user_id === currentUserId && <span className="font-normal text-on-surface-variant"> (you)</span>}
              </p>
              <p className="text-xs text-on-surface-variant truncate">{team.owner.email}</p>
            </div>
            <span className="text-xs font-semibold text-brand">Owner</span>
          </li>
          {team.members.map((member) => (
            <li key={member.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-on-surface truncate">
                  {member.name}
                  {member.user_id === currentUserId && <span className="font-normal text-on-surface-variant"> (you)</span>}
                </p>
                <p className="text-xs text-on-surface-variant truncate">{member.email}</p>
              </div>
              {isOwner ? (
                <div className="flex items-center gap-2">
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
                    className="h-8 rounded-full border border-outline-variant/30 bg-white px-3 text-xs"
                  >
                    {MEMBER_ROLES.map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
                  </select>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => {
                      if (!window.confirm(`Remove ${member.name} from this event?`)) return;
                      run(`remove-${member.id}`, async () => {
                        await teamService.removeMember(event.id, member.id);
                        await load();
                        setNotice(`${member.name} was removed.`);
                      }, 'Could not remove this person.');
                    }}
                    className={`${smallButton} hover:!border-red-300 hover:!text-red-600`}
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <span className="text-xs font-semibold text-on-surface-variant">{ROLE_LABELS[member.role]}</span>
              )}
            </li>
          ))}
        </ul>

        {team.members.length === 0 && (
          <p className="mt-2 text-sm text-on-surface-variant">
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
            className={`${smallButton} mt-5`}
          >
            Leave event
          </button>
        )}

        {(notice || actionError) && (
          <p className={`mt-4 text-sm ${actionError ? 'text-red-600' : 'text-on-surface-variant'}`} role={actionError ? 'alert' : 'status'}>
            {actionError ?? notice}
          </p>
        )}
      </section>

      {isOwner && (
        <section aria-labelledby="team-invite-title" className={sectionCard}>
          <p id="team-invite-title" className={`${sectionLabel} mb-1`}>Invite someone</p>
          <p className="text-sm text-on-surface-variant mb-5">
            Create a link and send it on WhatsApp. It works once and expires after 7 days.
          </p>

          <form onSubmit={handleCreate} className="space-y-4">
            <fieldset>
              <legend className="text-sm font-semibold text-on-surface mb-2">Role</legend>
              <div className="space-y-2">
                {MEMBER_ROLES.map((role) => (
                  <label
                    key={role}
                    className={`flex gap-3 rounded-2xl border px-4 py-3 cursor-pointer transition-colors ${
                      newRole === role ? 'border-brand bg-brand/5' : 'border-outline-variant/25 hover:border-brand/30'
                    }`}
                  >
                    <input
                      type="radio"
                      name="invite-role"
                      value={role}
                      checked={newRole === role}
                      onChange={() => setNewRole(role)}
                      className="mt-1 accent-brand"
                    />
                    <span>
                      <span className="block text-sm font-semibold text-on-surface">{ROLE_LABELS[role]}</span>
                      <span className="block text-xs text-on-surface-variant">{ROLE_DESCRIPTIONS[role]}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div>
              <label htmlFor="invite-label" className="text-sm font-semibold text-on-surface">
                Who is it for? <span className="font-normal text-on-surface-variant">(optional)</span>
              </label>
              <input
                id="invite-label"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                maxLength={100}
                placeholder="e.g. Aunty Bisi, Gate 2"
                className="mt-1 w-full h-11 rounded-full border border-outline-variant/30 bg-white px-4 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={busy !== null}
              className="w-full h-11 rounded-full bg-brand text-white text-sm font-semibold hover:bg-brand-dim transition-colors disabled:opacity-50"
            >
              {busy === 'create' ? 'Creating…' : 'Create invite link'}
            </button>
          </form>

          {freshInvite && (
            <div className="mt-5 rounded-2xl border border-brand/30 bg-brand/5 p-4" role="status">
              <p className="text-sm font-semibold text-on-surface">
                {ROLE_LABELS[freshInvite.role]} link ready{freshInvite.label ? ` for ${freshInvite.label}` : ''}
              </p>
              <p className="mt-1 text-xs text-on-surface-variant break-all">{freshInvite.url}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <a
                  href={whatsappShareUrl(freshInvite, event.name)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#25D366] text-white text-xs font-semibold"
                >
                  Send on WhatsApp
                </a>
                <button type="button" onClick={() => copyLink(freshInvite)} className={smallButton}>Copy link</button>
              </div>
            </div>
          )}

          {team.invites.length > 0 && (
            <div className="mt-6">
              <p className="text-sm font-semibold text-on-surface mb-2">Unused links</p>
              <ul className="divide-y divide-outline-variant/15">
                {team.invites.map((invite) => (
                  <li key={invite.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <div className="min-w-0">
                      <p className="text-sm text-on-surface truncate">
                        {ROLE_LABELS[invite.role]}{invite.label ? ` · ${invite.label}` : ''}
                      </p>
                      <p className="text-xs text-on-surface-variant">Expires {formatExpiry(invite.expires_at)}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <a
                        href={whatsappShareUrl(invite, event.name)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={smallButton}
                      >
                        WhatsApp
                      </a>
                      <button type="button" onClick={() => copyLink(invite)} className={smallButton}>Copy</button>
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => run(`revoke-${invite.id}`, async () => {
                          await teamService.revokeInvite(event.id, invite.id);
                          if (freshInvite?.id === invite.id) setFreshInvite(null);
                          await load();
                          setNotice('Invite link cancelled.');
                        }, 'Could not cancel the link.')}
                        className={`${smallButton} hover:!border-red-300 hover:!text-red-600`}
                      >
                        Cancel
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
