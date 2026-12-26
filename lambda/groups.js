// Lambda: GET /groups    — returns the caller's saved invitation groups
//         POST /groups   — upserts a named group { name, emails[] }
//         DELETE /groups — removes a group by name { name }
//
// Auth: dual-mode (apiKeyAuthorizer). Caller's userId is in
//       event.requestContext.authorizer.userId.
// S3:   reads and writes profiles/{userId}.json in BUCKET
//       preserves all existing profile fields; only updates the `groups` key
//
// IAM role needs:
//   s3:GetObject  on arn:aws:s3:::jaetill-game-nights/profiles/*
//   s3:PutObject  on arn:aws:s3:::jaetill-game-nights/profiles/*
//
// Environment variables:
//   S3_BUCKET — jaetill-game-nights (default)

'use strict';

const { Sentry } = require('./lib/sentry');
const logger = require('./lib/logger');
const { S3Client } = require('@aws-sdk/client-s3');
const { readProfile, updateProfile } = require('./lib/profileStore');

const s3     = new S3Client({ region: process.env.AWS_REGION || 'us-east-2' });
const BUCKET = process.env.S3_BUCKET || 'jaetill-game-nights';

const ALLOWED_ORIGINS = new Set([
  'https://gamenights.jaetill.com',
  'https://jaetill.github.io',
]);

// ── Helpers ───────────────────────────────────────────────

function corsHeaders(event) {
  const origin = event.headers?.origin || event.headers?.Origin || '';
  return {
    'Access-Control-Allow-Origin':  ALLOWED_ORIGINS.has(origin) ? origin : 'https://gamenights.jaetill.com',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Content-Type':                 'application/json',
  };
}

function respond(status, body, headers) {
  return { statusCode: status, headers, body: JSON.stringify(body) };
}

// ── Route handlers ────────────────────────────────────────

async function handleGet(userId, CORS) {
  const profile = await readProfile(s3, BUCKET, userId);
  return respond(200, { groups: profile.groups || [] }, CORS);
}

async function handlePost(userId, body, CORS) {
  const { name, emails } = body;
  if (!name || typeof name !== 'string' || !name.trim()) {
    return respond(400, { error: 'name is required' }, CORS);
  }
  if (!Array.isArray(emails)) {
    return respond(400, { error: 'emails must be an array' }, CORS);
  }

  const cleanName   = name.trim();
  const validEmails = emails.filter(e => typeof e === 'string' && e.includes('@'));

  const group = { name: cleanName, emails: validEmails };
  const { groups } = await updateProfile(s3, BUCKET, userId, (profile) => {
    const list = [...(profile.groups || [])];
    const idx  = list.findIndex(g => g.name === cleanName);
    if (idx !== -1) list[idx] = group;
    else            list.push(group);
    return { ...profile, groups: list };
  });
  return respond(200, { groups }, CORS);
}

async function handleDelete(userId, body, CORS) {
  const { name } = body;
  if (!name || typeof name !== 'string') {
    return respond(400, { error: 'name is required' }, CORS);
  }

  const { groups } = await updateProfile(s3, BUCKET, userId, (profile) => ({
    ...profile,
    groups: (profile.groups || []).filter(g => g.name !== name),
  }));
  return respond(200, { groups }, CORS);
}

// ── Main handler ──────────────────────────────────────────

exports.handler = Sentry.wrapHandler(async (event, context) => {
  logger.info('handler.invoked', {
    request_id: context?.awsRequestId,
    method: event.httpMethod,
    resource: event.resource,
  });

  const CORS = corsHeaders(event);

  if (event.httpMethod === 'OPTIONS') {
    return {
      statusCode: 200,
      headers: { ...CORS, 'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS' },
      body: '',
    };
  }

  const userId = event.requestContext?.authorizer?.userId;
  if (!userId) return respond(401, { error: 'Unauthorized' }, CORS);

  try {
    if (event.httpMethod === 'GET') {
      return await handleGet(userId, CORS);
    }

    // POST and DELETE both need a JSON body
    let body;
    try { body = JSON.parse(event.body || '{}'); }
    catch { return respond(400, { error: 'Invalid JSON' }, CORS); }

    if (event.httpMethod === 'POST')   return await handlePost(userId, body, CORS);
    if (event.httpMethod === 'DELETE') return await handleDelete(userId, body, CORS);

    return respond(405, { error: 'Method not allowed' }, CORS);
  } catch (e) {
    logger.error('handler.error', { request_id: context?.awsRequestId, error: e.message });
    Sentry.captureException(e);
    return respond(500, { error: 'Internal server error' }, CORS);
  }
});
