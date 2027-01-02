'use client';

import type { Invitation } from '@/lib/api';
import './bidden/guests.css';

export type RSVPFilter = '' | 'attending' | 'not_attending' | 'no_response';
/** "Checked in", or "2 of 4 in" for bigger parties; flags parties over their size. */
const arrivalLabel = (inv: Invitation): string => {
  if (!inv.checked_in) return inv.party_size > 1 ? `Pending · admits ${inv.party_size}` : 'Pending';
  if (inv.arrived_count > inv.party_size) return `${inv.arrived_count} of ${inv.party_size} in · over by ${inv.arrived_count - inv.party_size}`;
  if (inv.party_size > 1) return `${inv.arrived_count} of ${inv.party_size} in`;
  return 'Checked In';
};

export type CheckInStatusFilter = '' | 'checked_in' | 'pending';
export type OpenStatusFilter = '' | 'opened' | 'not_opened';

export const getRSVPLabel = (invitation: Invitation) => {
  if (!invitation.rsvp_responded_at) return 'No RSVP';
  return invitation.rsvp_attending ? 'Coming' : 'Not coming';
};

export const getRSVPBadgeClass = (invitation: Invitation) => {
  if (!invitation.rsvp_responded_at) return 'ba-st-wait';
  return invitation.rsvp_attending ? 'ba-st-yes' : 'ba-st-no';
};

export const getOpenLabel = (invitation: Invitation) => {
  if (!invitation.first_viewed_at) return 'Not opened';
  const countLabel = invitation.view_count === 1 ? '1 open' : `${invitation.view_count} opens`;
  return countLabel;
};

export const getLastOpenLabel = (invitation: Invitation) => {
  if (!invitation.last_viewed_at) return '';
  return new Date(invitation.last_viewed_at).toLocaleString();
};

const arrivalClass = (inv: Invitation) => {
  if (!inv.checked_in) return 'ba-st-wait';
  return inv.arrived_count > inv.party_size ? 'ba-st-warn' : 'ba-st-yes';
};

export interface EventGuestsSectionProps {
  invitations: Invitation[];
  invitationsLoading: boolean;
  invitationCount: number;
  totalGuests: number;
  /** Counts for the reply filter; leave out to show the filter without numbers. */
  rsvpCounts?: { coming: number; notComing: number; noReply: number } | null;
  invitationPage: number;
  invitationTotalPages: number;
  pageSize: number;
  search: string;
  debouncedSearch: string;
  rsvpFilter: RSVPFilter;
  checkInStatusFilter: CheckInStatusFilter;
  openStatusFilter: OpenStatusFilter;
  selectedIds: Set<string>;
  bulkSendLoading: boolean;
  bulkDeleteLoading: boolean;
  onSearchChange: (value: string) => void;
  onRsvpFilterChange: (value: RSVPFilter) => void;
  onCheckInStatusFilterChange: (value: CheckInStatusFilter) => void;
  onOpenStatusFilterChange: (value: OpenStatusFilter) => void;
  onPageChange: (updater: (page: number) => number) => void;
  onSelect: (id: string) => void;
  /** Tick or untick everyone on this page. */
  onSelectAll: () => void;
  /** Tick every guest that matches the filters, on all pages. */
  onSelectEveryone: () => void;
  selectingEveryone: boolean;
  onAddGuest: () => void;
  onPreview: (invitation: Invitation) => void;
  onEdit: (invitation: Invitation) => void;
  onUndoCheckIn: (id: string) => void;
  onDelete: (id: string) => void;
  onSendWhatsApp: () => void;
  onBulkDelete: () => void;
}

/** Small round icon button used for each guest's actions. */
function RowAction({ icon, label, onClick, tone }: { icon: string; label: string; onClick: () => void; tone?: 'danger' }) {
  return (
    <button type="button" onClick={onClick} className={`ba-g-act${tone === 'danger' ? ' is-danger' : ''}`} title={label} aria-label={label}>
      <span className="material-symbols-outlined" aria-hidden="true">{icon}</span>
    </button>
  );
}

/**
 * Organizer Guests tab: search/filters, invitation list (mobile cards +
 * desktop table), bulk actions, and pagination.
 */
