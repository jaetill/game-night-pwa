// A host's save must not undo an answer a guest gave after the host's page loaded.
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { _validateChanges } = require('../lambda/GeneratePresignedPost.js');

const guest = (over) => ({
  id: 'g1', userId: 'deb', name: 'Deb', email: null, invitedBy: 'host', invitedAt: 1, response: null, respondedAt: null, ...over,
});
const night = (g) => ({ id: 'n1', hostUserId: 'host', lastModified: 1, guests: [g], selectedGames: {} });
const merged = (server, upload) => _validateChanges([night(server)], [night(upload)], 'host').accepted[0].guests[0];
const answer = (type, at) => ({ response: { type, at }, respondedAt: at });

describe('host save vs guest answers', () => {
  it("records the host's answer for a guest who has not replied", () => {
    expect(merged(guest(), guest(answer('playing', 50))).response.type).toBe('playing');
  });

  it('lets the host change an older answer', () => {
    expect(merged(guest(answer('playing', 50)), guest(answer('declined', 60))).response.type).toBe('declined');
  });

  it("keeps the guest's newer answer when the host's copy is stale", () => {
    expect(merged(guest(answer('declined', 60)), guest()).response.type).toBe('declined');
  });

  it('lets the host reset an answer to awaiting reply', () => {
    expect(merged(guest(answer('playing', 50)), guest({ respondedAt: 60 })).response).toBeNull();
  });

  it('keeps an account the guest linked after the host loaded the page', () => {
    expect(merged(guest(), guest({ userId: null })).userId).toBe('deb');
  });
});
