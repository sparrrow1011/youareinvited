/** Whose page a gift or aso-ebi order came from. */
export type GuestRef = { ref?: string; guest?: string; invitation?: string };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const REF = /^[0-9a-f]{32}$/;

/**
 * Reads it from the address, then takes it out, so a guest who shares the page
 * doesn't share themselves with it. Links made before `ref` held the guest's id,
 * which opens their entry pass, so those must not stay in the address either.
 */
export function takeGuestRef(): GuestRef | null {
  const url = new URL(window.location.href);
  const read = (name: string, shape: RegExp) => {
    const value = url.searchParams.get(name) ?? '';
    return shape.test(value) ? value : undefined;
  };
  const found = { ref: read('ref', REF), guest: read('guest', UUID), invitation: read('invitation', UUID) };
  const names = ['ref', 'guest', 'invitation'];
  if (!names.some((name) => url.searchParams.has(name))) return null;
  names.forEach((name) => url.searchParams.delete(name));
  window.history.replaceState(null, '', url.toString());
  return found;
}
