import { getCurrentUser } from '../auth/userStore.js';

// Built from the guest lists of loaded game nights (ADR-0021).
//   directory:     userId → display name
//   emailToUserId: email (lowercase) → userId
//   userIdToEmail: userId → email (lowercase)
//
// Guest entries carry both a userId (once resolved) and the email the invite
// went to, so one pass over night.guests[] gives both maps. The email map is
// what lets "Saved groups" recognise that a group email is already on a
// night under that person's userId.
const directory     = new Map();
const emailToUserId = new Map();
const userIdToEmail = new Map();

/**
 * Populates the in-memory directory from guest entries found in game
 * nights. Call this after loading nights on app init.
 */
export function buildDirectoryFromNights(nights) {
  for (const night of nights) {
    for (const g of night.guests || []) {
      if (g.userId && g.name) directory.set(g.userId, g.name);
      if (g.userId && typeof g.email === 'string' && g.email.includes('@')) {
        emailToUserId.set(g.email.toLowerCase(), g.userId);
        userIdToEmail.set(g.userId, g.email.toLowerCase());
      }
    }
  }
}

/**
 * Collapses an invite key (email or userId) to the userId when the email is
 * known to belong to a signed-in user; otherwise returns the key unchanged.
 */
export function resolveGuestKey(emailOrId) {
  if (typeof emailOrId !== 'string') return emailOrId;
  return emailToUserId.get(emailOrId.toLowerCase()) || emailOrId;
}

/**
 * The cached display name for a userId or email, or null when none is
 * known. Use this when the caller needs to know whether a real name exists
 * (e.g. before caching one on a new guest entry).
 */
export function getKnownName(userIdOrEmail) {
  const current = getCurrentUser();
  if (current?.userId === userIdOrEmail && current.name) return current.name;
  return directory.get(resolveGuestKey(userIdOrEmail)) || null;
}

/**
 * Returns the best available label for a given userId or email:
 * the cached name, else the user's known email, else the raw value.
 * Invitees who haven't set a name are shown by email rather than by their
 * opaque Cognito userId.
 */
export function getDisplayName(userIdOrEmail) {
  return getKnownName(userIdOrEmail)
    || userIdToEmail.get(userIdOrEmail)
    || userIdOrEmail;
}

/**
 * Display label for a guest entry: cached name, else the directory's name
 * for the userId, else the entry's email, else the directory's email for the
 * userId, else the raw userId, else "<sponsor>'s guest" for an anonymous
 * plus-one.
 */
export function guestLabel(g) {
  if (!g) return '';
  if (g.name) return g.name;
  if (g.userId) {
    const name = getKnownName(g.userId);
    if (name) return name;
  }
  if (g.email) return g.email;
  if (g.userId) return getDisplayName(g.userId);
  const sponsor = g.invitedBy ? getDisplayName(g.invitedBy) : 'Someone';
  return `${sponsor}'s guest`;
}

/** Test seam — clears all maps. */
export function _resetDirectoryForTest() {
  directory.clear();
  emailToUserId.clear();
  userIdToEmail.clear();
}
