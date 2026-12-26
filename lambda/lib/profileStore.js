// Read and update profiles/{userId}.json.
//
// Two Lambdas share this file: bggProxy writes the profile fields and groups
// writes `groups`. Each update re-reads the file and writes only if nobody
// changed it in between, so one can't erase what the other just saved (#325).

'use strict';

const { GetObjectCommand, PutObjectCommand } = require('@aws-sdk/client-s3');

const MAX_ATTEMPTS = 4;

const isMissing = (e) =>
  e.name === 'NoSuchKey' ||
  // Without s3:ListBucket, S3 reports a missing key as AccessDenied (#81).
  (e.name === 'AccessDenied' && e.message?.includes('s3:ListBucket'));

const lostRace = (e) =>
  e.name === 'PreconditionFailed' ||
  e.name === 'ConditionalRequestConflict' ||
  e.$metadata?.httpStatusCode === 412;

async function load(s3, bucket, userId) {
  let obj;
  try {
    obj = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: `profiles/${userId}.json` }));
  } catch (e) {
    // Any other error must fail the request. Treating it as an empty profile
    // would overwrite the real one.
    if (!isMissing(e)) throw e;
    return { profile: {}, etag: null };
  }
  const text = await obj.Body.transformToString();
  return { profile: JSON.parse(text) || {}, etag: obj.ETag };
}

/** The saved profile, or {} if there is none yet. */
async function readProfile(s3, bucket, userId) {
  return (await load(s3, bucket, userId)).profile;
}

/**
 * Save `change(profile)`. `change` runs again on the newer file if another
 * request saved first, so it must build its result only from its argument.
 */
async function updateProfile(s3, bucket, userId, change) {
  for (let attempt = 1; ; attempt++) {
    const { profile, etag } = await load(s3, bucket, userId);
    const next = change(profile);
    try {
      await s3.send(new PutObjectCommand({
        Bucket:      bucket,
        Key:         `profiles/${userId}.json`,
        Body:        JSON.stringify(next),
        ContentType: 'application/json',
        ...(etag ? { IfMatch: etag } : { IfNoneMatch: '*' }),
      }));
      return next;
    } catch (e) {
      if (!lostRace(e) || attempt === MAX_ATTEMPTS) throw e;
    }
  }
}

module.exports = { readProfile, updateProfile };
