import LegalFooterLinks from '@/components/LegalFooterLinks';
import { siteUrl } from '@/lib/site';

type PoweredByFooterProps = {
  hostLabel?: string;
  className?: string;
};

export default function PoweredByFooter({ hostLabel, className = '' }: PoweredByFooterProps) {
  return (
    <footer className={`pb-8 text-center ${className}`.trim()}>
      {hostLabel && (
        <p className="text-xs text-on-surface-variant mb-1">
          Hosted by <span className="font-semibold text-on-lp-background">{hostLabel}</span>
        </p>
      )}
      <p className="text-xs text-on-surface-variant">
        Powered by{' '}
        <a
          href={siteUrl.toString()}
          target="_blank"
          rel="noreferrer"
          className="font-semibold text-brand hover:underline"
        >
          bidden
        </a>
      </p>
      <LegalFooterLinks className="mt-3 text-[11px] text-on-surface-variant font-medium" />
    </footer>
  );
}