export default function EventGuestsSection({
  invitations,
  invitationsLoading,
  invitationCount,
  totalGuests,
  rsvpCounts,
  invitationPage,
  invitationTotalPages,
  pageSize,
  search,
  debouncedSearch,
  rsvpFilter,
  checkInStatusFilter,
  openStatusFilter,
  selectedIds,
  bulkSendLoading,
  bulkDeleteLoading,
  onSearchChange,
  onRsvpFilterChange,
  onCheckInStatusFilterChange,
  onOpenStatusFilterChange,
  onPageChange,
  onSelect,
  onSelectAll,
  onSelectEveryone,
  selectingEveryone,
  onAddGuest,
  onPreview,
  onEdit,
  onUndoCheckIn,
  onDelete,
  onSendWhatsApp,
  onBulkDelete,
}: EventGuestsSectionProps) {
  const hasActiveFilters = Boolean(debouncedSearch || rsvpFilter || checkInStatusFilter || openStatusFilter);
  const allSelected = invitations.length > 0 && invitations.every((inv) => selectedIds.has(inv.id));
  const replyFilters: { value: RSVPFilter; label: string; count?: number }[] = [
    { value: '', label: 'All', count: totalGuests },
    { value: 'attending', label: 'Coming', count: rsvpCounts?.coming },
    { value: 'not_attending', label: 'Not coming', count: rsvpCounts?.notComing },
    { value: 'no_response', label: 'No reply', count: rsvpCounts?.noReply },
  ];

  return (
    <div className="ba-g">
      {/* Filters */}
      <div className="ba-g-bar">
        <div className="ba-g-seg" role="group" aria-label="Filter by reply">
          {replyFilters.map((f) => (
            <button
              key={f.value || 'all'}
              type="button"
              aria-pressed={rsvpFilter === f.value}
              onClick={() => onRsvpFilterChange(f.value)}
            >
              {f.label}
              {f.count !== undefined && <em>{f.count}</em>}
            </button>
          ))}
        </div>

        <label className="ba-search ba-g-search">
          <span className="material-symbols-outlined" aria-hidden="true">search</span>
          <input
            type="search"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Name, seat, tag or phone"
            aria-label="Search guests"
          />
        </label>

        <label className="ba-g-select">
          <span className="sr-only">Arrival</span>
          <select
            value={checkInStatusFilter}
            onChange={(event) => onCheckInStatusFilterChange(event.target.value as CheckInStatusFilter)}
          >
            <option value="">Any arrival</option>
            <option value="checked_in">Checked in</option>
            <option value="pending">Not arrived</option>
          </select>
          <span className="material-symbols-outlined" aria-hidden="true">expand_more</span>
        </label>

        <label className="ba-g-select">
          <span className="sr-only">Invitation opened</span>
          <select
            value={openStatusFilter}
            onChange={(event) => onOpenStatusFilterChange(event.target.value as OpenStatusFilter)}
          >
            <option value="">Opened or not</option>
            <option value="opened">Opened</option>
            <option value="not_opened">Not opened</option>
          </select>
          <span className="material-symbols-outlined" aria-hidden="true">expand_more</span>
        </label>
      </div>

      {/* Selected guests */}
      {selectedIds.size > 0 && (
        <div className="ba-g-bulk" role="region" aria-label="Selected guests">
          <span>
            <b>{selectedIds.size} selected</b>
          </span>
          {selectedIds.size < invitationCount && (
            <button
              type="button"
              onClick={onSelectEveryone}
              disabled={selectingEveryone || bulkDeleteLoading || bulkSendLoading}
              className="ba-g-bulk-all"
            >
              {selectingEveryone ? 'Selecting…' : `Select all ${invitationCount.toLocaleString()}`}
            </button>
          )}
          <button
            type="button"
            onClick={onBulkDelete}
            disabled={bulkDeleteLoading || bulkSendLoading}
            className="ba-g-bulk-ghost"
          >
            <span className="material-symbols-outlined" aria-hidden="true">delete</span>
            {bulkDeleteLoading ? 'Deleting…' : 'Delete'}
          </button>
          <button
            type="button"
            onClick={onSendWhatsApp}
            disabled={bulkSendLoading || bulkDeleteLoading}
            className="fx-pill ba-pill-light ba-g-bulk-send"
          >
            <span className="material-symbols-outlined" aria-hidden="true">send</span>
            Send WhatsApp
          </button>
        </div>
      )}

      <div className="ba-card ba-g-card">
        {invitationsLoading ? (
          <div className="ba-g-empty">
            <span className="material-symbols-outlined animate-pulse" aria-hidden="true">hourglass_empty</span>
            <p>Loading guests…</p>
          </div>
        ) : invitations.length === 0 ? (
          <div className="ba-g-empty">
            <span className="material-symbols-outlined" aria-hidden="true">
              {debouncedSearch ? 'search_off' : 'group_add'}
            </span>
            <p>{hasActiveFilters ? 'No guests match your filters.' : 'No guests yet.'}</p>
            {!hasActiveFilters && (
              <button type="button" onClick={onAddGuest} className="fx-pill ba-ev-pill mt-5">
                Add your first guest
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Phones: one card per guest */}
            <ul className="ba-g-cards md:hidden">
              {invitations.map((inv) => (
                <li key={inv.id} className={selectedIds.has(inv.id) ? 'is-sel' : undefined}>
                  <div className="flex items-start gap-3">
                    <label className="-m-3 flex p-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(inv.id)}
                        onChange={() => onSelect(inv.id)}
                        className="ba-g-chk"
                        aria-label={`Select ${inv.name}`}
                      />
                    </label>
                    <div className="min-w-0 flex-1">
                      <button type="button" onClick={() => onPreview(inv)} className="ba-g-name">{inv.name}</button>
                      <p className="ba-g-sub">
                        {inv.seat_number ? `Seat ${inv.seat_number}` : 'No seat'}
                        {inv.tag ? ` · ${inv.tag}` : ''}
                      </p>
                      {inv.details_removed_at && (
                        <span className="ba-st ba-st-wait mt-2" title="This guest removed their phone number and notes. Their name stays for the gate.">
                          Removed their details
                        </span>
                      )}
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        <span className={`ba-st ${getRSVPBadgeClass(inv)}`}>{getRSVPLabel(inv)}</span>
                        <span className={`ba-st ${inv.first_viewed_at ? 'ba-st-soft' : 'ba-st-wait'}`}>{getOpenLabel(inv)}</span>
                        <span className={`ba-st ${arrivalClass(inv)}`}>{arrivalLabel(inv)}</span>
                      </div>
                    </div>
                  </div>
                  <div className="ba-g-card-acts">
                    <RowAction icon="visibility" label={`Preview ${inv.name}'s invitation`} onClick={() => onPreview(inv)} />
                    <RowAction icon="edit" label={`Edit ${inv.name}`} onClick={() => onEdit(inv)} />
                    {inv.checked_in && <RowAction icon="undo" label={`Undo check-in for ${inv.name}`} onClick={() => onUndoCheckIn(inv.id)} />}
                    <RowAction icon="delete" label={`Delete ${inv.name}`} onClick={() => onDelete(inv.id)} tone="danger" />
                  </div>
                </li>
              ))}
            </ul>

            {/* Tablets and up: table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="ba-g-table">
                <thead>
                  <tr>
                    <th className="w-12">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={onSelectAll}
                        className="ba-g-chk"
                        aria-label="Select all guests on this page"
                      />
                    </th>
                    <th>Guest</th>
                    <th>Reply</th>
                    <th>Invitation</th>
                    <th>Arrival</th>
                    <th className="text-right"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {invitations.map((inv) => (
                    <tr key={inv.id} className={selectedIds.has(inv.id) ? 'is-sel' : undefined}>
                      <td>
                        <input
                          type="checkbox"
                          checked={selectedIds.has(inv.id)}
                          onChange={() => onSelect(inv.id)}
                          className="ba-g-chk"
                          aria-label={`Select ${inv.name}`}
                        />
                      </td>
                      <td className="min-w-0">
                        <button type="button" onClick={() => onPreview(inv)} className="ba-g-name">{inv.name}</button>
                        <p className="ba-g-sub">
                          {inv.seat_number ? `Seat ${inv.seat_number}` : 'No seat'}
                          {inv.tag && <span className="ba-g-tag">{inv.tag}</span>}
                        </p>
                        {inv.details_removed_at && (
                          <span className="ba-st ba-st-wait mt-1.5" title="This guest removed their phone number and notes. Their name stays for the gate.">
                            Removed their details
                          </span>
                        )}
                      </td>
                      <td>
                        <span className={`ba-st ${getRSVPBadgeClass(inv)}`}>{getRSVPLabel(inv)}</span>
                      </td>
                      <td>
                        <span className={inv.first_viewed_at ? 'ba-g-open' : 'ba-g-open is-not'}>{getOpenLabel(inv)}</span>
                        {inv.last_viewed_at && <span className="ba-g-sub block">Last {getLastOpenLabel(inv)}</span>}
                      </td>
                      <td>
                        <span className={`ba-st ${arrivalClass(inv)}`}>{arrivalLabel(inv)}</span>
                      </td>
                      <td>
                        <div className="ba-g-acts">
                          <RowAction icon="visibility" label={`Preview ${inv.name}'s invitation`} onClick={() => onPreview(inv)} />
                          <RowAction icon="edit" label={`Edit ${inv.name}`} onClick={() => onEdit(inv)} />
                          {inv.checked_in && <RowAction icon="undo" label={`Undo check-in for ${inv.name}`} onClick={() => onUndoCheckIn(inv.id)} />}
                          <RowAction icon="delete" label={`Delete ${inv.name}`} onClick={() => onDelete(inv.id)} tone="danger" />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="ba-g-foot">
              <p>
                {hasActiveFilters
                  ? `${invitationCount} match${invitationCount !== 1 ? 'es' : ''} · `
                  : ''}
                Showing {(invitationPage - 1) * pageSize + 1}–{Math.min(invitationPage * pageSize, invitationCount)} of {invitationCount}
              </p>
              {invitationTotalPages > 1 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onPageChange((page) => Math.max(page - 1, 1))}
                    disabled={invitationPage <= 1 || invitationsLoading}
                    className="ba-g-page"
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">chevron_left</span>
                    Previous
                  </button>
                  <span className="ba-g-sub !mt-0">{invitationPage} / {invitationTotalPages}</span>
                  <button
                    type="button"
                    onClick={() => onPageChange((page) => Math.min(page + 1, invitationTotalPages))}
                    disabled={invitationPage >= invitationTotalPages || invitationsLoading}
                    className="ba-g-page"
                  >
                    Next
                    <span className="material-symbols-outlined" aria-hidden="true">chevron_right</span>
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
