import type { EventPlan } from '@/lib/api';

interface EventPlanCardProps {
  plan: EventPlan;
  onUpgrade: () => void;
}

/** The event's plan, how many guests it has used, and an upgrade button. */
export default function EventPlanCard({ plan, onUpgrade }: EventPlanCardProps) {
  const limited = plan.guest_limit !== null;
  const used = limited ? Math.min(plan.guest_count / Math.max(plan.guest_limit ?? 1, 1), 1) : 0;
  const nearLimit = limited && used >= 0.8;
  const unlocked = plan.source === 'account_pro' || plan.source === 'planner';
  // A planner's pass covers everything except invitations sent by bidden.
  const canAddSending = plan.source === 'planner' && !plan.auto_send;
  const canAddMore = plan.source === 'planner' && plan.auto_send && plan.invites_left !== null;
  const canUpgrade = canAddSending || canAddMore || (!unlocked && limited);

  return (
    <section
      aria-labelledby="event-plan-title"
      className="mb-10 lg:mb-12 bg-white/70 backdrop-blur-xl p-6 rounded-3xl border border-white/40 shadow-sm flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="min-w-0 flex-1">
        <p className="text-on-surface-variant text-xs font-semibold uppercase tracking-widest mb-2">Event plan</p>
        <h2 id="event-plan-title" className="font-headline text-2xl">
          {plan.tier_name}
          {unlocked && !canAddSending && (
            <span className="ml-2 align-middle text-xs font-semibold text-brand">All features included</span>
          )}
        </h2>
        <p className="mt-1 text-sm text-on-surface-variant">
          {limited
            ? `${plan.guest_count.toLocaleString()} of ${plan.guest_limit?.toLocaleString()} guests`
            : plan.source === 'planner'
              ? `${plan.guest_count.toLocaleString()} guests · counts toward the planner's guests this month`
              : `${plan.guest_count.toLocaleString()} guests · no limit`}
          {plan.watermark ? ' · Cards carry a watermark' : ''}
          {plan.auto_send && plan.invites_left !== null
            ? ` · ${plan.invites_left.toLocaleString()} invitation${plan.invites_left === 1 ? '' : 's'} left for bidden to send`
            : ''}
        </p>
        {limited && (
          <div
            className="mt-3 h-2 w-full max-w-md bg-surface-container rounded-full overflow-hidden"
            role="progressbar"
            aria-label="Guests used"
            aria-valuemin={0}
            aria-valuemax={plan.guest_limit ?? 0}
            aria-valuenow={plan.guest_count}
          >
            <div
              className={`h-full rounded-full ${nearLimit ? 'bg-tertiary' : 'bg-brand'}`}
              style={{ width: `${used * 100}%` }}
            />
          </div>
        )}
      </div>
      {canUpgrade && (
        <button
          type="button"
          onClick={onUpgrade}
          className="shrink-0 px-6 py-3 bg-brand text-white rounded-full font-semibold text-sm hover:bg-brand-dim transition-colors"
        >
          {canAddSending ? 'Have bidden send invitations' : canAddMore ? 'Get more invitations' : plan.is_paid ? 'Upgrade plan' : 'Upgrade event'}
        </button>
      )}
    </section>
  );
}
