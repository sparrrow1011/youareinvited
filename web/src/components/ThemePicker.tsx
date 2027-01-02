'use client';

import { useEffect, useMemo, useState } from 'react';
import { THEMES } from '@/themes';
import ThemeCardPreview from '@/components/ThemeCardPreview';
import ScaledThemePreview from '@/components/ScaledThemePreview';
import ThemePreviewDialog from '@/components/ThemePreviewDialog';
import { colourwayFor, colourwaysFor } from '@/themes/colourways';

interface Props {
  selectedTheme: string;
  themeData: Record<string, unknown>;
  onSave: (theme: string, themeData: Record<string, unknown>) => void;
  onImageUpload?: (field: 'theme_hero_image' | 'theme_secondary_image', file: File) => Promise<void>;
  onImageClear?: (field: 'theme_hero_image' | 'theme_secondary_image') => Promise<void>;
  saving?: boolean;
  saved?: boolean;
  imageSavingField?: 'theme_hero_image' | 'theme_secondary_image' | null;
  eventName?: string;
  eventDate?: string;
  themeHeroImage?: string | null;
  themeSecondaryImage?: string | null;
  hasTemplate?: boolean;
  /** The event's occasion: matching templates are listed first. */
  occasion?: string;
}

const NONE_THEME = {
  id: '',
  name: 'No Theme',
  description: 'Keep the invite page minimal and let your uploaded artwork or plain layout carry the moment.',
  accentColor: '#ECEEF1',
  extraFields: [] as { key: string; label: string; placeholder?: string; multiline?: boolean; hint?: string }[],
};

