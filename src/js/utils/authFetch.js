import { getIdToken, ensureSession, startLogin } from '../auth.js';

async function ensureFreshToken() {
  if (await ensureSession()) return;

  // Couldn't renew — restart the login flow. The Hosted UI cookie may make
  // this silent (no password prompt).
  await startLogin();
  // startLogin navigates away; block callers from proceeding meanwhile.
  await new Promise(() => {});
}

/**
 * Wraps fetch() with an Authorization header containing the current
 * Cognito ID token, refreshing it first if expired. All API Gateway
 * calls must go through this.
 */
export async function authFetch(url, options = {}) {
  await ensureFreshToken();
  const token = getIdToken();
  return fetch(url, {
    ...options,
    headers: {
      ...options.headers,
      Authorization: token,
    },
  });
}
