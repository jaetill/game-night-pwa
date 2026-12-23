// Several guests saving at once must not fail after a single lost race (#461).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const gpp = require('../lambda/GeneratePresignedPost.js');

const HOST = 'host-1';
const night = { id: 'n1', hostUserId: HOST, date: '2026-12-05', guests: [] };

function s3LosingRaces(losses) {
  let puts = 0;
  const send = vi.fn(async (cmd) => {
    if (cmd.constructor.name === 'GetObjectCommand') {
      return { ETag: '"e"', Body: (async function* () { yield Buffer.from(JSON.stringify([night])); })() };
    }
    if (++puts <= losses) throw Object.assign(new Error('lost race'), { name: 'PreconditionFailed' });
    return {};
  });
  gpp._setForTest({ s3: { send } });
  return () => puts;
}

const save = () => gpp.handler({
  httpMethod: 'POST',
  headers: { origin: 'https://gamenights.jaetill.com' },
  requestContext: { authorizer: { userId: HOST } },
  body: JSON.stringify([night]),
}, { awsRequestId: 'r' });

describe('GeneratePresignedPost write races', () => {
  beforeEach(() => vi.spyOn(console, 'log').mockImplementation(() => {}));
  afterEach(() => { gpp._resetForTest(); vi.restoreAllMocks(); });

  it('saves after losing two races', async () => {
    const puts = s3LosingRaces(2);
    expect((await save()).statusCode).toBe(200);
    expect(puts()).toBe(3);
  });

  it('returns 409 once every attempt is lost', async () => {
    const puts = s3LosingRaces(99);
    expect((await save()).statusCode).toBe(409);
    expect(puts()).toBe(3);
  });
});
