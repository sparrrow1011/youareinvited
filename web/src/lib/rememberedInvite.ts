/** The guest's own invitation for an event, kept on their phone, so the photo code
 *  at the venue opens straight to "add yours" instead of asking for their link. */
const keyFor = (eventId: string) => `bidden-invite-${eventId}`;

export const rememberInvite = (eventId: string, invitationId: string): void => {
  try {
    window.localStorage.setItem(keyFor(eventId), invitationId);
  } catch {
    // Private browsing can refuse: the guest is asked for their link instead.
  }
};

export const rememberedInvite = (eventId: string): string | null => {
  try {
    return window.localStorage.getItem(keyFor(eventId));
  } catch {
    return null;
  }
};
