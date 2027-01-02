'use client';

import { useEffect } from 'react';
import { siteName } from '@/lib/seo';

/**
 * Names the browser tab after what a signed-in page shows, once it has loaded
 * ("Guests · Ada & Tunde | bidden"). Until then the layout's title stays.
 */
export function usePageTitle(...parts: (string | null | undefined)[]) {
  const title = parts.filter(Boolean).join(' · ');
  useEffect(() => {
    if (title) document.title = `${title} | ${siteName}`;
  }, [title]);
}
