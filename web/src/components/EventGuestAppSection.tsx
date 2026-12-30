'use client';

import type { Dispatch, SetStateAction } from 'react';
import type { EventGiftLink } from '@/lib/api';
import FormField from '@/components/FormField';
import './bidden/guestpage.css';

type GuestAppTemplate = 'classic' | 'spotlight';

export type GuestAppForm = {
  guest_app_template: GuestAppTemplate;
  start_time: string;
  venue_name: string;
  venue_address: string;
  google_maps_url: string;
  parking_info: string;
  hotel_info: string;
  travel_note: string;
  dress_code: string;
  hashtag: string;
  thank_you_message: string;
  schedule_items: Array<{ time: string; title: string; description: string; sort_order: number }>;
  gift_links: EventGiftLink[];
};

const GUEST_APP_TEMPLATES: Array<{ id: GuestAppTemplate; name: string; description: string }> = [
  {
    id: 'classic',
    name: 'Classic',
    description: 'A clean page with the reply buttons, QR code, location and guest details.',
  },
  {
    id: 'spotlight',
    name: 'Spotlight',
    description: 'A bolder welcome screen with quick actions for directions, schedule and gifts.',
  },
];

type TextKey = 'start_time' | 'venue_name' | 'venue_address' | 'google_maps_url' | 'parking_info' | 'hotel_info' | 'travel_note' | 'dress_code' | 'hashtag';
type FieldDef = { label: string; key: TextKey; type: string; placeholder: string; wide?: boolean };

const VENUE_FIELDS: FieldDef[] = [
  { label: 'Start time', key: 'start_time', type: 'time', placeholder: '' },
  { label: 'Venue name', key: 'venue_name', type: 'text', placeholder: 'e.g. The Civic Centre' },
  { label: 'Address', key: 'venue_address', type: 'text', placeholder: 'Street, city, country', wide: true },
  { label: 'Google Maps link', key: 'google_maps_url', type: 'url', placeholder: 'https://maps.google.com/...', wide: true },
];

const TRAVEL_FIELDS: FieldDef[] = [
  { label: 'Parking', key: 'parking_info', type: 'text', placeholder: 'Where guests should park' },
  { label: 'Hotel', key: 'hotel_info', type: 'text', placeholder: 'Recommended hotel or area' },
  { label: 'Travel note', key: 'travel_note', type: 'text', placeholder: 'Taxi, airport or arrival notes', wide: true },
  { label: 'Dress code (optional)', key: 'dress_code', type: 'text', placeholder: 'e.g. Aso-ebi: gold and green', wide: true },
  { label: 'Hashtag (optional)', key: 'hashtag', type: 'text', placeholder: 'e.g. #AdeAndTolu2027', wide: true },
];

export interface EventGuestAppSectionProps {
  form: GuestAppForm;
  onChange: Dispatch<SetStateAction<GuestAppForm>>;
  saving: boolean;
  saved: boolean;
  onSave: () => void;
}

/** A tiny drawing of each layout, so the choice is visual. */
function LayoutSketch({ id }: { id: GuestAppTemplate }) {
  return (
    <span className={`ba-gp-sketch is-${id}`} aria-hidden="true">
      <span className="ba-gp-sketch-hero" />
      {id === 'spotlight' ? (
        <span className="ba-gp-sketch-tiles"><i /><i /><i /></span>
      ) : (
        <>
          <span className="ba-gp-sketch-line" />
          <span className="ba-gp-sketch-line is-short" />
          <span className="ba-gp-sketch-btns"><i /><i /></span>
        </>
      )}
    </span>
  );
}

/**
 * Organizer Guest page tab: layout choice, location and travel details,
 * schedule, and gift/contribution links.
 */
