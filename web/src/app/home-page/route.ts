import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LEGACY_SITE_ORIGIN, siteUrl } from '@/lib/site';

// The landing page is a hand-written file (public/loopwell.html). It is served
// through here so its canonical and share tags follow the site address setting.
// Built once at deploy time; middleware sends "/" here.
export const dynamic = 'force-static';

export function GET() {
  const html = readFileSync(join(process.cwd(), 'public', 'loopwell.html'), 'utf8');
  return new Response(html.replaceAll(LEGACY_SITE_ORIGIN, siteUrl.origin), {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}
