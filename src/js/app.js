import { loadGameNights, fetchOwnedGames } from './data/index.js';
import { renderApp } from './components/render.js';
import { setCurrentUser } from './auth/userStore.js';
import { loadProfile } from './auth/profile.js';
import { buildDirectoryFromNights } from './utils/userDirectory.js';
import { toastError } from './ui/toast.js';
import { ensureSession, startLogin, parseIdToken } from './auth.js';
import { registerServiceWorker, clearBadge } from './utils/push.js';
// Side-effect import: mounts the "💬 Feedback" button (Standard 11 Tier 2).
// Available before auth so unauthenticated users can also report issues.
import './feedback.js';

const PORTAL_URL     = 'https://jaetill.com';
const REQUIRED_GROUP = 'game-night-users';

async function init() {
  // ── Auth gate: signed in? ──────────────────────────────────
  if (!(await ensureSession())) {
    return startLogin();
  }

  // ── Authz gate: invited to game-night? ─────────────────────
  const claims = parseIdToken() || {};
  const groups = Array.isArray(claims['cognito:groups']) ? claims['cognito:groups'] : [];
  if (!groups.includes(REQUIRED_GROUP)) {
    // Not invited — bounce back to portal where the user can see what they have access to.
    window.location.replace(PORTAL_URL);
    return;
  }

  // ── App init ───────────────────────────────────────────────
  try {
    const userId = claims['cognito:username'] || claims.sub;
    const email  = claims.email || '';
    const name   = claims.name || email || userId;

    setCurrentUser({ userId, name, email, bggUsername: '' });
    await loadProfile();

    const nights = await loadGameNights();
    fetchOwnedGames(userId).catch(() => {});

    buildDirectoryFromNights(nights);
    renderApp({ nights, currentUser: { userId, name, email } });

    // Web Push plumbing — register the SW (idempotent) and clear the
    // home-screen badge now that the user is looking at the app.
    registerServiceWorker();
    clearBadge();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') clearBadge();
    });
  } catch (err) {
    console.error('Init failed:', err);
    const container = document.getElementById('gameNightList');
    if (container) {
      container.innerHTML = `<div class="text-center py-12 text-red-400">
        <p class="font-medium">Something went wrong loading the app.</p>
        <p class="text-sm mt-1">Try refreshing. If it keeps happening, sign out and back in.</p>
      </div>`;
    }
    toastError('Something went wrong loading the app.');
  }
}

window.addEventListener('DOMContentLoaded', () => {
  init();
});
