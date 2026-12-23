// Host-only editor for answers that arrive outside the app (text, in person).
// Issue #477.

import { saveGameNights } from '../data/index.js';
import { withdrawFromAllGames } from '../utils/index.js';
import { isPlusOne, playerKey, removeGuests, respond } from '../data/guests.js';
import { guestLabel } from '../utils/userDirectory.js';
import { toastError, toastSuccess } from '../ui/toast.js';

import { renderGameNights } from './renderGameNights.js';

const STATUSES = [
  ['',           'Awaiting reply'],
  ['playing',    'Playing'],
  ['any_game',   'Put in a game'],
  ['if_needed',  'Will play if needed'],
  ['spectating', 'Just hanging out'],
  ['declined',   "Can't make it"],
];
const KEEPS_SEAT = new Set(['playing', 'any_game', 'if_needed']);

// Survives the re-render that follows each save, so the host can enter
// several answers in a row.
const openNightIds = new Set();

/**
 * Set a guest's response on their behalf. Anyone who will not be playing
 * gives up their seats; anyone not coming also takes their anonymous
 * plus-ones with them, exactly as when they answer for themselves.
 */
export function setGuestStatus(night, guest, type) {
  respond(guest, type || null);
  if (!KEEPS_SEAT.has(type)) withdrawFromAllGames(night, { userId: playerKey(guest) });
  if ((!type || type === 'declined') && guest.userId) {
    const dropped = removeGuests(night, g => isPlusOne(g) && g.invitedBy === guest.userId);
    for (const d of dropped) withdrawFromAllGames(night, { userId: playerKey(d) });
  }
  night.lastModified = Date.now();
}

/** Returns null when there is nobody but the host on the list. */
export function renderGuestStatusEditor(night, nights, currentUser) {
  const guests = (night.guests || []).filter(g => g.userId !== night.hostUserId);
  if (guests.length === 0) return null;

  const details = document.createElement('details');
  details.className = 'text-sm';
  details.open = openNightIds.has(night.id);
  details.addEventListener('toggle', () => {
    if (details.open) openNightIds.add(night.id);
    else openNightIds.delete(night.id);
  });

  const summary = document.createElement('summary');
  summary.className = 'cursor-pointer text-gray-600 py-2';
  summary.textContent = 'Update guest RSVPs';
  details.appendChild(summary);

  const list = document.createElement('ul');
  list.className = 'space-y-2';

  for (const guest of guests) {
    const row = document.createElement('li');
    row.className = 'flex items-center justify-between gap-2';

    const name = document.createElement('span');
    name.className = 'text-gray-700 min-w-0 truncate';
    name.textContent = guestLabel(guest);

    const select = document.createElement('select');
    select.className = 'field shrink-0';
    select.style.width = 'auto';
    // Below 16px, iOS Safari zooms the page when the control gets focus.
    select.style.fontSize = '16px';
    select.setAttribute('aria-label', `RSVP for ${guestLabel(guest)}`);
    for (const [value, label] of STATUSES) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      select.appendChild(option);
    }
    select.value = guest.response?.type || '';

    select.onchange = async () => {
      const before = structuredClone({
        guests: night.guests, selectedGames: night.selectedGames, lastModified: night.lastModified,
      });
      list.querySelectorAll('select').forEach(s => { s.disabled = true; });
      setGuestStatus(night, guest, select.value);
      try {
        await saveGameNights(nights);
        toastSuccess(`${guestLabel(guest)}: ${select.selectedOptions[0].textContent}`);
      } catch {
        Object.assign(night, before);
        toastError('Could not update the RSVP. Try again.');
      }
      renderGameNights(nights, currentUser);
    };

    row.append(name, select);
    list.appendChild(row);
  }

  details.appendChild(list);
  return details;
}
