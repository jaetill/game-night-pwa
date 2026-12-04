// The RSVP save response must not wait on a slow best-effort push.
// Regression for 2026-12-03: a cold-start push ran GeneratePresignedPost into
// its 3s timeout after the S3 write had succeeded, so the client reported a
// failed RSVP that had actually saved.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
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

describe('handler — slow push does not fail a successful RSVP save', () => {
  const gpp = require('../lambda/GeneratePresignedPost.js');
  const push = require('../lambda/lib/push.js');
  const HOST = 'host-1';
  const GUEST = 'guest-1';
  const night = (response) => ({
    id: 'n1',
    hostUserId: HOST,
    date: '2026-12-05',
    guests: [{ id: 'g1', userId: GUEST, name: 'Deb', email: null, invitedBy: HOST, invitedAt: '2026-12-01T00:00:00Z', response }],
  });

  let logSpy;
  beforeEach(() => {
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const current = Buffer.from(JSON.stringify([night(null)]));
    gpp._setForTest({
      s3: {
        send: vi.fn(async (cmd) => {
          if (cmd.constructor.name === 'GetObjectCommand') {
            return { ETag: '"e1"', Body: (async function* () { yield current; })() };
          }
          return {}; // PutObjectCommand
        }),
      },
    });
    // A push that never settles — the 2026-12-03 cold-start hang.
    vi.spyOn(push, 'notifyUser').mockImplementation(() => new Promise(() => {}));
  });

  afterEach(() => {
    gpp._resetForTest();
    vi.restoreAllMocks();
  });

  it('returns 200 and logs push.notify_timeout instead of hanging', async () => {
    vi.useFakeTimers();
    const event = {
      httpMethod: 'POST',
      resource: '/upload-token',
      headers: { origin: 'https://gamenights.jaetill.com' },
      requestContext: { authorizer: { userId: GUEST } },
      body: JSON.stringify([night({ type: 'playing', at: '2026-12-03T22:46:53Z' })]),
    };
    const pending = gpp.handler(event, { awsRequestId: 'req-slow-push' });
    await vi.advanceTimersByTimeAsync(2500);
    const res = await pending;

    expect(res.statusCode).toBe(200);
    expect(push.notifyUser).toHaveBeenCalledTimes(1);
    const logged = logSpy.mock.calls.map((c) => String(c[0])).join('\n');
    expect(logged).toContain('upload.saved');
    expect(logged).toContain('push.notify_timeout');
  });
});
