import { completeOAuthCallback } from './auth-client.js';

async function runCallback() {
  const headingEl = document.getElementById('sso-status-heading');
  const messageEl = document.getElementById('sso-status-message');
  const actionsEl = document.getElementById('sso-status-actions');
  const returnLinkEl = document.getElementById('sso-return-link');
  const spinnerEl = document.getElementById('sso-spinner');

  const result = await completeOAuthCallback();

  const hasSameOriginOpener = (() => {
    try {
      return Boolean(window.opener && window.opener !== window && window.opener.location.origin === window.location.origin);
    } catch {
      return false;
    }
  })();

  if (result.ok) {
    if (headingEl) headingEl.textContent = 'Signed in cleanly';
    if (messageEl) messageEl.textContent = 'Returning you to Zeno...';
    if (hasSameOriginOpener) {
      window.opener.postMessage(
        { type: 'ZENO_OAUTH_COMPLETE', ok: true, redirectTo: result.redirectTo || '/' },
        window.location.origin,
      );
      window.close();
      return;
    }
    window.location.replace(result.redirectTo || '/');
    return;
  }

  if (hasSameOriginOpener) {
    window.opener.postMessage(
      {
        type: 'ZENO_OAUTH_COMPLETE',
        ok: false,
        error: result.error || 'Could not finish sign-in.',
      },
      window.location.origin,
    );
    window.close();
    return;
  }

  if (spinnerEl) spinnerEl.hidden = true;
  if (headingEl) headingEl.textContent = 'Could not finish sign-in';
  if (messageEl) {
    messageEl.textContent = result.error || 'Please return to Zeno and try signing in again.';
  }
  if (returnLinkEl instanceof HTMLAnchorElement && result.redirectTo) {
    returnLinkEl.href = result.redirectTo;
  }
  if (actionsEl) actionsEl.hidden = false;
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', runCallback, { once: true });
} else {
  runCallback();
}
