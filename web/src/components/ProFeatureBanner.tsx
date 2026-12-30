import { supportEmail } from '@/lib/site';

interface ProFeatureBannerProps {
  featureName: string;
  /** Opens the event upgrade dialog. Without it, the banner points to support. */
  onUpgrade?: () => void;
}

export default function ProFeatureBanner({ featureName, onUpgrade }: ProFeatureBannerProps) {
  return (
    <div className="flex items-start gap-4 bg-brand-container/20 border border-brand/20 rounded-2xl px-5 py-4">
      <div className="w-10 h-10 rounded-full bg-brand-container/40 flex items-center justify-center shrink-0 mt-0.5">
        <span
          className="material-symbols-outlined text-brand text-xl"
          style={{ fontVariationSettings: "'FILL' 1" }}
          aria-hidden="true"
        >
          workspace_premium
        </span>
      </div>
      <div className="flex-1">
        <p className="text-sm font-semibold text-on-surface">
          {featureName} — Paid feature
        </p>
        <p className="text-sm text-on-surface-variant mt-0.5">
          {onUpgrade ? (
            <>
              Included with every paid plan for this event.{' '}
              <button type="button" onClick={onUpgrade} className="text-brand underline hover:no-underline font-semibold">
                Upgrade this event
              </button>
            </>
          ) : (
            <>
              This feature is not enabled for this event.{' '}
              <a href={`mailto:${supportEmail}`} className="text-brand underline hover:no-underline">
                Contact us
              </a>{' '}
              to activate it.
            </>
          )}
        </p>
      </div>
    </div>
  );
}
