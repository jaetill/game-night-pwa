// Host records a guest's answer received outside the app (#477).
// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const saveGameNights = vi.fn();
const renderGameNights = vi.fn();
vi.mock('../src/js/data/index.js', () => ({ saveGameNights, ownedGames: [] }));
vi.mock('../src/js/components/renderGameNights.js', () => ({ renderGameNights }));
vi.mock('../src/js/auth/userStore.js', () => ({ getCurrentUser: () => ({ userId: 'host', name: 'Host' }) }));
vi.mock('../src/js/ui/toast.js', () => ({ toastSuccess: vi.fn(), toastError: vi.fn(), toastInfo: vi.fn() }));

const { renderGuestStatusEditor, setGuestStatus } = await import('../src/js/components/renderGuestStatusEditor.js');
const { newGuest } = await import('../src/js/data/guests.js');

const HOST = { userId: 'host', name: 'Host' };
const yes = { type: 'playing', at: 1 };

function night() {
  return {
    id: 'n1', hostUserId: 'host', lastModified: 1,
    guests: [
      newGuest({ id: 'h', userId: 'host', name: 'Host', response: yes }),
      newGuest({ id: 'd', userId: 'deb', name: 'Deb', response: yes }),
      newGuest({ id: 'p1', invitedBy: 'deb', response: { type: 'if_needed', at: 1 } }),
      newGuest({ id: 'e', email: 'sam@example.com', invitedBy: 'host' }),
    ],
    selectedGames: { g: { maxPlayers: 4, interestedPlayers: [], signedUpPlayers: [{ userId: 'deb' }, { userId: 'p1' }] } },
  };
}
const seats = n => n.selectedGames.g.signedUpPlayers.map(p => p.userId);
const settle = () => new Promise(r => setTimeout(r, 0));

beforeEach(() => { saveGameNights.mockReset().mockResolvedValue(); renderGameNights.mockReset(); });

describe('setGuestStatus', () => {
  it('answers for someone who has no account yet', () => {
    const n = night();
    setGuestStatus(n, n.guests[3], 'playing');
    expect(n.guests[3].response.type).toBe('playing');
    expect(n.guests[3].respondedAt).toBeGreaterThan(1);
  });

  it('frees seats and plus-ones when a guest declines', () => {
    const n = night();
    setGuestStatus(n, n.guests[1], 'declined');
    expect(seats(n)).toEqual([]);
    expect(n.guests.map(g => g.id)).toEqual(['h', 'd', 'e']);
  });

  it('gives up the seat but keeps plus-ones when a guest only watches', () => {
    const n = night();
    setGuestStatus(n, n.guests[1], 'spectating');
    expect(seats(n)).toEqual(['p1']);
    expect(n.guests).toHaveLength(4);
  });

  it('keeps an assigned seat between playing-type answers', () => {
    const n = night();
    setGuestStatus(n, n.guests[1], 'any_game');
    expect(seats(n)).toEqual(['deb', 'p1']);
  });

  it('can go back to awaiting reply', () => {
    const n = night();
    setGuestStatus(n, n.guests[1], '');
    expect(n.guests[1].response).toBeNull();
  });
});

describe('renderGuestStatusEditor', () => {
  it('lists everyone but the host with their current status', () => {
    const n = night();
    const el = renderGuestStatusEditor(n, [n], HOST);
    expect([...el.querySelectorAll('select')].map(s => s.value)).toEqual(['playing', 'if_needed', '']);
  });

  it('renders nothing when only the host is on the list', () => {
    const n = night();
    n.guests = n.guests.slice(0, 1);
    expect(renderGuestStatusEditor(n, [n], HOST)).toBeNull();
  });

  it('saves the change', async () => {
    const n = night();
    const select = renderGuestStatusEditor(n, [n], HOST).querySelectorAll('select')[2];
    select.value = 'declined';
    select.onchange();
    await settle();
    expect(saveGameNights).toHaveBeenCalledWith([n]);
    expect(n.guests[3].response.type).toBe('declined');
    expect(renderGameNights).toHaveBeenCalled();
  });

  it('puts everything back when the save fails', async () => {
    saveGameNights.mockRejectedValue(new Error('offline'));
    const n = night();
    const before = structuredClone(n);
    const select = renderGuestStatusEditor(n, [n], HOST).querySelectorAll('select')[0];
    select.value = 'declined';
    select.onchange();
    await settle();
    expect(n).toEqual(before);
  });
});
