'use client';

import { useEffect, useRef, useState } from 'react';
import { getTheme } from '@/themes';
import { getThemeSampleProps } from '@/themes/samples';

const THEME_WIDTH = 430;

/** The real template, shrunk to fill its card. */
export default function ScaledThemePreview({
  themeId,
  eventName,
  themeData,
}: {
  themeId: string;
  eventName: string;
  themeData: Record<string, unknown>;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.6);

  useEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    const update = () => setScale(element.clientWidth / THEME_WIDTH || 0.6);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const theme = getTheme(themeId);
  if (!theme) return null;
  const Component = theme.component;
  const sample = getThemeSampleProps(themeId) ?? { eventName, eventDate: '2027-01-01' };

  return (
    <div ref={box} className="absolute inset-0 overflow-hidden" aria-hidden="true">
      <div style={{ width: THEME_WIDTH, transform: `scale(${scale})`, transformOrigin: 'top left', pointerEvents: 'none' }}>
        <Component {...sample} {...themeData} eventName={eventName || sample.eventName} inviteeName={undefined} />
      </div>
    </div>
  );
}
