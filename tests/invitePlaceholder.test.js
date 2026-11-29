// src/js/utils/invite.js — addPlaceholder caches a guest's name only when a
// real one is known. getDisplayName now falls back to the user's email, so
// the placeholder must use getKnownName; otherwise a nameless invitee picked
// from Recent guests would be saved with `name: "<their email>"`.

import { describe, it, expect, beforeEach } from 'vitest';
import { addPlaceholder } from '../src/js/utils/invite.js';
import { buildDirectoryFromNights, _resetDirectoryForTest } from '../src/js/utils/userDirectory.js';

const HISTORY = [
  { id: 'old', guests: [
    { id: 'g1', userId: 'deb-uuid', name: 'Deb', email: 'deb@example.com', invitedBy: 'host', response: null },
    { id: 'g2', userId: 'wil-uuid', name: null,  email: 'wil@example.com', invitedBy: 'host', response: null },
  ] },
];

beforeEach(() => { _resetDirectoryForTest(); buildDirectoryFromNights(HISTORY); });

describe('addPlaceholder (userId from Recent guests)', () => {
  it('caches the known name for a named user', () => {
    const night = { id: 'n', guests: [] };
    expect(addPlaceholder(night, 'deb-uuid', 'host')).toBe(true);
    expect(night.guests[0]).toMatchObject({ userId: 'deb-uuid', name: 'Deb' });
  });

  it('leaves name null for a nameless user instead of caching their email', () => {
    const night = { id: 'n', guests: [] };
    expect(addPlaceholder(night, 'wil-uuid', 'host')).toBe(true);
    expect(night.guests[0].userId).toBe('wil-uuid');
    expect(night.guests[0].name).toBeNull();
  });

  it('does not add a duplicate for a userId already on the night', () => {
    const night = { id: 'n', guests: [] };
    addPlaceholder(night, 'wil-uuid', 'host');
    expect(addPlaceholder(night, 'wil-uuid', 'host')).toBe(false);
    expect(night.guests).toHaveLength(1);
  });
});
