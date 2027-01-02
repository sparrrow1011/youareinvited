'use client';

import { useState } from 'react';

type Props = {
  /** What goes, e.g. "phone number, email and note". */
  what: string;
  onRemove: () => Promise<void>;
};

/** Lets a buyer or giver erase their contact details from their own order or gift page (NDPA). */
export default function RemoveMyDetails({ what, onRemove }: Props) {
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');

  const remove = async () => {
    const ok = window.confirm(
      `Remove your ${what}? The host keeps your name and the amount, but may not be able to reach you about it.`,
    );
    if (!ok) return;
    setRemoving(true);
    setError('');
    try {
      await onRemove();
    } catch {
      setError('Could not remove your details. Please try again.');
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="mt-4 text-center text-xs">
      <button type="button" onClick={remove} disabled={removing} className="min-h-[44px] px-3 font-semibold text-brand hover:underline disabled:opacity-50">
        {removing ? 'Removing…' : 'Remove my details'}
      </button>
      {error && <p role="alert" className="mt-2 text-tertiary">{error}</p>}
    </div>
  );
}
