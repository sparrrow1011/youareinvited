'use client';

import { useId, useRef } from 'react';
import Dialog from '@/components/Dialog';
import { getTheme } from '@/themes';
import { getThemeSampleProps } from '@/themes/samples';
import { colourwayFor } from '@/themes/colourways';
import './guest/preview.css';

type Props = {
  themeId: string | null;
  eventName: string;
  eventDate?: string;
  themeData: Record<string, unknown>;
  selected: boolean;
  onUse: (themeId: string) => void;
  onClose: () => void;
};

/**
 * A template shown full size inside the dashboard, with the host's own event
 * name. Sample photos are left out: a host's preview must not show a stranger.
 */
export default function ThemePreviewDialog({ themeId, eventName, eventDate, themeData, selected, onUse, onClose }: Props) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const theme = themeId ? getTheme(themeId) : undefined;
  const sample = themeId ? getThemeSampleProps(themeId) : null;
  const colour = themeId ? colourwayFor(themeId, themeData.colourway) : null;
  const Component = theme?.component;

  return (
    <Dialog
      open={Boolean(theme)}
      onClose={onClose}
      labelledBy={titleId}
      initialFocusRef={closeRef}
      backdropClassName="z-[105] bg-black/60 p-3 sm:p-6"
      panelClassName="bidden fx ba-app ba-pv"
    >
      {() => theme && Component && (
        <div className="ba-pv-grid">
          <div className="ba-pv-stage">
            <div className="ba-pv-phone">
              <div className="ba-pv-screen">
                <div className="absolute inset-0 overflow-y-auto overscroll-contain">
                  <Component
                    {...(sample ?? { eventName, eventDate: eventDate || '2027-01-01' })}
                    {...themeData}
                    eventName={eventName || sample?.eventName || theme.name}
                    {...(eventDate ? { eventDate } : {})}
                    inviteeName={undefined}
                  />
                </div>
              </div>
            </div>
            <p className="ba-pv-note">Scroll the phone to see the whole page. Your own photos show once you add them.</p>
          </div>

          <aside className="ba-pv-side">
            <div className="ba-pv-hd">
              <div className="min-w-0">
                <p className="ba-kicker">Template preview</p>
                <h2 id={titleId} className="ba-pv-name">{theme.name}</h2>
                {colour && <p className="ba-pv-meta">Colours: {colour.name}</p>}
              </div>
              <button ref={closeRef} type="button" onClick={onClose} className="ba-icon-btn" aria-label="Close preview">
                <span className="material-symbols-outlined" aria-hidden="true">close</span>
              </button>
            </div>

            <p className="ba-pv-meta" style={{ fontSize: 14 }}>{theme.description}</p>

            <div className="ba-pv-acts">
              {selected ? (
                <button type="button" className="is-dark" onClick={onClose}>
                  <span className="material-symbols-outlined" aria-hidden="true">check</span>
                  Selected
                </button>
              ) : (
                <button type="button" className="is-dark" onClick={() => { onUse(theme.id); onClose(); }}>
                  <span className="material-symbols-outlined" aria-hidden="true">check</span>
                  Use this template
                </button>
              )}
              <button type="button" onClick={onClose}>Back to templates</button>
            </div>
            {!selected && (
              <p className="ba-pv-meta">Nothing changes for your guests until you press Apply.</p>
            )}
          </aside>
        </div>
      )}
    </Dialog>
  );
}
