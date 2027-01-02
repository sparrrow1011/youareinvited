'use client';

import { useEffect, useRef, useState } from 'react';
import { getTheme } from '@/themes';
import { getThemeSamplePhotos, getThemeSampleProps } from '@/themes/samples';

const THEME_WIDTH = 430;

/** The real template, shrunk to fill its card. */
export default function ScaledThemePreview({
  themeId,
  eventName,
  themeData,
  samplePhotos = false,
}: {
  themeId: string;
  eventName: string;
  themeData: Record<string, unknown>;
  /** Public template pages only: a host's own preview must not show a stranger's photo. */
  samplePhotos?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.6);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    const update = () => setScale(element.clientWidth / THEME_WIDTH || 0.6);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Load each photo only as its card gets close, to save visitors' data.
  useEffect(() => {
    const element = box.current;
    if (!samplePhotos || !element) return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setNear(true);
      observer.disconnect();
    }, { rootMargin: '600px 0px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, [samplePhotos]);

  const theme = getTheme(themeId);
  if (!theme) return null;
  const Component = theme.component;
  const sample = getThemeSampleProps(themeId) ?? { eventName, eventDate: '2027-01-01' };

  return (
    <div ref={box} className="absolute inset-0 overflow-hidden" aria-hidden="true">
      <div style={{ width: THEME_WIDTH, transform: `scale(${scale})`, transformOrigin: 'top left', pointerEvents: 'none' }}>
        <Component {...sample} {...(near ? getThemeSamplePhotos(themeId) : {})} {...themeData} eventName={eventName || sample.eventName} inviteeName={undefined} />
      </div>
    </div>
  );
}
