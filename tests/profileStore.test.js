// profiles/{userId}.json is shared by the bggProxy and groups Lambdas. A save by
// one must not erase what the other just saved (#325).
import { describe, expect, it } from 'vitest';
import store from '../lambda/lib/profileStore.js';

const { updateProfile } = store;
const error = (name, message = name) => Object.assign(new Error(message), { name });

// S3 with one object and real conditional writes. `beforePut` runs between a
// request's read and its write.
function fakeS3(initial) {
  const s3 = {
    file: initial === undefined ? null : JSON.stringify(initial),
    version: 1,
    beforePut: [],
    async send(command) {
      const { input } = command;
      if (command.constructor.name === 'GetObjectCommand') {
        if (s3.readError) throw s3.readError;
        if (s3.file === null) throw error('AccessDenied', 'not allowed: s3:ListBucket');
        const text = s3.file;
        return { ETag: `v${s3.version}`, Body: { transformToString: async () => text } };
      }
      s3.beforePut.shift()?.();
      const fresh = input.IfMatch ? input.IfMatch === `v${s3.version}` : input.IfNoneMatch === '*' && s3.file === null;
      if (!fresh) throw error('PreconditionFailed');
      s3.save(JSON.parse(input.Body));
      return {};
    },
    save(value) {
      s3.file = JSON.stringify(value);
      s3.version++;
    },
  };
  return s3;
}

const setName = (p) => ({ ...p, displayName: 'Jason' });

describe('updateProfile', () => {
  it('keeps a group that was saved while the profile was being saved', async () => {
    const s3 = fakeS3({ groups: [] });
    s3.beforePut.push(() => s3.save({ groups: [{ name: 'Friday' }] }));
    await updateProfile(s3, 'b', 'u', setName);
    expect(JSON.parse(s3.file)).toEqual({ groups: [{ name: 'Friday' }], displayName: 'Jason' });
  });

  it('keeps it when neither had saved anything before', async () => {
    const s3 = fakeS3();
    s3.beforePut.push(() => s3.save({ groups: [{ name: 'Friday' }] }));
    await updateProfile(s3, 'b', 'u', setName);
    expect(JSON.parse(s3.file)).toEqual({ groups: [{ name: 'Friday' }], displayName: 'Jason' });
  });

  it('fails instead of overwriting when the profile cannot be read', async () => {
    const s3 = fakeS3({ groups: [{ name: 'Friday' }] });
    s3.readError = error('SlowDown');
    await expect(updateProfile(s3, 'b', 'u', setName)).rejects.toThrow('SlowDown');
    expect(JSON.parse(s3.file)).toEqual({ groups: [{ name: 'Friday' }] });
  });

  it('gives up when it keeps losing', async () => {
    const s3 = fakeS3({ groups: [] });
    s3.beforePut = Array.from({ length: 9 }, (_, i) => () => s3.save({ groups: [], i }));
    await expect(updateProfile(s3, 'b', 'u', setName)).rejects.toThrow('PreconditionFailed');
  });
});
