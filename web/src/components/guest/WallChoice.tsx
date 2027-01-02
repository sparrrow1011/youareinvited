'use client';

export type WallAnswer = { show: boolean; show_amount: boolean };

/** The sender's own choice about the screen at the venue. Never needed to give. */
export default function WallChoice({ value, onChange, disabled = false }: {
  value: WallAnswer; onChange: (next: WallAnswer) => void; disabled?: boolean;
}) {
  return (
    <fieldset className="mt-5 space-y-3 rounded-2xl bg-surface-container px-4 py-4 text-sm" disabled={disabled}>
      <legend className="sr-only">The screen at the venue</legend>
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={value.show}
          onChange={(e) => onChange({ show: e.target.checked, show_amount: e.target.checked && value.show_amount })}
          className="mt-0.5 h-5 w-5 shrink-0 accent-brand"
        />
        <span>Show my name and message on the screen at the venue, for everyone there to see.</span>
      </label>
      {value.show && (
        <label className="flex items-start gap-3 pl-7">
          <input
            type="checkbox"
            checked={value.show_amount}
            onChange={(e) => onChange({ show: true, show_amount: e.target.checked })}
            className="mt-0.5 h-5 w-5 shrink-0 accent-brand"
          />
          <span>Show the amount too.</span>
        </label>
      )}
    </fieldset>
  );
}