export default function ThemePicker({
  selectedTheme,
  themeData,
  onSave,
  onImageUpload,
  onImageClear,
  saving = false,
  saved = false,
  imageSavingField = null,
  eventName,
  eventDate,
  themeHeroImage,
  themeSecondaryImage,
  hasTemplate = false,
  occasion = '',
}: Props) {
  const [draftTheme, setDraftTheme] = useState(selectedTheme);
  const [draftThemeData, setDraftThemeData] = useState<Record<string, unknown>>(themeData);
  const [previewing, setPreviewing] = useState<string | null>(null);

  useEffect(() => {
    setDraftTheme(selectedTheme);
    setDraftThemeData(themeData);
  }, [selectedTheme, themeData]);

  const activeMeta = THEMES.find((theme) => theme.id === draftTheme);
  const serializedDraft = JSON.stringify({ theme: draftTheme, data: draftThemeData });
  const serializedSaved = JSON.stringify({ theme: selectedTheme, data: themeData });
  const hasChanges = serializedDraft !== serializedSaved;
  const previewEventName = eventName?.trim() || 'Aurelia at Thirty';

  const themeOptions = useMemo(() => {
    const matching = THEMES.filter((theme) => occasion && theme.occasions.includes(occasion));
    const others = THEMES.filter((theme) => !matching.includes(theme));
    return [NONE_THEME, ...matching, ...others];
  }, [occasion]);

  const handleThemeSelect = (themeId: string) => {
    setDraftTheme(themeId);
    if (!themeId) {
      setDraftThemeData({});
      return;
    }

    if (themeId === selectedTheme) {
      setDraftThemeData(themeData);
      return;
    }

    setDraftThemeData({});
  };

  const handleFieldChange = (key: string, value: string) => {
    setDraftThemeData((current) => ({ ...current, [key]: value }));
  };

  const colourOptions = colourwaysFor(draftTheme);
  const colourOn = colourwayFor(draftTheme, draftThemeData.colourway);
  // The first option is the theme as designed, so it is stored as "no choice".
  const pickColour = (id: string, isDefault: boolean) => setDraftThemeData((current) => {
    const next = { ...current };
    if (isDefault) delete next.colourway;
    else next.colourway = id;
    return next;
  });

  const handleApply = () => {
    onSave(draftTheme, draftThemeData);
  };

  const handleClear = () => {
    setDraftTheme('');
    setDraftThemeData({});
    onSave('', {});
  };

  const imageSlots = [
    {
      field: 'theme_hero_image' as const,
      label: 'Hero Image',
      description: 'Main portrait or editorial photo used at the top of the guest invitation.',
      icon: 'photo_camera',
      src: themeHeroImage,
    },
    {
      field: 'theme_secondary_image' as const,
      label: 'Detail Image',
      description: 'Optional supporting image for rings, cake, florals, venue, or celebration details.',
      icon: 'image',
      src: themeSecondaryImage,
    },
  ];

  return (
    <section className="ba-tp" aria-labelledby="theme-title">
      <div className="ba-tp-hd">
        <p className="ba-kicker">Guest page theme</p>
        <h2 id="theme-title" className="ba-h2">Choose the <em>mood</em></h2>
        <p className="ba-sub">
          This shapes the page guests open from their link. Keep it clean, or pair it with a more expressive style.
        </p>
      </div>

      <div className="ba-tp-grid">
        <div className="ba-tp-themes" role="radiogroup" aria-label="Themes">
          {themeOptions.map((theme) => {
            const isSelected = theme.id === draftTheme;
            const previewThemeData = theme.id
              ? Object.fromEntries(
                  theme.extraFields.map((field) => [
                    field.key,
                    draftTheme === theme.id
                      ? String(draftThemeData[field.key] ?? field.placeholder ?? '')
                      : String(themeData[field.key] ?? field.placeholder ?? ''),
                  ]),
                )
              : {};
            if (theme.id && draftTheme === theme.id && draftThemeData.colourway) {
              previewThemeData.colourway = String(draftThemeData.colourway);
            }

            return (
              <div key={theme.id || 'none'} className={`ba-tp-theme${isSelected ? ' is-on' : ''}`}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => handleThemeSelect(theme.id)}
                  className="ba-tp-pick"
                >
                  <span className="ba-tp-art">
                    <ThemeCardPreview
                      themeId={theme.id}
                      themeName={theme.name}
                      accentColor={theme.accentColor}
                      previewEventName={previewEventName}
                      previewThemeData={previewThemeData}
                    />
                    {isSelected && <span className="ba-tp-badge">Selected</span>}
                  </span>
                  <span className="ba-tp-name">{theme.name}</span>
                  <span className="ba-tp-desc">{theme.description}</span>
                </button>
                {theme.id && (
                  <button type="button" onClick={() => setPreviewing(theme.id)} className="ba-tp-preview" aria-label={`Preview ${theme.name}`}>
                    Preview
                    <span className="material-symbols-outlined" aria-hidden="true">visibility</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <aside className="ba-card ba-tp-side">
          <div className="ba-tp-current">
            <span
              className="ba-tp-swatch"
              style={{ backgroundColor: activeMeta?.accentColor || NONE_THEME.accentColor }}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="ba-kicker !mb-1">Selected</p>
              <p className="ba-tp-current-name">{activeMeta?.name || 'No theme'}</p>
            </div>
            {draftTheme && (
              <button type="button" onClick={() => setPreviewing(draftTheme)} className="ba-icon-btn ml-auto" aria-label="Preview this theme">
                <span className="material-symbols-outlined" aria-hidden="true">visibility</span>
              </button>
            )}
          </div>
          <p className="ba-tp-note">
            {draftTheme
              ? hasTemplate ? 'Pairs with your uploaded card.' : 'Works with the plain invitation layout.'
              : 'No theme: guests see the plain invitation page.'}
          </p>

          {colourOptions.length > 0 && (
            <div className="ba-tp-colours">
              <p className="ba-tp-lbl" id="tp-colours">Colours</p>
              <div className="ba-tp-cw" role="radiogroup" aria-labelledby="tp-colours">
                {colourOptions.map((option, index) => {
                  const on = colourOn?.id === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => pickColour(option.id, index === 0)}
                      className={`ba-tp-cw-btn${on ? ' is-on' : ''}`}
                    >
                      <span
                        className="ba-tp-cw-dot"
                        style={{ background: `linear-gradient(135deg, ${option.swatch[0]} 50%, ${option.swatch[1]} 50%)` }}
                        aria-hidden="true"
                      />
                      {option.name}
                    </button>
                  );
                })}
              </div>
              <div className="ba-tp-cw-look">
                <ScaledThemePreview themeId={draftTheme} eventName={previewEventName} themeData={draftThemeData} />
              </div>
              <p className="ba-tp-cw-note">Changes the invitation, the whole guest page and the printed card.</p>
            </div>
          )}

          {activeMeta && activeMeta.extraFields.length > 0 && (
            <div className="ba-tp-fields">
              {activeMeta.extraFields.map((field) => (
                <label key={field.key} className="block">
                  <span className="ba-tp-lbl">{field.label}</span>
                  {field.multiline ? (
                    <textarea
                      value={String(draftThemeData[field.key] ?? '')}
                      onChange={(event) => handleFieldChange(field.key, event.target.value)}
                      placeholder={field.placeholder}
                      rows={4}
                      className="fx-input ba-tp-input"
                    />
                  ) : (
                    <input
                      type="text"
                      value={String(draftThemeData[field.key] ?? '')}
                      onChange={(event) => handleFieldChange(field.key, event.target.value)}
                      placeholder={field.placeholder}
                      className="fx-input ba-tp-input"
                    />
                  )}
                  {field.hint && <span className="mt-1.5 block text-xs text-[var(--plum)]">{field.hint}</span>}
                </label>
              ))}
            </div>
          )}

          {draftTheme && onImageUpload && (
            <div className="ba-tp-images">
              <p className="ba-tp-lbl">Theme photos</p>
              {imageSlots.map((slot) => {
                const savingThis = imageSavingField === slot.field;
                return (
                  <div key={slot.field} className="ba-tp-slot">
                    <span className="ba-tp-thumb">
                      {slot.src ? (
                        <img src={slot.src} alt="" />
                      ) : (
                        <span className="material-symbols-outlined" aria-hidden="true">{slot.icon}</span>
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="ba-tp-slot-name">{slot.label}</p>
                      <p className="ba-tp-slot-desc">{slot.description}</p>
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        <label className={`ba-tp-mini is-dark${savingThis ? ' is-busy' : ''}`}>
                          <span className="material-symbols-outlined" aria-hidden="true">{savingThis ? 'hourglass_top' : 'upload'}</span>
                          {savingThis ? 'Uploading' : slot.src ? 'Replace' : 'Upload'}
                          <input
                            type="file"
                            accept="image/*"
                            className="sr-only"
                            disabled={savingThis}
                            onChange={async (event) => {
                              const file = event.target.files?.[0];
                              event.currentTarget.value = '';
                              if (file) {
                                await onImageUpload(slot.field, file);
                              }
                            }}
                          />
                        </label>
                        {slot.src && onImageClear && (
                          <button
                            type="button"
                            onClick={() => onImageClear(slot.field)}
                            disabled={savingThis}
                            className="ba-tp-mini"
                          >
                            <span className="material-symbols-outlined" aria-hidden="true">close</span>
                            Clear
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <label className="ba-switch-row ba-tp-reveal">
            <span className="min-w-0">
              <span className="ba-tp-lbl !mb-0">Opening moment</span>
              <span className="mt-1 block text-xs text-[var(--plum)]">
                {draftTheme === 'remembrance'
                  ? 'A candle lights for a moment when a guest first opens their link.'
                  : 'A short reveal in your theme plays the first time a guest opens their link.'}
              </span>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="ba-toggle"
              checked={draftThemeData.reveal !== false}
              onChange={(event) => setDraftThemeData((current) => {
                const next = { ...current };
                if (event.target.checked) delete next.reveal;
                else next.reveal = false;
                return next;
              })}
            />
          </label>

          <div className="ba-tp-actions">
            <button
              type="button"
              onClick={handleApply}
              disabled={saving || !hasChanges}
              className="fx-pill ba-tp-apply"
            >
              {saving ? 'Applying…' : draftTheme ? 'Apply theme' : 'Save without theme'}
            </button>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setDraftTheme(selectedTheme);
                  setDraftThemeData(themeData);
                }}
                disabled={saving || !hasChanges}
                className="ba-ghost ba-tp-sec"
              >
                <span className="material-symbols-outlined" aria-hidden="true">restart_alt</span>
                Reset
              </button>
              <button
                type="button"
                onClick={handleClear}
                disabled={saving || (!draftTheme && !selectedTheme)}
                className="ba-ghost ba-tp-sec"
              >
                <span className="material-symbols-outlined" aria-hidden="true">format_paint_off</span>
                Remove theme
              </button>
            </div>
            {saved && (
              <p className="ba-d-ok justify-center" role="status">
                <span className="material-symbols-outlined" aria-hidden="true">check_circle</span>
                Theme saved
              </p>
            )}
          </div>

          <p className="ba-tp-info">
            Themes style the page guests open. Your uploaded card still sets the invitation artwork and QR code.
          </p>
        </aside>
      </div>
      <ThemePreviewDialog
        themeId={previewing}
        eventName={previewEventName}
        eventDate={eventDate}
        themeData={previewing && previewing === draftTheme ? draftThemeData : previewing === selectedTheme ? themeData : {}}
        selected={previewing === draftTheme}
        onUse={handleThemeSelect}
        onClose={() => setPreviewing(null)}
      />
    </section>
  );
}