export default function EventGuestAppSection({
  form,
  onChange,
  saving,
  saved,
  onSave,
}: EventGuestAppSectionProps) {
  const set = onChange;

  const updateSchedule = (index: number, patch: Partial<GuestAppForm['schedule_items'][number]>) => set((current) => ({
    ...current,
    schedule_items: current.schedule_items.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)),
  }));
  const updateGift = (index: number, patch: Partial<EventGiftLink>) => set((current) => ({
    ...current,
    gift_links: current.gift_links.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)),
  }));

  const renderFields = (fields: FieldDef[]) => (
    <div className="ba-gp-fields">
      {fields.map(({ label, key, type, placeholder, wide }) => (
        <FormField key={key} id={`guest-app-${key}`} label={label} labelClassName="ba-gp-lbl" className={wide ? 'is-wide' : undefined}>
          {(fieldProps) => (
            <input
              {...fieldProps}
              type={type}
              value={form[key]}
              onChange={(event) => set((current) => ({ ...current, [key]: event.target.value }))}
              placeholder={placeholder}
              className="ba-in"
            />
          )}
        </FormField>
      ))}
    </div>
  );

  return (
    <div className="ba-gp">
      {/* Layout */}
      <section className="ba-card ba-gp-sec" aria-labelledby="gp-layout">
        <div className="ba-gp-hd">
          <p className="ba-kicker">Layout</p>
          <h2 id="gp-layout" className="ba-gp-h">What guests <em>see</em></h2>
        </div>
        <div className="ba-gp-layouts" role="radiogroup" aria-labelledby="gp-layout">
          {GUEST_APP_TEMPLATES.map((template) => {
            const isSelected = form.guest_app_template === template.id;
            return (
              <button
                key={template.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => set((current) => ({ ...current, guest_app_template: template.id }))}
                className="ba-gp-layout"
              >
                <LayoutSketch id={template.id} />
                <span className="min-w-0">
                  <span className="ba-gp-layout-name">
                    {template.name}
                    {isSelected && <span className="ba-gp-on">In use</span>}
                  </span>
                  <span className="ba-gp-layout-desc">{template.description}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="ba-gp-two">
        {/* Venue */}
        <section className="ba-card ba-gp-sec" aria-labelledby="gp-venue">
          <div className="ba-gp-hd">
            <p className="ba-kicker">Where and when</p>
            <h2 id="gp-venue" className="ba-gp-h">The <em>venue</em></h2>
          </div>
          {renderFields(VENUE_FIELDS)}
        </section>

        {/* Travel */}
        <section className="ba-card ba-gp-sec" aria-labelledby="gp-travel">
          <div className="ba-gp-hd">
            <p className="ba-kicker">Getting there</p>
            <h2 id="gp-travel" className="ba-gp-h">Travel and <em>extras</em></h2>
          </div>
          {renderFields(TRAVEL_FIELDS)}
        </section>
      </div>

      {/* Schedule */}
      <section className="ba-card ba-gp-sec" aria-labelledby="gp-schedule">
        <div className="ba-gp-hd">
          <p className="ba-kicker">On the day</p>
          <h2 id="gp-schedule" className="ba-gp-h">The <em>schedule</em></h2>
        </div>
        <ol className="ba-gp-timeline">
          {form.schedule_items.map((item, index) => (
            <li key={index} className="ba-gp-slot">
              <label className="ba-gp-time">
                <span className="sr-only">Time for item {index + 1}</span>
                <input
                  type="time"
                  value={item.time}
                  onChange={(event) => updateSchedule(index, { time: event.target.value })}
                  className="ba-in"
                />
              </label>
              <div className="ba-gp-slot-body">
                <input
                  value={item.title}
                  onChange={(event) => updateSchedule(index, { title: event.target.value })}
                  placeholder="What happens, e.g. Ceremony"
                  aria-label={`Title for item ${index + 1}`}
                  className="ba-in ba-in-title"
                />
                <textarea
                  value={item.description}
                  onChange={(event) => updateSchedule(index, { description: event.target.value })}
                  rows={2}
                  placeholder="Optional details"
                  aria-label={`Details for item ${index + 1}`}
                  className="ba-in ba-in-area"
                />
              </div>
              {form.schedule_items.length > 1 && (
                <button
                  type="button"
                  onClick={() => set((current) => ({
                    ...current,
                    schedule_items: current.schedule_items.filter((_, rowIndex) => rowIndex !== index),
                  }))}
                  className="ba-gp-remove"
                  aria-label={`Remove item ${index + 1}`}
                  title="Remove"
                >
                  <span className="material-symbols-outlined" aria-hidden="true">close</span>
                </button>
              )}
            </li>
          ))}
        </ol>
        <button
          type="button"
          onClick={() => set((current) => ({
            ...current,
            schedule_items: [
              ...current.schedule_items,
              { time: '18:00', title: '', description: '', sort_order: current.schedule_items.length },
            ],
          }))}
          className="ba-ghost ba-gp-add"
        >
          <span className="material-symbols-outlined" aria-hidden="true">add</span>
          Add to schedule
        </button>
      </section>

      {/* Gifts */}
      <section className="ba-card ba-gp-sec" aria-labelledby="gp-gifts">
        <div className="ba-gp-hd">
          <p className="ba-kicker">Gifts and payments</p>
          <h2 id="gp-gifts" className="ba-gp-h">Gift <em>links</em></h2>
        </div>
        <div className="ba-gp-gifts">
          {form.gift_links.map((link, index) => (
            <div key={index} className={`ba-gp-gift${link.is_active ? '' : ' is-off'}`}>
              <div className="ba-gp-gift-row">
                <input
                  value={link.title}
                  onChange={(event) => updateGift(index, { title: event.target.value })}
                  placeholder="Name, e.g. Gift registry"
                  aria-label={`Name for gift link ${index + 1}`}
                  className="ba-in ba-in-title"
                />
                <input
                  type="url"
                  value={link.url}
                  onChange={(event) => updateGift(index, { url: event.target.value })}
                  placeholder="https://..."
                  aria-label={`Web address for gift link ${index + 1}`}
                  className="ba-in"
                />
              </div>
              <textarea
                value={link.description}
                onChange={(event) => updateGift(index, { description: event.target.value })}
                rows={2}
                placeholder="Optional note, e.g. Contribute to the honeymoon fund."
                aria-label={`Note for gift link ${index + 1}`}
                className="ba-in ba-in-area"
              />
              <div className="ba-gp-gift-foot">
                <label className="ba-switch-row">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={link.is_active}
                    onChange={(event) => updateGift(index, { is_active: event.target.checked })}
                    className="ba-toggle"
                  />
                  Show to guests
                </label>
                {form.gift_links.length > 1 && (
                  <button
                    type="button"
                    onClick={() => set((current) => ({
                      ...current,
                      gift_links: current.gift_links.filter((_, rowIndex) => rowIndex !== index),
                    }))}
                    className="ba-gp-text-btn"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={() => set((current) => ({
            ...current,
            gift_links: [
              ...current.gift_links,
              { title: '', url: '', description: '', is_active: true, sort_order: current.gift_links.length },
            ],
          }))}
          className="ba-ghost ba-gp-add"
        >
          <span className="material-symbols-outlined" aria-hidden="true">add</span>
          Add gift link
        </button>
      </section>

      {/* After the event (B5) */}
      <section className="ba-card ba-gp-sec" aria-labelledby="gp-thanks">
        <div className="ba-gp-hd">
          <p className="ba-kicker">After the event</p>
          <h2 id="gp-thanks" className="ba-gp-h">Your <em>thank-you</em></h2>
        </div>
        <p className="ba-gp-layout-desc" style={{ marginBottom: 12 }}>
          From the day after, every guest&rsquo;s page turns into a thank-you from you, with the photos and a nudge
          to add theirs. Leave this empty for a short message from us.
        </p>
        <FormField id="guest-app-thank-you" label="Thank-you message (optional)" labelClassName="ba-gp-lbl">
          {(fieldProps) => (
            <textarea
              {...fieldProps}
              value={form.thank_you_message}
              onChange={(event) => set((current) => ({ ...current, thank_you_message: event.target.value }))}
              rows={4}
              maxLength={1500}
              placeholder="e.g. Thank you for dancing with us. We felt so loved. Please add your photos below!"
              className="ba-in ba-in-area"
            />
          )}
        </FormField>
      </section>

      {/* Save */}
      <div className="ba-gp-save">
        <p>
          {saved ? (
            <span className="ba-d-ok !mt-0" role="status">
              <span className="material-symbols-outlined" aria-hidden="true">check_circle</span>
              Saved. Guests see the changes now.
            </span>
          ) : (
            'Changes show on every guest’s page once you save.'
          )}
        </p>
        <button type="button" onClick={onSave} disabled={saving} className="fx-pill ba-ev-pill">
          {saving ? 'Saving…' : 'Save guest page'}
        </button>
      </div>
    </div>
  );
}
