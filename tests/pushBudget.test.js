// The RSVP save response must not wait on a slow best-effort push.
// Regression for 2026-12-03: a cold-start push ran GeneratePresignedPost into
// its 3s timeout after the S3 write had succeeded, so the client reported a
// failed RSVP that had actually saved.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { _raceBudget } = require('../lambda/GeneratePresignedPost.js');

afterEach(() => vi.useRealTimers());

describe('_raceBudget', () => {
  it("resolves 'done' when the work finishes inside the budget", async () => {
    await expect(_raceBudget(Promise.resolve(), 50)).resolves.toBe('done');
  });

  it("resolves 'timeout' when the work hangs past the budget", async () => {
    vi.useFakeTimers();
    const p = _raceBudget(new Promise(() => {}), 2000);
    await vi.advanceTimersByTimeAsync(2000);
    await expect(p).resolves.toBe('timeout');
  });

  it('propagates rejections so the caller can log them', async () => {
    await expect(_raceBudget(Promise.reject(new Error('boom')), 50)).rejects.toThrow('boom');
  });
});

describe('push.notifyUser per-request timeout', () => {
  const push = require('../lambda/lib/push.js');
  afterEach(() => push._resetForTest());

  it('passes a timeout to webpush.sendNotification', async () => {
    const sendNotification = vi.fn().mockResolvedValue({});
    push._setForTest({
      smClient: { send: vi.fn().mockResolvedValue({ SecretString: JSON.stringify({ publicKey: 'pk', privateKey: 'sk' }) }) },
      webpush: { sendNotification },
    });
    const sub = { endpoint: 'https://push.example/abc', keys: { p256dh: 'x', auth: 'y' } };
    const s3 = { send: vi.fn().mockResolvedValue({ Body: { transformToString: async () => JSON.stringify([sub]) } }) };

    await push.notifyUser(s3, 'host-1', { title: 't', body: 'b' });

    expect(sendNotification).toHaveBeenCalledTimes(1);
    const options = sendNotification.mock.calls[0][2];
    expect(options.timeout).toBeGreaterThan(0);
    expect(options.timeout).toBeLessThanOrEqual(2000);
  });
});
