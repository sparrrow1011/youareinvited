'use client';

import type { ChangeEvent } from 'react';
import ThemePicker from '@/components/ThemePicker';
import './bidden/design.css';
import './bidden/guestpage.css';

type ThemeImageField = 'theme_hero_image' | 'theme_secondary_image';

export interface EventDesignSectionProps {
  hasBackgroundImage: boolean;
  backgroundImageUrl: string | null;
  templateSuccess: string;
  onTemplateFileChange: (event: ChangeEvent<HTMLInputElement>) => void;
  selectedTheme: string;
  themeData: Record<string, unknown>;
  onThemeSave: (theme: string, data: Record<string, unknown>) => Promise<void>;
  onThemeImageUpload: (field: ThemeImageField, file: File) => Promise<void>;
  onThemeImageClear: (field: ThemeImageField) => Promise<void>;
  savingTheme: boolean;
  themeSaved: boolean;
  themeImageSavingField: ThemeImageField | null;
  eventName?: string;
  eventDate?: string;
  themeHeroImage: string | null;
  themeSecondaryImage: string | null;
  /** The event's occasion, so matching templates are listed first. */
  occasion?: string;
}

/**
 * Organizer Design tab: custom invitation artwork upload, template zone
 * guidance, and pro theme pairing.
 */
export default function EventDesignSection({
  hasBackgroundImage,
  backgroundImageUrl,
  templateSuccess,
  onTemplateFileChange,
  selectedTheme,
  themeData,
  onThemeSave,
  onThemeImageUpload,
  onThemeImageClear,
  savingTheme,
  themeSaved,
  themeImageSavingField,
  eventName,
  eventDate,
  themeHeroImage,
  themeSecondaryImage,
  occasion,
}: EventDesignSectionProps) {
  return (
    <div className="ba-d">
      {/* ── Invitation card ── */}
      <section className="ba-card ba-d-card" aria-labelledby="design-card-title">
        <div className="ba-d-stage">
          {hasBackgroundImage && backgroundImageUrl ? (
            <img src={backgroundImageUrl} alt="Your invitation card" className="ba-d-art" />
          ) : (
            <label className="ba-d-drop">
              <span className="material-symbols-outlined" aria-hidden="true">add_photo_alternate</span>
              <span className="ba-d-drop-title">Upload your card</span>
              <span className="ba-d-drop-sub">A portrait image works best</span>
              <input type="file" accept="image/*" onChange={onTemplateFileChange} className="sr-only" />
            </label>
          )}
        </div>

        <div className="ba-d-copy">
          <p className="ba-kicker">Invitation card</p>
          <h2 id="design-card-title" className="ba-d-title">
            {hasBackgroundImage ? <>Your <em>card</em></> : <>Add your <em>card</em></>}
          </h2>
          <p className="ba-d-lead">
            {hasBackgroundImage
              ? 'Each guest gets this card with their own name, tag and QR code placed on it.'
              : 'Upload your invitation design. Next you’ll mark where each guest’s name, tag and QR code go.'}
          </p>

          <p className={`ba-d-status${hasBackgroundImage ? ' is-on' : ''}`}>
            <span className="material-symbols-outlined" aria-hidden="true">{hasBackgroundImage ? 'check_circle' : 'radio_button_unchecked'}</span>
            {hasBackgroundImage ? 'Card in use' : 'No card yet'}
          </p>

          <label className="fx-pill ba-ev-pill ba-d-upload cursor-pointer">
            <span className="material-symbols-outlined" aria-hidden="true">{hasBackgroundImage ? 'upload' : 'upload_file'}</span>
            {hasBackgroundImage ? 'Replace card' : 'Upload card'}
            <input type="file" accept="image/*" onChange={onTemplateFileChange} className="sr-only" />
          </label>

          {templateSuccess && (
            <p className="ba-d-ok" role="status">
              <span className="material-symbols-outlined" aria-hidden="true">check_circle</span>
              {templateSuccess}
            </p>
          )}

          <ol className="ba-d-notes">
            <li>Use a portrait graphic for the cleanest result on phones.</li>
            <li>Placing the zones decides exactly where the QR code, guest name and tag appear.</li>
            <li>
              Pick a themed page for guests below. Use it on its own or with your card.
            </li>
          </ol>
        </div>
      </section>

      {/* ── Guest page theme (open to every event) ── */}
      <ThemePicker
          selectedTheme={selectedTheme}
          themeData={themeData}
          onSave={onThemeSave}
          onImageUpload={onThemeImageUpload}
          onImageClear={onThemeImageClear}
          saving={savingTheme}
          saved={themeSaved}
          imageSavingField={themeImageSavingField}
          eventName={eventName}
          eventDate={eventDate}
          themeHeroImage={themeHeroImage}
          themeSecondaryImage={themeSecondaryImage}
          occasion={occasion}
          hasTemplate={hasBackgroundImage}
        />
    </div>
  );
}
