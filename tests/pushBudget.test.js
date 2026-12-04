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
