import {
  authenticateWithOAuth,
  changeAccountPassword,
  claimAdminRole,
  clearRateLimitCooldown,
  completePasswordReset,
  deleteAdminSubmission,
  fetchAdminAuditLogs,
  fetchAdminSubmissions,
  fetchMyAccountRole,
  getAuthState,
  getEnabledOAuthProviders,
  getPasswordPolicy,
  getRateLimitCooldown,
  initAuthSession,
  listAccountSessions,
  openOAuthPopupWindow,
  requestPasswordReset,
  resendPasswordResetCode,
  resendSignInCode,
  resendSignUpEmailCode,
  reviewAdminSubmission,
  revokeAccountSession,
  revokeOtherAccountSessions,
  signInWithEmailCode,
  signInWithPassword,
  signOutAccount,
  signUpWithPassword,
  subscribeAuth,
  updateAccountProfile,
  validatePasswordInput,
  verifySignInCode,
  verifySignUpEmailCode,
} from './auth-client.js';
import { getFavorites } from './favorites.js';
import { emitParticles } from './motion.js';
import {
  escapeHtml,
  flashButtonError,
  generateLocalCaptchaChallenge,
  isSafeHttpsOrRelativeUrl,
  renderCaptchaSvgMarkup,
  showToast,
} from './resources.js';

const USER_ICON_SVG =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>';

const CHEVRON_SVG =
  '<svg class="auth-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

const CLOSE_SVG =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

const EYE_OPEN_SVG =
  '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>';

const EYE_OFF_SVG =
  '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/></svg>';

const BRAND_MARK_SVG =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 6h14L5 18h14" /></svg>';

const GOOGLE_ICON_SVG =
  '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>';

const GITHUB_ICON_SVG =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 1.27a11 11 0 0 0-3.48 21.46c.55.09.73-.24.73-.53v-1.85c-3.03.66-3.67-1.45-3.67-1.45-.5-1.26-1.21-1.6-1.21-1.6-.99-.68.07-.67.07-.67 1.09.08 1.67 1.13 1.67 1.13.97 1.66 2.54 1.18 3.16.9.1-.7.38-1.18.69-1.45-2.42-.27-4.96-1.21-4.96-5.38 0-1.19.42-2.16 1.12-2.92-.11-.28-.49-1.39.11-2.89 0 0 .92-.29 3 1.12a10.4 10.4 0 0 1 5.46 0c2.08-1.41 3-1.12 3-1.12.6 1.5.22 2.61.11 2.89.7.76 1.12 1.73 1.12 2.92 0 4.18-2.55 5.1-4.98 5.37.39.34.74 1.01.74 2.04v3.02c0 .29.19.63.74.52A11 11 0 0 0 12 1.27"/></svg>';

const EMAIL_ICON_SVG =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>';

const LOCK_ICON_SVG =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';

const USER_ICON_INPUT_SVG =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>';

const SPINNER_ARC_SVG =
  '<svg class="auth-btn-spinner" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>';

const CHECK_DRAW_SVG =
  '<svg class="auth-btn-check" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>';

const ALERT_ICON_SVG =
  '<svg class="auth-alert-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';

const VIEW_ORDER = {
  signin: 0,
  signup: 1,
  'email-code': 2,
  verify: 3,
  'forgot-email': 4,
  'forgot-reset': 5,
};

let dropdownOpen = false;
let lastFocusedEl = null;
let previousStatus = 'loading';
let rateLimitTimerId = 0;

/**
 * Auth modal view states:
 * - 'signin'
 * - 'signup'
 * - 'email-code'
 * - 'verify' (subtype: 'signup' | 'signin_first_factor' | 'signin_second_factor')
 * - 'forgot-email'
 * - 'forgot-reset'
 */
let authView = 'signin';
let verifyContext = {
  kind: 'signup',
  email: '',
  info: '',
  backView: 'signin',
};
let resetEmail = '';
let accountTab = 'profile';
let cachedSessions = [];
let modalCaptchas = {
  signup: generateLocalCaptchaChallenge(),
  forgot: generateLocalCaptchaChallenge(),
};

function refreshModalCaptcha(kind) {
  modalCaptchas[kind] = generateLocalCaptchaChallenge();
  const svgWrap = document.getElementById(`zeno-${kind}-captcha-svg`);
  const input = document.getElementById(`auth-${kind}-captcha-answer`);
  if (svgWrap) {
    svgWrap.innerHTML = renderCaptchaSvgMarkup(modalCaptchas[kind].prompt);
  }
  if (input instanceof HTMLInputElement) {
    input.value = '';
    setAuthFieldFeedback(input, 'idle', '');
  }
}

function getInitials(name, email) {
  const source = String(name || email || 'U').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function getFirstName(user) {
  const first = String(user?.firstName || '').trim();
  if (first) return first.slice(0, 18);
  const full = String(user?.name || '').trim();
  if (full) return full.split(/\s+/)[0].slice(0, 18);
  return String(user?.email || 'Account').split('@')[0].slice(0, 18);
}

function renderAvatarMarkup(user, extraClass = '') {
  const cls = ['auth-avatar', extraClass].filter(Boolean).join(' ');
  if (user?.hasImage && user?.imageUrl && isSafeHttpsOrRelativeUrl(user.imageUrl, { allowRelative: false, requireHttps: true })) {
    return `<span class="${cls} auth-avatar-photo" aria-hidden="true"><img src="${escapeHtml(user.imageUrl)}" alt="" class="auth-avatar-img" loading="lazy" referrerpolicy="no-referrer" /></span>`;
  }
  return `<span class="${cls}" aria-hidden="true">${escapeHtml(getInitials(user?.name, user?.email))}</span>`;
}

function formatShortDate(value) {
  if (!value) return 'Recently';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return 'Recently';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function closeMobileDrawerIfOpen() {
  const drawer = document.getElementById('mobile-nav-drawer');
  const toggle = document.getElementById('mobile-menu-toggle');
  if (drawer?.classList.contains('is-open')) {
    drawer.classList.remove('is-open');
    toggle?.setAttribute('aria-expanded', 'false');
  }
}

function closeAccountDropdown() {
  dropdownOpen = false;
  const menu = document.getElementById('zeno-account-dropdown');
  const trigger = document.getElementById('zeno-account-trigger');
  if (menu) menu.classList.remove('is-open');
  if (trigger) trigger.setAttribute('aria-expanded', 'false');
}

function updateBodyScrollLock() {
  const anyOpen = Boolean(
    document.querySelector(
      '#zeno-auth-modal.is-open, #zeno-account-modal.is-open, #zeno-clerk-setup-modal.is-open',
    ),
  );
  document.body.style.overflow = anyOpen ? 'hidden' : '';
}

function isReducedMotion() {
  return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function setModalOriginFromTrigger(backdropEl, triggerEl) {
  const card = backdropEl?.querySelector('.modal-card');
  if (!(card instanceof HTMLElement)) return;

  let dx = 0;
  let dy = 12;
  if (triggerEl instanceof Element) {
    const rect = triggerEl.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) {
      const originX = rect.left + rect.width / 2;
      const originY = rect.top + rect.height / 2;
      const centerX = window.innerWidth / 2;
      const centerY = window.innerHeight / 2;
      dx = Math.max(-18, Math.min(18, Math.round((originX - centerX) * 0.04)));
      dy = Math.max(-12, Math.min(14, Math.round((originY - centerY) * 0.04)));
    }
  }

  card.style.setProperty('--origin-dx', `${dx}px`);
  card.style.setProperty('--origin-dy', `${dy}px`);
}

function openModalWithTransition(backdropEl, triggerEl) {
  if (!backdropEl) return;
  setModalOriginFromTrigger(backdropEl, triggerEl);
  // Force style resolution on initial closed state so first-open CSS transitions always run smoothly
  void backdropEl.offsetWidth;
  const card = backdropEl.querySelector('.modal-card');
  if (card instanceof HTMLElement) {
    void window.getComputedStyle(card).transform;
  }
  backdropEl.classList.add('is-open');
  backdropEl.setAttribute('aria-hidden', 'false');
}

function triggerShake(el) {
  if (!el || isReducedMotion()) return;
  el.classList.remove('is-shaking');
  void el.offsetWidth;
  el.classList.add('is-shaking');
  el.addEventListener('animationend', () => el.classList.remove('is-shaking'), { once: true });
}

function togglePasswordInputVisibility(button) {
  const targetId = button.getAttribute('data-toggle-password');
  const input = targetId ? document.getElementById(targetId) : null;
  if (!(input instanceof HTMLInputElement)) return;
  const revealing = input.type === 'password';
  input.type = revealing ? 'text' : 'password';
  button.setAttribute('aria-pressed', revealing ? 'true' : 'false');
  button.setAttribute('aria-label', revealing ? 'Hide password' : 'Show password');
  button.innerHTML = revealing ? EYE_OFF_SVG : EYE_OPEN_SVG;

  if (!isReducedMotion()) {
    button.classList.remove('is-blinking');
    void button.offsetWidth;
    button.classList.add('is-blinking');
    button.addEventListener('animationend', () => button.classList.remove('is-blinking'), { once: true });
  }
}

function renderPasswordStrength(containerEl, value) {
  if (!containerEl) return;
  const policy = getPasswordPolicy();
  const check = validatePasswordInput(value);
  const bars = containerEl.querySelectorAll('.password-strength-bar');
  const textEl = containerEl.querySelector('.password-strength-label');

  containerEl.classList.remove('is-weak', 'is-good', 'is-strong');
  if (!value) {
    bars.forEach((b) => b.classList.remove('is-filled'));
    if (textEl) textEl.textContent = `Minimum ${policy.minLength} characters`;
    return;
  }

  bars.forEach((bar, index) => {
    bar.classList.toggle('is-filled', index < check.score);
  });

  if (check.score <= 1) containerEl.classList.add('is-weak');
  else if (check.score === 2) containerEl.classList.add('is-good');
  else containerEl.classList.add('is-strong');

  if (textEl) {
    textEl.textContent = check.label;
  }
}

function setAuthAlert(message = '', tone = 'error') {
  const alertEl = document.getElementById('zeno-auth-alert');
  if (!alertEl) return;
  if (!message) {
    alertEl.hidden = true;
    alertEl.innerHTML = '';
    alertEl.classList.remove('is-error', 'is-info', 'is-success', 'is-rising');
    return;
  }
  alertEl.hidden = false;
  alertEl.innerHTML =
    tone === 'error'
      ? `${ALERT_ICON_SVG}<span>${escapeHtml(message)}</span>`
      : `<span>${escapeHtml(message)}</span>`;
  alertEl.classList.remove('is-error', 'is-info', 'is-success', 'is-rising');
  alertEl.classList.add(`is-${tone}`);
  if (!isReducedMotion()) {
    void alertEl.offsetWidth;
    alertEl.classList.add('is-rising');
  }
}

function setAuthFieldFeedback(inputEl, state = 'idle', message = '') {
  if (!(inputEl instanceof HTMLElement)) return;
  inputEl.classList.toggle('is-invalid', state === 'error');
  inputEl.classList.toggle('is-valid', state === 'valid');
  if (state === 'error') {
    inputEl.setAttribute('aria-invalid', 'true');
  } else {
    inputEl.removeAttribute('aria-invalid');
  }

  const describedId = inputEl.getAttribute('aria-describedby');
  const feedbackEl = describedId
    ? document.getElementById(describedId)
    : inputEl.closest('.field-group, .captcha-widget')?.querySelector('.field-feedback');

  if (feedbackEl) {
    feedbackEl.textContent = message;
    feedbackEl.className = `field-feedback status-line-reserve${
      state === 'error' ? ' is-error' : state === 'valid' ? ' is-valid' : ''
    }`;
  }
}

function clearFieldInvalidStates(scopeEl) {
  scopeEl?.querySelectorAll('.is-invalid, .is-valid').forEach((el) => {
    el.classList.remove('is-invalid', 'is-valid');
    el.removeAttribute('aria-invalid');
  });
  scopeEl?.querySelectorAll('.field-feedback').forEach((fb) => {
    fb.textContent = '';
    fb.className = 'field-feedback status-line-reserve';
  });
}

function triggerAuthError(formEl, message, focusFieldEl = null, fieldMessage = '') {
  setAuthAlert(message, 'error');
  clearFieldInvalidStates(formEl);
  if (focusFieldEl instanceof HTMLElement) {
    setAuthFieldFeedback(focusFieldEl, 'error', fieldMessage || message);
    focusFieldEl.focus();
  }
  triggerShake(formEl || document.querySelector('#zeno-auth-modal .modal-card'));
}

function setButtonLoading(btn, loading, idleLabel, busyLabel) {
  if (!btn) return;
  btn.disabled = loading;
  btn.classList.remove('is-success');
  btn.classList.toggle('is-loading', loading);
  btn.innerHTML = loading
    ? `${SPINNER_ARC_SVG}<span>${escapeHtml(busyLabel)}</span>`
    : `<span>${escapeHtml(idleLabel)}</span>`;
}

async function playAuthSuccessCelebration(btn, doneLabel = 'Signed in') {
  if (!btn || isReducedMotion()) return;
  btn.disabled = true;
  btn.classList.remove('is-loading');
  btn.classList.add('is-success');
  btn.innerHTML = `${CHECK_DRAW_SVG}<span>${escapeHtml(doneLabel)}</span>`;
  await new Promise((resolve) => window.setTimeout(resolve, 400));
  btn.classList.remove('is-success');
}

function showAuthSuccessView({
  title = 'You are signed in',
  subtitle = 'Bookmarks and settings now sync across your sessions.',
  badgeLabel = 'Confirmed',
} = {}) {
  const backdrop = document.getElementById('zeno-auth-modal');
  const successView = document.getElementById('zeno-auth-success-view');
  if (!backdrop || !successView) {
    closeAuthModal();
    return;
  }

  setAuthAlert('');
  document.getElementById('zeno-oauth-section')?.setAttribute('hidden', '');
  backdrop.querySelectorAll('.auth-form').forEach((form) => {
    if (form instanceof HTMLElement) form.hidden = true;
  });

  const modalTitle = document.getElementById('zeno-auth-title');
  const modalSubtitle = document.getElementById('zeno-auth-subtitle');
  if (modalTitle) modalTitle.textContent = title;
  if (modalSubtitle) modalSubtitle.textContent = subtitle;

  const badgeEl = document.getElementById('zeno-auth-success-badge-text');
  const headingEl = document.getElementById('zeno-auth-success-heading');
  const copyEl = document.getElementById('zeno-auth-success-copy');
  if (badgeEl) badgeEl.textContent = badgeLabel;
  if (headingEl) headingEl.textContent = title;
  if (copyEl) copyEl.textContent = subtitle;

  successView.hidden = false;
  successView.classList.remove('is-celebrating');
  void successView.offsetWidth;
  successView.classList.add('is-celebrating');

  const iconEl = document.getElementById('zeno-auth-success-badge');
  if (iconEl && !isReducedMotion()) {
    emitParticles(iconEl, { count: 14 });
  }

  window.setTimeout(() => {
    document.getElementById('zeno-auth-success-continue')?.focus({ preventScroll: true });
  }, 120);
}

function syncRateLimitUI() {
  const modal = document.getElementById('zeno-auth-modal');
  if (!modal || !modal.classList.contains('is-open')) {
    if (rateLimitTimerId) {
      window.clearInterval(rateLimitTimerId);
      rateLimitTimerId = 0;
    }
    return;
  }

  const signinCooldown = getRateLimitCooldown('signin');
  const resendCooldown = getRateLimitCooldown('resend_code');
  const resetCooldown = getRateLimitCooldown('reset_request');

  const signinBtn = document.getElementById('zeno-signin-submit');
  if (signinBtn && !signinBtn.classList.contains('is-loading') && !signinBtn.classList.contains('is-success')) {
    if (signinCooldown > 0) {
      signinBtn.disabled = true;
      const span = signinBtn.querySelector('span');
      if (span) span.textContent = `Try again in ${signinCooldown}s`;
    } else if (signinBtn.disabled) {
      signinBtn.disabled = false;
      const span = signinBtn.querySelector('span');
      if (span) span.textContent = 'Sign in';
    }
  }

  const emailCodeBtn = document.getElementById('zeno-emailcode-submit');
  if (emailCodeBtn && !emailCodeBtn.classList.contains('is-loading') && !emailCodeBtn.classList.contains('is-success')) {
    if (resendCooldown > 0) {
      emailCodeBtn.disabled = true;
      const span = emailCodeBtn.querySelector('span');
      if (span) span.textContent = `Wait ${resendCooldown}s`;
    } else if (emailCodeBtn.disabled) {
      emailCodeBtn.disabled = false;
      const span = emailCodeBtn.querySelector('span');
      if (span) span.textContent = 'Send 6-digit code';
    }
  }

  const resetBtn = document.getElementById('zeno-forgot-email-submit');
  if (resetBtn && !resetBtn.classList.contains('is-loading') && !resetBtn.classList.contains('is-success')) {
    if (resetCooldown > 0) {
      resetBtn.disabled = true;
      const span = resetBtn.querySelector('span');
      if (span) span.textContent = `Try again in ${resetCooldown}s`;
    } else if (resetBtn.disabled) {
      resetBtn.disabled = false;
      const span = resetBtn.querySelector('span');
      if (span) span.textContent = 'Send reset code';
    }
  }

  const resendVerifyBtn = modal.querySelector('[data-auth-action="resend-verify"]');
  if (resendVerifyBtn instanceof HTMLButtonElement) {
    if (resendCooldown > 0) {
      resendVerifyBtn.disabled = true;
      resendVerifyBtn.textContent = `Resend code (${resendCooldown}s)`;
    } else {
      resendVerifyBtn.disabled = false;
      resendVerifyBtn.textContent = 'Resend code';
    }
  }

  const resendResetBtn = modal.querySelector('[data-auth-action="resend-reset"]');
  if (resendResetBtn instanceof HTMLButtonElement) {
    const activeResetWait = Math.max(resendCooldown, resetCooldown);
    if (activeResetWait > 0) {
      resendResetBtn.disabled = true;
      resendResetBtn.textContent = `Resend code (${activeResetWait}s)`;
    } else {
      resendResetBtn.disabled = false;
      resendResetBtn.textContent = 'Resend code';
    }
  }

  if (signinCooldown === 0 && resendCooldown === 0 && resetCooldown === 0 && rateLimitTimerId) {
    window.clearInterval(rateLimitTimerId);
    rateLimitTimerId = 0;
  }
}

function ensureRateLimitPoller() {
  syncRateLimitUI();
  if (rateLimitTimerId) return;
  if (
    getRateLimitCooldown('signin') > 0 ||
    getRateLimitCooldown('resend_code') > 0 ||
    getRateLimitCooldown('reset_request') > 0
  ) {
    rateLimitTimerId = window.setInterval(syncRateLimitUI, 1000);
  }
}

function applyAuthView(nextView, { clearAlert = true, focusField = true, animateArc = true } = {}) {
  const prevOrder = VIEW_ORDER[authView] ?? 0;
  const nextOrder = VIEW_ORDER[nextView] ?? 0;
  const arcDirection = nextOrder >= prevOrder ? 'is-arc-forward' : 'is-arc-backward';
  const changed = authView !== nextView;
  authView = nextView;

  const backdrop = document.getElementById('zeno-auth-modal');
  if (!backdrop) return;

  if (clearAlert) setAuthAlert('');

  const successView = document.getElementById('zeno-auth-success-view');
  if (successView) {
    successView.hidden = true;
    successView.classList.remove('is-celebrating');
  }

  const titleEl = document.getElementById('zeno-auth-title');
  const subtitleEl = document.getElementById('zeno-auth-subtitle');

  const forms = {
    signin: document.getElementById('zeno-signin-form'),
    signup: document.getElementById('zeno-signup-form'),
    'email-code': document.getElementById('zeno-emailcode-form'),
    verify: document.getElementById('zeno-verify-form'),
    'forgot-email': document.getElementById('zeno-forgot-email-form'),
    'forgot-reset': document.getElementById('zeno-forgot-reset-form'),
  };

  Object.entries(forms).forEach(([key, formEl]) => {
    if (!formEl) return;
    const isTarget = key === nextView;
    formEl.hidden = !isTarget;
    formEl.classList.remove('is-arc-forward', 'is-arc-backward');
    clearFieldInvalidStates(formEl);
    if (isTarget && animateArc && changed && !isReducedMotion()) {
      void formEl.offsetWidth;
      formEl.classList.add(arcDirection);
      const cleanup = (ev) => {
        if (ev.target !== formEl) return;
        formEl.classList.remove('is-arc-forward', 'is-arc-backward');
        formEl.removeEventListener('animationend', cleanup);
      };
      formEl.addEventListener('animationend', cleanup);
    }
  });

  const oauthSection = document.getElementById('zeno-oauth-section');
  const oauthGrid = document.getElementById('zeno-oauth-grid');
  const googleBtn = backdrop.querySelector('[data-oauth-provider="oauth_google"]');
  const githubBtn = backdrop.querySelector('[data-oauth-provider="oauth_github"]');
  if (oauthSection && googleBtn && githubBtn) {
    const providers = getEnabledOAuthProviders();
    googleBtn.hidden = !providers.google;
    githubBtn.hidden = !providers.github;
    const enabledCount = (providers.google ? 1 : 0) + (providers.github ? 1 : 0);
    oauthGrid?.classList.toggle('is-single', enabledCount === 1);
    oauthSection.hidden = enabledCount === 0;
  }

  const policy = getPasswordPolicy();
  const signupHint = document.getElementById('zeno-signup-strength');
  if (signupHint && nextView === 'signup') {
    const pwInput = document.getElementById('auth-signup-password');
    renderPasswordStrength(signupHint, pwInput instanceof HTMLInputElement ? pwInput.value : '');
    if (pwInput instanceof HTMLInputElement) {
      pwInput.placeholder = `At least ${policy.minLength} characters`;
    }
  }

  const focusDelay = animateArc ? 60 : 120;

  if (nextView === 'signin') {
    if (titleEl) titleEl.textContent = 'Sign in to Zeno';
    if (subtitleEl) subtitleEl.textContent = 'Access your synced bookmarks across devices.';
    if (focusField) {
      window.setTimeout(() => document.getElementById('auth-signin-email')?.focus({ preventScroll: true }), focusDelay);
    }
  } else if (nextView === 'signup') {
    if (titleEl) titleEl.textContent = 'Create your account';
    if (subtitleEl) subtitleEl.textContent = 'Save favorites and sync your developer stack.';
    refreshModalCaptcha('signup');
    if (focusField) {
      window.setTimeout(() => document.getElementById('auth-signup-email')?.focus({ preventScroll: true }), focusDelay);
    }
  } else if (nextView === 'email-code') {
    if (titleEl) titleEl.textContent = 'Sign in with a code';
    if (subtitleEl) subtitleEl.textContent = 'Receive a one-time 6-digit code in your inbox.';
    const emailCodeInput = document.getElementById('auth-emailcode-email');
    const signinEmailInput = document.getElementById('auth-signin-email');
    if (
      emailCodeInput instanceof HTMLInputElement &&
      !emailCodeInput.value &&
      signinEmailInput instanceof HTMLInputElement &&
      signinEmailInput.value
    ) {
      emailCodeInput.value = signinEmailInput.value;
    }
    if (focusField) {
      window.setTimeout(() => emailCodeInput?.focus({ preventScroll: true }), focusDelay);
    }
  } else if (nextView === 'verify') {
    if (titleEl) titleEl.textContent = 'Check your email';
    if (subtitleEl) {
      subtitleEl.textContent = verifyContext.email
        ? `Enter the 6-digit code sent to ${verifyContext.email}`
        : 'Enter the 6-digit verification code we sent you.';
    }
    const verifyNoteEl = document.getElementById('zeno-verify-note');
    if (verifyNoteEl) {
      verifyNoteEl.textContent =
        verifyContext.info ||
        'Codes expire shortly. Enter all 6 digits to continue.';
    }
    const codeInput = document.getElementById('auth-verify-code');
    if (codeInput instanceof HTMLInputElement) {
      codeInput.value = '';
      if (focusField) window.setTimeout(() => codeInput.focus({ preventScroll: true }), focusDelay);
    }
  } else if (nextView === 'forgot-email') {
    if (titleEl) titleEl.textContent = 'Reset your password';
    if (subtitleEl) subtitleEl.textContent = 'We will send a 6-digit reset code to your email.';
    refreshModalCaptcha('forgot');
    const forgotEmailInput = document.getElementById('auth-forgot-email');
    const signinEmailInput = document.getElementById('auth-signin-email');
    if (
      forgotEmailInput instanceof HTMLInputElement &&
      !forgotEmailInput.value &&
      signinEmailInput instanceof HTMLInputElement &&
      signinEmailInput.value
    ) {
      forgotEmailInput.value = signinEmailInput.value;
    }
    if (focusField) {
      window.setTimeout(() => forgotEmailInput?.focus({ preventScroll: true }), focusDelay);
    }
  } else if (nextView === 'forgot-reset') {
    if (titleEl) titleEl.textContent = 'Set a new password';
    if (subtitleEl) {
      subtitleEl.textContent = resetEmail
        ? `Enter the reset code sent to ${resetEmail}`
        : 'Enter the reset code from your email.';
    }
    const resetPwInput = document.getElementById('auth-reset-password');
    const resetStrength = document.getElementById('zeno-reset-strength');
    if (resetPwInput instanceof HTMLInputElement) {
      resetPwInput.placeholder = `At least ${policy.minLength} characters`;
      renderPasswordStrength(resetStrength, resetPwInput.value);
    }
    if (focusField) {
      window.setTimeout(() => document.getElementById('auth-reset-code')?.focus({ preventScroll: true }), focusDelay);
    }
  }

  ensureRateLimitPoller();
}

function buildAuthModal() {
  let backdrop = document.getElementById('zeno-auth-modal');
  if (backdrop) return backdrop;

  const policy = getPasswordPolicy();

  backdrop = document.createElement('div');
  backdrop.id = 'zeno-auth-modal';
  backdrop.className = 'modal-backdrop auth-modal-backdrop';
  backdrop.setAttribute('aria-hidden', 'true');
  backdrop.innerHTML = `
    <div class="modal-card auth-modal-card" role="dialog" aria-modal="true" aria-labelledby="zeno-auth-title">
      <div class="auth-modal-top">
        <div class="auth-modal-brand">
          <span class="brand-mark auth-modal-mark" aria-hidden="true">${BRAND_MARK_SVG}</span>
          <div class="auth-modal-brand-text">
            <h2 class="auth-modal-title" id="zeno-auth-title">Sign in to Zeno</h2>
            <p class="auth-modal-subtitle" id="zeno-auth-subtitle">Access your synced bookmarks across devices.</p>
          </div>
        </div>
        <button type="button" class="icon-btn auth-close-btn" data-close-auth-modal aria-label="Close sign in dialog">
          ${CLOSE_SVG}
        </button>
      </div>

      <div class="auth-modal-body">
        <div class="auth-modal-main">
          <div class="auth-oauth-section" id="zeno-oauth-section">
            <div class="auth-oauth-grid" id="zeno-oauth-grid">
              <button type="button" class="auth-oauth-btn" data-oauth-provider="oauth_google">
                ${GOOGLE_ICON_SVG}
                <span>Continue with Google</span>
              </button>
              <button type="button" class="auth-oauth-btn" data-oauth-provider="oauth_github">
                ${GITHUB_ICON_SVG}
                <span>Continue with GitHub</span>
              </button>
            </div>
            <div class="auth-divider" aria-hidden="true">
              <span>or continue with email</span>
            </div>
          </div>

          <div class="auth-alert" id="zeno-auth-alert" role="alert" aria-live="polite" hidden></div>

          <!-- Sign in Form -->
          <form class="auth-form" id="zeno-signin-form" novalidate>
            <div class="field-group">
              <label class="field-label" for="auth-signin-email">Email address</label>
              <div class="auth-input-wrap">
                <span class="auth-input-icon" aria-hidden="true">${EMAIL_ICON_SVG}</span>
                <input
                  type="email"
                  class="input auth-input"
                  id="auth-signin-email"
                  name="email"
                  autocomplete="email"
                  placeholder="you@example.com"
                  aria-describedby="auth-signin-email-feedback"
                  required
                />
              </div>
              <p class="field-feedback status-line-reserve" id="auth-signin-email-feedback" aria-live="polite"></p>
            </div>

            <div class="field-group">
              <div class="field-label-row">
                <label class="field-label" for="auth-signin-password">Password</label>
                <button type="button" class="auth-inline-link" data-auth-action="forgot">Forgot password?</button>
              </div>
              <div class="password-input-wrap auth-input-wrap">
                <span class="auth-input-icon" aria-hidden="true">${LOCK_ICON_SVG}</span>
                <input
                  type="password"
                  class="input auth-input"
                  id="auth-signin-password"
                  name="password"
                  autocomplete="current-password"
                  placeholder="Enter your password"
                  aria-describedby="auth-signin-password-feedback"
                  required
                />
                <button
                  type="button"
                  class="password-toggle-btn"
                  data-toggle-password="auth-signin-password"
                  aria-label="Show password"
                  aria-pressed="false"
                >
                  ${EYE_OPEN_SVG}
                </button>
              </div>
              <p class="field-feedback status-line-reserve" id="auth-signin-password-feedback" aria-live="polite"></p>
            </div>

            <button type="submit" class="btn btn-primary auth-submit-btn" id="zeno-signin-submit">
              <span>Sign in</span>
            </button>

            <div class="auth-secondary-row" style="display:flex; flex-direction:column; gap: var(--space-xs); align-items:center;">
              <button type="button" class="auth-inline-link" data-auth-action="email-code">
                Sign in with a 6-digit email code
              </button>
              <div style="display:flex; align-items:center; gap: var(--space-xs); font-size: 0.8125rem;">
                <span style="color: var(--color-mute);">New user?</span>
                <button type="button" class="auth-inline-link" data-auth-action="signup">Register here</button>
              </div>
            </div>
          </form>

          <!-- Create Account Form -->
          <form class="auth-form" id="zeno-signup-form" novalidate hidden>
            <div class="field-group">
              <label class="field-label" for="auth-signup-email">Email address</label>
              <div class="auth-input-wrap">
                <span class="auth-input-icon" aria-hidden="true">${EMAIL_ICON_SVG}</span>
                <input
                  type="email"
                  class="input auth-input"
                  id="auth-signup-email"
                  name="email"
                  autocomplete="email"
                  placeholder="you@example.com"
                  aria-describedby="auth-signup-email-feedback"
                  required
                />
              </div>
              <p class="field-feedback status-line-reserve" id="auth-signup-email-feedback" aria-live="polite"></p>
            </div>

            <div class="field-group">
              <label class="field-label" for="auth-signup-password">Password</label>
              <div class="password-input-wrap auth-input-wrap">
                <span class="auth-input-icon" aria-hidden="true">${LOCK_ICON_SVG}</span>
                <input
                  type="password"
                  class="input auth-input"
                  id="auth-signup-password"
                  name="password"
                  autocomplete="new-password"
                  placeholder="At least ${policy.minLength} characters"
                  aria-describedby="auth-signup-password-feedback"
                  required
                />
                <button
                  type="button"
                  class="password-toggle-btn"
                  data-toggle-password="auth-signup-password"
                  aria-label="Show password"
                  aria-pressed="false"
                >
                  ${EYE_OPEN_SVG}
                </button>
              </div>
              <p class="field-feedback status-line-reserve" id="auth-signup-password-feedback" aria-live="polite"></p>
              <div class="password-strength" id="zeno-signup-strength">
                <div class="password-strength-bars" aria-hidden="true">
                  <span class="password-strength-bar"></span>
                  <span class="password-strength-bar"></span>
                  <span class="password-strength-bar"></span>
                </div>
                <span class="password-strength-label">Minimum ${policy.minLength} characters</span>
              </div>
            </div>

            <div class="zeno-hp-field" aria-hidden="true">
              <label for="auth-signup-website">Website</label>
              <input type="text" id="auth-signup-website" name="website" tabindex="-1" autocomplete="off" />
            </div>

            <div class="captcha-widget">
              <div class="captcha-widget-head">
                <label class="field-label" for="auth-signup-captcha-answer" style="margin:0;">Human verification</label>
                <button type="button" class="btn btn-ghost btn-sm captcha-refresh-btn" data-refresh-modal-captcha="signup">New challenge</button>
              </div>
              <div class="captcha-widget-row">
                <div class="captcha-svg-frame" id="zeno-signup-captcha-svg" aria-hidden="true"></div>
                <input type="text" id="auth-signup-captcha-answer" name="captchaAnswer" class="input captcha-answer-input" inputmode="numeric" maxlength="4" placeholder="Answer" aria-describedby="auth-signup-captcha-feedback" required autocomplete="off" />
              </div>
              <p class="field-feedback status-line-reserve" id="auth-signup-captcha-feedback" aria-live="polite"></p>
            </div>

            <button type="submit" class="btn btn-primary auth-submit-btn" id="zeno-signup-submit">
              <span>Create account</span>
            </button>

            <div class="auth-secondary-row" style="display:flex; align-items:center; justify-content:center; gap: var(--space-xs); font-size: 0.8125rem;">
              <span style="color: var(--color-mute);">Already have an account?</span>
              <button type="button" class="auth-inline-link" data-auth-action="signin">Sign in</button>
            </div>
          </form>

          <!-- Passwordless Email Code Form -->
          <form class="auth-form" id="zeno-emailcode-form" novalidate hidden>
            <p class="auth-step-note body-sm">
              Enter your account email and we will send a 6-digit one-time sign-in code.
            </p>
            <div class="field-group">
              <label class="field-label" for="auth-emailcode-email">Email address</label>
              <input
                type="email"
                class="input auth-input"
                id="auth-emailcode-email"
                name="email"
                autocomplete="email"
                placeholder="you@example.com"
                aria-describedby="auth-emailcode-email-feedback"
                required
              />
              <p class="field-feedback status-line-reserve" id="auth-emailcode-email-feedback" aria-live="polite"></p>
            </div>

            <button type="submit" class="btn btn-primary auth-submit-btn" id="zeno-emailcode-submit">
              <span>Send 6-digit code</span>
            </button>

            <div class="auth-step-actions">
              <button type="button" class="auth-inline-link" data-auth-tab="signin">Use password instead</button>
            </div>
          </form>

          <!-- Verification Code Form -->
          <form class="auth-form" id="zeno-verify-form" novalidate hidden>
            <p class="auth-step-note body-sm" id="zeno-verify-note">
              Enter the 6-digit verification code sent to your email.
            </p>
            <div class="field-group">
              <label class="field-label" for="auth-verify-code">Verification code</label>
              <input
                type="text"
                class="input auth-input auth-code-input"
                id="auth-verify-code"
                name="code"
                inputmode="numeric"
                autocomplete="one-time-code"
                maxlength="6"
                placeholder="000000"
                aria-describedby="auth-verify-code-feedback"
                required
              />
              <p class="field-feedback status-line-reserve" id="auth-verify-code-feedback" aria-live="polite"></p>
            </div>

            <button type="submit" class="btn btn-primary auth-submit-btn" id="zeno-verify-submit">
              <span>Verify &amp; continue</span>
            </button>

            <div class="auth-step-actions">
              <button type="button" class="auth-inline-link" data-auth-action="resend-verify">Resend code</button>
              <button type="button" class="auth-inline-link" data-auth-action="back-from-verify">Back</button>
            </div>
          </form>

          <!-- Forgot Password: Request Code -->
          <form class="auth-form" id="zeno-forgot-email-form" novalidate hidden>
            <p class="auth-step-note body-sm">
              Enter the email linked to your Zeno account and we will send a 6-digit password reset code.
            </p>
            <div class="field-group">
              <label class="field-label" for="auth-forgot-email">Email address</label>
              <input
                type="email"
                class="input auth-input"
                id="auth-forgot-email"
                name="email"
                autocomplete="email"
                placeholder="you@example.com"
                aria-describedby="auth-forgot-email-feedback"
                required
              />
              <p class="field-feedback status-line-reserve" id="auth-forgot-email-feedback" aria-live="polite"></p>
            </div>

            <div class="zeno-hp-field" aria-hidden="true">
              <label for="auth-forgot-website">Website</label>
              <input type="text" id="auth-forgot-website" name="website" tabindex="-1" autocomplete="off" />
            </div>

            <div class="captcha-widget">
              <div class="captcha-widget-head">
                <label class="field-label" for="auth-forgot-captcha-answer" style="margin:0;">Human verification</label>
                <button type="button" class="btn btn-ghost btn-sm captcha-refresh-btn" data-refresh-modal-captcha="forgot">New challenge</button>
              </div>
              <div class="captcha-widget-row">
                <div class="captcha-svg-frame" id="zeno-forgot-captcha-svg" aria-hidden="true"></div>
                <input type="text" id="auth-forgot-captcha-answer" name="captchaAnswer" class="input captcha-answer-input" inputmode="numeric" maxlength="4" placeholder="Answer" aria-describedby="auth-forgot-captcha-feedback" required autocomplete="off" />
              </div>
              <p class="field-feedback status-line-reserve" id="auth-forgot-captcha-feedback" aria-live="polite"></p>
            </div>

            <button type="submit" class="btn btn-primary auth-submit-btn" id="zeno-forgot-email-submit">
              <span>Send reset code</span>
            </button>

            <div class="auth-step-actions">
              <button type="button" class="auth-inline-link" data-auth-tab="signin">Back to sign in</button>
            </div>
          </form>

          <!-- Forgot Password: Enter Code + New Password -->
          <form class="auth-form" id="zeno-forgot-reset-form" novalidate hidden>
            <div class="field-group">
              <label class="field-label" for="auth-reset-code">6-digit reset code</label>
              <input
                type="text"
                class="input auth-input auth-code-input"
                id="auth-reset-code"
                name="code"
                inputmode="numeric"
                autocomplete="one-time-code"
                maxlength="6"
                placeholder="000000"
                aria-describedby="auth-reset-code-feedback"
                required
              />
              <p class="field-feedback status-line-reserve" id="auth-reset-code-feedback" aria-live="polite"></p>
            </div>

            <div class="field-group">
              <label class="field-label" for="auth-reset-password">New password</label>
              <div class="password-input-wrap">
                <input
                  type="password"
                  class="input auth-input"
                  id="auth-reset-password"
                  name="newPassword"
                  autocomplete="new-password"
                  placeholder="At least ${policy.minLength} characters"
                  aria-describedby="auth-reset-password-feedback"
                  required
                />
                <button
                  type="button"
                  class="password-toggle-btn"
                  data-toggle-password="auth-reset-password"
                  aria-label="Show password"
                  aria-pressed="false"
                >
                  ${EYE_OPEN_SVG}
                </button>
              </div>
              <p class="field-feedback status-line-reserve" id="auth-reset-password-feedback" aria-live="polite"></p>
              <div class="password-strength" id="zeno-reset-strength">
                <div class="password-strength-bars" aria-hidden="true">
                  <span class="password-strength-bar"></span>
                  <span class="password-strength-bar"></span>
                  <span class="password-strength-bar"></span>
                </div>
                <span class="password-strength-label">Minimum ${policy.minLength} characters</span>
              </div>
            </div>

            <div class="field-group">
              <label class="field-label" for="auth-reset-confirm">Confirm new password</label>
              <div class="password-input-wrap">
                <input
                  type="password"
                  class="input auth-input"
                  id="auth-reset-confirm"
                  name="confirmPassword"
                  autocomplete="new-password"
                  placeholder="Repeat your new password"
                  aria-describedby="auth-reset-confirm-feedback"
                  required
                />
                <button
                  type="button"
                  class="password-toggle-btn"
                  data-toggle-password="auth-reset-confirm"
                  aria-label="Show password"
                  aria-pressed="false"
                >
                  ${EYE_OPEN_SVG}
                </button>
              </div>
              <p class="field-feedback status-line-reserve" id="auth-reset-confirm-feedback" aria-live="polite"></p>
            </div>

            <button type="submit" class="btn btn-primary auth-submit-btn" id="zeno-forgot-reset-submit">
              <span>Reset password &amp; sign in</span>
            </button>

            <div class="auth-step-actions">
              <button type="button" class="auth-inline-link" data-auth-action="resend-reset">Resend code</button>
              <button type="button" class="auth-inline-link" data-auth-tab="signin">Back to sign in</button>
            </div>
          </form>

          <!-- Celebratory Success View (Confirm -> Celebrate -> Next Step) -->
          <div class="auth-success-view" id="zeno-auth-success-view" hidden>
            <div class="auth-success-badge" id="zeno-auth-success-badge" aria-hidden="true">
              <svg class="auth-success-check" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg>
            </div>
            <span class="caption auth-success-kicker" id="zeno-auth-success-badge-text">Confirmed</span>
            <h3 class="heading-card" id="zeno-auth-success-heading">You are signed in</h3>
            <p class="body-sm auth-success-subcopy" id="zeno-auth-success-copy">Bookmarks and settings now sync across your sessions.</p>

            <div class="auth-success-next">
              <span class="caption" style="text-align:left;">What would you like to do next?</span>
              <a href="/favorites.html" class="auth-success-next-link">
                <span>Open Saved Favorites</span>
                <span class="caption">Bookmarks synced</span>
              </a>
              <a href="/about.html#submit" class="auth-success-next-link">
                <span>Submit a Resource</span>
                <span class="caption">Share with community</span>
              </a>
              <a href="/explore.html" class="auth-success-next-link">
                <span>Explore Directory</span>
                <span class="caption">Browse all tools</span>
              </a>
            </div>

            <button type="button" class="btn btn-primary auth-submit-btn" id="zeno-auth-success-continue" data-close-auth-modal>
              <span>Continue on this page</span>
            </button>
          </div>
        </div>

        <div id="clerk-captcha"></div>

        <div class="auth-modal-footer">
          <p class="caption auth-modal-footnote">
            By continuing, you agree to Zeno&apos;s
            <a href="/terms.html" class="auth-legal-link">Terms &amp; Conditions</a>
            and
            <a href="/privacy.html" class="auth-legal-link">Privacy Policy</a>.
          </p>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);

  const validateAuthFieldLive = (input) => {
    if (!(input instanceof HTMLInputElement)) return true;
    const id = input.id;
    const val = input.value;
    const trimmed = val.trim();

    if (id === 'auth-signin-email' || id === 'auth-signup-email' || id === 'auth-emailcode-email' || id === 'auth-forgot-email') {
      if (!trimmed) {
        setAuthFieldFeedback(input, 'error', 'Email address is required.');
        return false;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
        setAuthFieldFeedback(input, 'error', 'Enter a valid email like you@example.com.');
        return false;
      }
      setAuthFieldFeedback(input, 'valid', '');
      return true;
    }

    if (id === 'auth-signin-password') {
      if (!val) {
        setAuthFieldFeedback(input, 'error', 'Enter your password.');
        return false;
      }
      setAuthFieldFeedback(input, 'valid', '');
      return true;
    }

    if (id === 'auth-signup-password' || id === 'auth-reset-password') {
      const pwCheck = validatePasswordInput(val);
      if (!pwCheck.ok) {
        setAuthFieldFeedback(input, 'error', pwCheck.error);
        return false;
      }
      setAuthFieldFeedback(input, 'valid', '');
      return true;
    }

    if (id === 'auth-reset-confirm') {
      const newPw = document.getElementById('auth-reset-password')?.value || '';
      if (!val) {
        setAuthFieldFeedback(input, 'error', 'Repeat your new password.');
        return false;
      }
      if (val !== newPw) {
        setAuthFieldFeedback(input, 'error', 'Passwords do not match.');
        return false;
      }
      setAuthFieldFeedback(input, 'valid', '');
      return true;
    }

    if (id === 'auth-verify-code' || id === 'auth-reset-code') {
      if (!/^\d{6}$/.test(trimmed)) {
        setAuthFieldFeedback(input, 'error', 'Enter all 6 digits from your email.');
        return false;
      }
      setAuthFieldFeedback(input, 'valid', '');
      return true;
    }

    if (id === 'auth-signup-captcha-answer' || id === 'auth-forgot-captcha-answer') {
      if (!/^\d{1,4}$/.test(trimmed)) {
        setAuthFieldFeedback(input, 'error', 'Enter the numeric answer.');
        return false;
      }
      setAuthFieldFeedback(input, 'idle', '');
      return true;
    }
    return true;
  };

  backdrop.addEventListener(
    'blur',
    (event) => {
      const target = event.target;
      if (target instanceof HTMLInputElement && target.value.trim().length > 0) {
        target.dataset.touched = 'true';
        validateAuthFieldLive(target);
      }
    },
    true,
  );

  backdrop.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    if (target.classList.contains('is-invalid') || target.dataset.touched === 'true') {
      validateAuthFieldLive(target);
    }
  });

  backdrop.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    if (event.target === backdrop || target.closest('[data-close-auth-modal]')) {
      closeAuthModal();
      return;
    }

    const pwToggle = target.closest('[data-toggle-password]');
    if (pwToggle) {
      togglePasswordInputVisibility(pwToggle);
      return;
    }

    const tabTrigger = target.closest('[data-auth-tab]');
    if (tabTrigger) {
      const targetTab = tabTrigger.getAttribute('data-auth-tab') === 'signup' ? 'signup' : 'signin';
      applyAuthView(targetTab);
      return;
    }

    const oauthBtn = target.closest('[data-oauth-provider]');
    if (oauthBtn instanceof HTMLButtonElement) {
      handleOAuthClick(oauthBtn);
      return;
    }

    const refreshCaptchaBtn = target.closest('[data-refresh-modal-captcha]');
    if (refreshCaptchaBtn) {
      const kind = refreshCaptchaBtn.getAttribute('data-refresh-modal-captcha') === 'forgot' ? 'forgot' : 'signup';
      refreshModalCaptcha(kind);
      return;
    }

    const actionTrigger = target.closest('[data-auth-action]');
    if (actionTrigger) {
      const action = actionTrigger.getAttribute('data-auth-action');
      if (action === 'forgot') {
        applyAuthView('forgot-email');
      } else if (action === 'email-code') {
        applyAuthView('email-code');
      } else if (action === 'signup') {
        applyAuthView('signup');
      } else if (action === 'signin') {
        applyAuthView('signin');
      } else if (action === 'back-from-verify') {
        applyAuthView(verifyContext.backView || (verifyContext.kind === 'signup' ? 'signup' : 'signin'));
      } else if (action === 'resend-verify') {
        handleResendVerification();
      } else if (action === 'resend-reset') {
        handleResendReset();
      }
    }
  });

  // Live password strength listeners
  document.getElementById('auth-signup-password')?.addEventListener('input', (event) => {
    const val = event.target instanceof HTMLInputElement ? event.target.value : '';
    renderPasswordStrength(document.getElementById('zeno-signup-strength'), val);
  });

  document.getElementById('auth-reset-password')?.addEventListener('input', (event) => {
    const val = event.target instanceof HTMLInputElement ? event.target.value : '';
    renderPasswordStrength(document.getElementById('zeno-reset-strength'), val);
  });

  // Sign in submit
  document.getElementById('zeno-signin-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const formEl = event.currentTarget;
    setAuthAlert('');
    const emailInput = document.getElementById('auth-signin-email');
    const pwInput = document.getElementById('auth-signin-password');
    const email = emailInput?.value?.trim() || '';
    const password = pwInput?.value || '';

    const submitBtn = document.getElementById('zeno-signin-submit');
    if (!email || !email.includes('@')) {
      triggerAuthError(formEl, 'Enter a valid email address.', emailInput);
      flashButtonError(submitBtn, 'Check email & retry', { formEl });
      return;
    }
    if (!password) {
      triggerAuthError(formEl, 'Enter your password to sign in.', pwInput);
      flashButtonError(submitBtn, 'Enter password', { formEl });
      return;
    }

    setButtonLoading(submitBtn, true, 'Sign in', 'Signing in...');
    const result = await signInWithPassword({ email, password });

    if (result.unconfigured) {
      setButtonLoading(submitBtn, false, 'Sign in', 'Signing in...');
      closeAuthModal();
      openSetupNoticeModal();
      return;
    }

    if (!result.ok) {
      setButtonLoading(submitBtn, false, 'Sign in', 'Signing in...');
      triggerAuthError(formEl, result.error || 'Unable to sign in.', result.rateLimited ? null : pwInput);
      if (!result.rateLimited) {
        flashButtonError(submitBtn, 'Sign in failed — retry', { formEl });
      }
      ensureRateLimitPoller();
      return;
    }

    if (result.status === 'needs_verification') {
      setButtonLoading(submitBtn, false, 'Sign in', 'Signing in...');
      verifyContext = {
        kind: result.verificationType || 'signin_second_factor',
        email: result.email || email,
        info: result.info || 'Enter the 6-digit verification code sent to your email.',
        backView: 'signin',
      };
      applyAuthView('verify');
      return;
    }

    await playAuthSuccessCelebration(submitBtn, 'Signed in');
    showAuthSuccessView({
      title: 'Welcome back to Zeno',
      subtitle: 'Your session is active and bookmarks sync across devices.',
      badgeLabel: 'Signed in',
    });
    setButtonLoading(submitBtn, false, 'Sign in', 'Signing in...');
  });

  // Create account submit
  document.getElementById('zeno-signup-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const formEl = event.currentTarget;
    setAuthAlert('');
    const emailInput = document.getElementById('auth-signup-email');
    const pwInput = document.getElementById('auth-signup-password');
    const email = emailInput?.value?.trim() || '';
    const password = pwInput?.value || '';
    const name = email.split('@')[0] || 'User';

    const submitBtn = document.getElementById('zeno-signup-submit');
    if (!email || !email.includes('@')) {
      triggerAuthError(formEl, 'Enter a valid email address.', emailInput);
      flashButtonError(submitBtn, 'Check email & retry', { formEl });
      return;
    }

    const pwCheck = validatePasswordInput(password);
    if (!pwCheck.ok) {
      triggerAuthError(formEl, pwCheck.error, pwInput);
      flashButtonError(submitBtn, 'Fix password & retry', { formEl });
      return;
    }

    const hpVal = document.getElementById('auth-signup-website')?.value?.trim() || '';
    const captchaInput = document.getElementById('auth-signup-captcha-answer');
    const captchaNum = Number(captchaInput?.value?.trim() || '');
    const activeCaptcha = modalCaptchas.signup;
    if (hpVal || Date.now() - activeCaptcha.issuedAt < 900 || !Number.isInteger(captchaNum) || captchaNum !== activeCaptcha.expected) {
      refreshModalCaptcha('signup');
      triggerAuthError(formEl, 'Solve the human verification check to create an account.', captchaInput);
      flashButtonError(submitBtn, 'Check verification & retry', { formEl });
      return;
    }

    setButtonLoading(submitBtn, true, 'Create account', 'Creating account...');
    const result = await signUpWithPassword({ name, email, password });

    if (result.unconfigured) {
      setButtonLoading(submitBtn, false, 'Create account', 'Creating account...');
      closeAuthModal();
      openSetupNoticeModal();
      return;
    }

    if (!result.ok) {
      setButtonLoading(submitBtn, false, 'Create account', 'Creating account...');
      triggerAuthError(formEl, result.error || 'Unable to create your account.', emailInput);
      if (!result.rateLimited) {
        flashButtonError(submitBtn, 'Sign up failed — retry', { formEl });
      }
      ensureRateLimitPoller();
      return;
    }

    if (result.status === 'needs_verification') {
      setButtonLoading(submitBtn, false, 'Create account', 'Creating account...');
      verifyContext = {
        kind: 'signup',
        email: result.email || email,
        info: `We sent a 6-digit verification code to ${result.email || email}.`,
        backView: 'signup',
      };
      applyAuthView('verify');
      return;
    }

    await playAuthSuccessCelebration(submitBtn, 'Account created');
    showAuthSuccessView({
      title: 'Your Zeno account is ready',
      subtitle: 'Favorites and preferences are now linked to your account.',
      badgeLabel: 'Account created',
    });
    setButtonLoading(submitBtn, false, 'Create account', 'Creating account...');
  });

  // Passwordless email code submit
  document.getElementById('zeno-emailcode-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const formEl = event.currentTarget;
    setAuthAlert('');
    const emailInput = document.getElementById('auth-emailcode-email');
    const email = emailInput?.value?.trim() || '';
    const submitBtn = document.getElementById('zeno-emailcode-submit');
    if (!email || !email.includes('@')) {
      triggerAuthError(formEl, 'Enter a valid email address.', emailInput);
      flashButtonError(submitBtn, 'Check email & retry', { formEl });
      return;
    }

    setButtonLoading(submitBtn, true, 'Send 6-digit code', 'Sending code...');
    const result = await signInWithEmailCode({ email });
    setButtonLoading(submitBtn, false, 'Send 6-digit code', 'Sending code...');

    if (result.unconfigured) {
      closeAuthModal();
      openSetupNoticeModal();
      return;
    }

    if (!result.ok) {
      triggerAuthError(formEl, result.error || 'Unable to send sign-in code.', result.rateLimited ? null : emailInput);
      if (!result.rateLimited) {
        flashButtonError(submitBtn, 'Retry sending code', { formEl });
      }
      ensureRateLimitPoller();
      return;
    }

    verifyContext = {
      kind: 'signin_first_factor',
      email: result.email || email,
      info: result.info || `We sent a 6-digit code to ${email}.`,
      backView: 'email-code',
    };
    applyAuthView('verify');
  });

  // Verification code submit
  document.getElementById('zeno-verify-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const formEl = event.currentTarget;
    setAuthAlert('');
    const codeInput = document.getElementById('auth-verify-code');
    const code = codeInput?.value?.trim() || '';
    const submitBtn = document.getElementById('zeno-verify-submit');
    if (code.length < 6) {
      triggerAuthError(formEl, 'Enter the full 6-digit code from your email.', codeInput);
      flashButtonError(submitBtn, 'Enter 6-digit code', { formEl });
      return;
    }

    setButtonLoading(submitBtn, true, 'Verify & continue', 'Verifying...');
    const result =
      verifyContext.kind === 'signup'
        ? await verifySignUpEmailCode({ code })
        : await verifySignInCode({ code, verificationType: verifyContext.kind });

    if (!result.ok) {
      setButtonLoading(submitBtn, false, 'Verify & continue', 'Verifying...');
      triggerAuthError(formEl, result.error || 'Verification failed. Check your code and try again.', codeInput);
      flashButtonError(submitBtn, 'Invalid code — retry', { formEl });
      return;
    }

    await playAuthSuccessCelebration(submitBtn, 'Verified');
    showAuthSuccessView({
      title: 'Email verified & signed in',
      subtitle: 'Your session is confirmed and bookmarks now sync across devices.',
      badgeLabel: 'Verified',
    });
    setButtonLoading(submitBtn, false, 'Verify & continue', 'Verifying...');
  });

  // Forgot password: request reset code
  document.getElementById('zeno-forgot-email-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const formEl = event.currentTarget;
    setAuthAlert('');
    const emailInput = document.getElementById('auth-forgot-email');
    const email = emailInput?.value?.trim() || '';
    const submitBtn = document.getElementById('zeno-forgot-email-submit');
    if (!email || !email.includes('@')) {
      triggerAuthError(formEl, 'Enter the email address associated with your account.', emailInput);
      flashButtonError(submitBtn, 'Check email & retry', { formEl });
      return;
    }

    const hpVal = document.getElementById('auth-forgot-website')?.value?.trim() || '';
    const captchaInput = document.getElementById('auth-forgot-captcha-answer');
    const captchaNum = Number(captchaInput?.value?.trim() || '');
    const activeCaptcha = modalCaptchas.forgot;
    if (hpVal || Date.now() - activeCaptcha.issuedAt < 900 || !Number.isInteger(captchaNum) || captchaNum !== activeCaptcha.expected) {
      refreshModalCaptcha('forgot');
      triggerAuthError(formEl, 'Solve the human verification check before requesting a reset code.', captchaInput);
      flashButtonError(submitBtn, 'Check verification & retry', { formEl });
      return;
    }

    setButtonLoading(submitBtn, true, 'Send reset code', 'Sending code...');
    const result = await requestPasswordReset({ email });
    setButtonLoading(submitBtn, false, 'Send reset code', 'Sending code...');

    if (result.unconfigured) {
      closeAuthModal();
      openSetupNoticeModal();
      return;
    }

    if (!result.ok) {
      triggerAuthError(formEl, result.error || 'Unable to send reset code.', result.rateLimited ? null : emailInput);
      if (!result.rateLimited) {
        flashButtonError(submitBtn, 'Retry reset code', { formEl });
      }
      ensureRateLimitPoller();
      return;
    }

    resetEmail = result.email || email;
    applyAuthView('forgot-reset', { clearAlert: false });
    setAuthAlert(`Reset code sent to ${resetEmail}.`, 'info');
  });

  // Forgot password: complete reset
  document.getElementById('zeno-forgot-reset-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const formEl = event.currentTarget;
    setAuthAlert('');
    const codeInput = document.getElementById('auth-reset-code');
    const pwInput = document.getElementById('auth-reset-password');
    const confirmInput = document.getElementById('auth-reset-confirm');
    const code = codeInput?.value?.trim() || '';
    const newPassword = pwInput?.value || '';
    const confirmPassword = confirmInput?.value || '';
    const submitBtn = document.getElementById('zeno-forgot-reset-submit');

    if (code.length < 6) {
      triggerAuthError(formEl, 'Enter the 6-digit reset code from your email.', codeInput);
      flashButtonError(submitBtn, 'Check code & retry', { formEl });
      return;
    }
    const pwCheck = validatePasswordInput(newPassword);
    if (!pwCheck.ok) {
      triggerAuthError(formEl, pwCheck.error, pwInput);
      flashButtonError(submitBtn, 'Fix password & retry', { formEl });
      return;
    }
    if (newPassword !== confirmPassword) {
      triggerAuthError(formEl, 'Passwords do not match.', confirmInput);
      flashButtonError(submitBtn, 'Passwords mismatch', { formEl });
      return;
    }

    setButtonLoading(submitBtn, true, 'Reset password & sign in', 'Resetting password...');
    const result = await completePasswordReset({ code, newPassword });

    if (!result.ok) {
      setButtonLoading(submitBtn, false, 'Reset password & sign in', 'Resetting password...');
      triggerAuthError(formEl, result.error || 'Unable to reset your password.', codeInput);
      flashButtonError(submitBtn, 'Reset failed — retry', { formEl });
      return;
    }

    await playAuthSuccessCelebration(submitBtn, 'Password updated');
    showToast('Password updated and signed in', { type: 'success' });
    showAuthSuccessView({
      title: 'Password updated & signed in',
      subtitle: 'Your new password is active and you are signed in across Zeno.',
      badgeLabel: 'Security updated',
    });
    setButtonLoading(submitBtn, false, 'Reset password & sign in', 'Resetting password...');
  });

  return backdrop;
}

async function handleOAuthClick(clickedBtn) {
  const strategy = clickedBtn.getAttribute('data-oauth-provider');
  if (!strategy) return;

  if (getAuthState().status === 'authenticated') {
    closeAuthModal();
    return;
  }

  setAuthAlert('');
  const providerLabel = strategy === 'oauth_google' ? 'Google' : strategy === 'oauth_github' ? 'GitHub' : 'your account';
  // Open popup synchronously inside the user click gesture so browser popup blockers allow it
  const popup = openOAuthPopupWindow(providerLabel);

  const allOAuthBtns = Array.from(document.querySelectorAll('#zeno-oauth-grid .auth-oauth-btn'));
  const labelSpan = clickedBtn.querySelector('span');
  const originalLabel = labelSpan ? labelSpan.textContent : '';

  allOAuthBtns.forEach((btn) => {
    btn.disabled = true;
  });
  clickedBtn.classList.add('is-loading');
  if (labelSpan) labelSpan.textContent = `Connecting to ${providerLabel}...`;

  const result = await authenticateWithOAuth(strategy, { popup });

  if (result.redirecting && result.ok) {
    return;
  }

  allOAuthBtns.forEach((btn) => {
    btn.disabled = false;
  });
  clickedBtn.classList.remove('is-loading');
  if (labelSpan && originalLabel) labelSpan.textContent = originalLabel;

  if (result.ok && result.completed) {
    if (result.alreadySignedIn) {
      closeAuthModal();
      return;
    }
    showAuthSuccessView({
      title: 'You are signed in',
      subtitle: 'Bookmarks and settings now sync across your sessions.',
      badgeLabel: `Connected with ${providerLabel}`,
    });
    return;
  }

  if (result.unconfigured) {
    closeAuthModal();
    openSetupNoticeModal();
    return;
  }

  if (result.cancelled) {
    setAuthAlert(result.error || 'Sign-in was cancelled. Click a provider to try again.', 'info');
    return;
  }

  triggerAuthError(
    document.getElementById('zeno-oauth-section'),
    result.error || 'Unable to connect right now. Try again or use email & password.',
  );
}

async function handleResendVerification() {
  setAuthAlert('');
  const res =
    verifyContext.kind === 'signup'
      ? await resendSignUpEmailCode()
      : await resendSignInCode(verifyContext.kind);

  ensureRateLimitPoller();
  if (!res.ok) {
    triggerAuthError(document.getElementById('zeno-verify-form'), res.error || 'Unable to resend code.');
    return;
  }
  setAuthAlert(`A fresh 6-digit code was sent to ${verifyContext.email || 'your email'}.`, 'info');
}

async function handleResendReset() {
  if (!resetEmail) return;
  setAuthAlert('');
  const res = await resendPasswordResetCode(resetEmail);
  ensureRateLimitPoller();
  if (!res.ok) {
    triggerAuthError(document.getElementById('zeno-forgot-reset-form'), res.error || 'Unable to resend reset code.');
    return;
  }
  setAuthAlert(`A fresh reset code was sent to ${resetEmail}.`, 'info');
}

function setAccountAlert(message = '', tone = 'error') {
  const alertEl = document.getElementById('zeno-account-alert');
  if (!alertEl) return;
  if (!message) {
    alertEl.hidden = true;
    alertEl.textContent = '';
    alertEl.classList.remove('is-error', 'is-info', 'is-success');
    return;
  }
  alertEl.hidden = false;
  alertEl.textContent = message;
  alertEl.classList.remove('is-error', 'is-info', 'is-success');
  alertEl.classList.add(`is-${tone}`);
}

function populateAccountModal(state) {
  const user = state?.user;
  if (!user) return;

  const avatarEl = document.getElementById('zeno-account-hero-avatar');
  const titleEl = document.getElementById('zeno-account-title');
  const emailEl = document.getElementById('zeno-account-subtitle');
  const nameInput = document.getElementById('account-profile-name');
  const metaEmail = document.getElementById('account-meta-email');
  const metaCreated = document.getElementById('account-meta-created');
  const syncStatusEl = document.getElementById('account-sync-status');

  const currentPwGroup = document.getElementById('account-current-pw-group');
  const currentPwInput = document.getElementById('account-current-password');
  const pwSubmitBtn = document.getElementById('zeno-account-pw-submit');
  const pwLeadEl = document.getElementById('zeno-account-pw-lead');
  const policy = getPasswordPolicy();
  const newPwInput = document.getElementById('account-new-password');

  if (avatarEl) {
    avatarEl.innerHTML = renderAvatarMarkup(user, 'auth-avatar-lg');
  }
  if (titleEl) titleEl.textContent = user.name || getFirstName(user);
  if (emailEl) emailEl.textContent = user.email || '';
  if (nameInput instanceof HTMLInputElement && document.activeElement !== nameInput) {
    nameInput.value = user.name || '';
  }
  if (metaEmail) metaEmail.textContent = user.email || '—';
  if (metaCreated) metaCreated.textContent = formatShortDate(user.createdAt);

  if (syncStatusEl) {
    const count = getFavorites().length;
    const syncWord = !state.serverConfigured
      ? 'Saved locally'
      : state.syncStatus === 'syncing'
        ? 'Syncing...'
        : 'Synced to cloud';
    syncStatusEl.textContent = `${count} ${count === 1 ? 'bookmark' : 'bookmarks'} · ${syncWord}`;
  }

  const hasPassword = Boolean(user.passwordEnabled);
  if (currentPwGroup) currentPwGroup.hidden = !hasPassword;
  if (currentPwInput instanceof HTMLInputElement) {
    currentPwInput.required = hasPassword;
    if (!hasPassword) currentPwInput.value = '';
  }
  if (pwSubmitBtn) {
    const span = pwSubmitBtn.querySelector('span');
    if (span) span.textContent = hasPassword ? 'Update password' : 'Set password';
  }
  if (pwLeadEl) {
    pwLeadEl.textContent = hasPassword
      ? `Choose a new password with at least ${policy.minLength} characters.`
      : `Add a password with at least ${policy.minLength} characters to sign in with email and password anytime.`;
  }
  if (newPwInput instanceof HTMLInputElement) {
    newPwInput.placeholder = `At least ${policy.minLength} characters`;
  }

  const adminTabBtn = document.getElementById('zeno-account-tab-admin');
  const claimBox = document.getElementById('zeno-admin-claim-section');
  const consoleBox = document.getElementById('zeno-admin-console-section');
  const role = state.role || { isAdmin: false, canClaimAdmin: false };
  if (adminTabBtn) {
    adminTabBtn.hidden = !(role.isAdmin || role.canClaimAdmin);
  }
  if (claimBox) {
    claimBox.hidden = !(role.canClaimAdmin && !role.isAdmin);
  }
  if (consoleBox) {
    consoleBox.hidden = !role.isAdmin;
  }
}

function renderSessionsList(sessions, currentSessionId) {
  const listEl = document.getElementById('zeno-sessions-list');
  if (!listEl) return;

  if (!sessions.length) {
    listEl.innerHTML = '<p class="body-sm account-empty-note">No active sessions found.</p>';
    return;
  }

  listEl.innerHTML = sessions
    .map((item) => {
      const activity = item.latestActivity || {};
      const browser = [activity.browserName, activity.browserVersion].filter(Boolean).join(' ') || 'Browser session';
      const device = activity.deviceType || (activity.isMobile ? 'Mobile device' : 'Desktop device');
      const location = [activity.city, activity.country].filter(Boolean).join(', ');
      const metaParts = [device, location || activity.ipAddress || '', `Expires ${formatShortDate(item.expireAt)}`].filter(Boolean);
      const isCurrent = item.id === currentSessionId;

      return `
        <div class="account-session-row">
          <div class="account-session-info">
            <div class="account-session-title-row">
              <span class="body-sm-strong">${escapeHtml(browser)}</span>
              ${isCurrent ? '<span class="account-session-badge">Current</span>' : ''}
            </div>
            <p class="caption account-session-meta">${escapeHtml(metaParts.join(' · '))}</p>
          </div>
          ${
            isCurrent
              ? ''
              : `<button type="button" class="btn btn-tertiary btn-sm" data-revoke-session="${escapeHtml(item.id)}">Revoke</button>`
          }
        </div>
      `;
    })
    .join('');
}

async function refreshAccountSessions() {
  const listEl = document.getElementById('zeno-sessions-list');
  if (listEl) {
    listEl.innerHTML =
      '<div class="account-session-skeleton" aria-hidden="true"></div><div class="account-session-skeleton" aria-hidden="true"></div>';
  }
  const result = await listAccountSessions();
  if (!result.ok) {
    if (listEl) {
      listEl.innerHTML = `<p class="body-sm account-empty-note">${escapeHtml(result.error || 'Could not load sessions.')}</p>`;
    }
    return;
  }
  cachedSessions = result.sessions;
  renderSessionsList(cachedSessions, getAuthState().session?.id || '');
}

async function refreshAdminPanel() {
  const state = getAuthState();
  const role = state.role || (await fetchMyAccountRole());
  const claimBox = document.getElementById('zeno-admin-claim-section');
  const consoleBox = document.getElementById('zeno-admin-console-section');
  if (claimBox) claimBox.hidden = !(role.canClaimAdmin && !role.isAdmin);
  if (consoleBox) consoleBox.hidden = !role.isAdmin;

  if (!role.isAdmin) return;

  const subsListEl = document.getElementById('zeno-admin-submissions-list');
  const logsListEl = document.getElementById('zeno-admin-audit-list');
  if (subsListEl) {
    subsListEl.innerHTML = '<div class="account-session-skeleton" aria-hidden="true"></div>';
  }
  if (logsListEl) {
    logsListEl.innerHTML = '<div class="account-session-skeleton" aria-hidden="true"></div>';
  }

  const [subsRes, logsRes] = await Promise.all([fetchAdminSubmissions(), fetchAdminAuditLogs()]);

  if (subsListEl) {
    if (!subsRes.ok) {
      subsListEl.innerHTML = `<p class="body-sm account-empty-note">${escapeHtml(subsRes.error || 'Unable to load submissions.')}</p>`;
    } else if (!subsRes.items.length) {
      subsListEl.innerHTML = '<p class="body-sm account-empty-note">No resource submissions queued yet.</p>';
    } else {
      subsListEl.innerHTML = subsRes.items
        .map((sub) => {
          const badgeClass =
            sub.status === 'approved' ? 'is-approved' : sub.status === 'rejected' ? 'is-rejected' : '';
          return `
            <div class="admin-submission-row">
              <div class="audit-log-head">
                <strong class="body-sm-strong">${escapeHtml(sub.name)}</strong>
                <span class="submission-status-badge ${badgeClass}">${escapeHtml(sub.status)}</span>
              </div>
              <p class="caption">${escapeHtml(sub.category)} · ${escapeHtml(sub.url)} · by ${escapeHtml(sub.userEmail || sub.userId)}</p>
              <div class="admin-submission-actions">
                <button type="button" class="btn btn-tertiary btn-sm" data-admin-approve="${escapeHtml(sub.id)}" ${sub.status === 'approved' ? 'disabled' : ''}>Approve</button>
                <button type="button" class="btn btn-secondary btn-sm" data-admin-reject="${escapeHtml(sub.id)}" ${sub.status === 'rejected' ? 'disabled' : ''}>Reject</button>
                <button type="button" class="btn btn-ghost btn-sm" data-admin-delete="${escapeHtml(sub.id)}" style="color: var(--color-negative);">Delete</button>
              </div>
            </div>
          `;
        })
        .join('');
    }
  }

  if (logsListEl) {
    if (!logsRes.ok) {
      logsListEl.innerHTML = `<p class="body-sm account-empty-note">${escapeHtml(logsRes.error || 'Unable to load audit log.')}</p>`;
    } else if (!logsRes.logs.length) {
      logsListEl.innerHTML = '<p class="body-sm account-empty-note">No administrative actions recorded yet.</p>';
    } else {
      logsListEl.innerHTML = logsRes.logs
        .map(
          (log) => `
            <div class="audit-log-row">
              <div class="audit-log-head">
                <code class="mono" style="font-size:0.78rem;">${escapeHtml(log.action)}</code>
                <span class="caption tabular-nums">${escapeHtml(formatShortDate(log.createdAt))}</span>
              </div>
              <p class="caption">${escapeHtml(log.actorEmail || log.actorUserId)} &rarr; ${escapeHtml(log.targetType)}:${escapeHtml(log.targetId)}</p>
            </div>
          `,
        )
        .join('');
    }
  }
}

function switchAccountTab(tab) {
  const validTab = ['profile', 'security', 'sessions', 'admin'].includes(tab) ? tab : 'profile';
  accountTab = validTab;
  setAccountAlert('');

  const modal = document.getElementById('zeno-account-modal');
  if (!modal) return;

  modal.querySelectorAll('[data-account-tab]').forEach((btn) => {
    const isActive = btn.getAttribute('data-account-tab') === validTab;
    btn.classList.toggle('is-active', isActive);
    btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
  });

  document.getElementById('zeno-account-panel-profile').hidden = validTab !== 'profile';
  document.getElementById('zeno-account-panel-security').hidden = validTab !== 'security';
  document.getElementById('zeno-account-panel-sessions').hidden = validTab !== 'sessions';
  const adminPanel = document.getElementById('zeno-account-panel-admin');
  if (adminPanel) adminPanel.hidden = validTab !== 'admin';

  if (validTab === 'sessions') {
    refreshAccountSessions();
  } else if (validTab === 'admin') {
    refreshAdminPanel();
  }
}

function buildAccountModal() {
  let backdrop = document.getElementById('zeno-account-modal');
  if (backdrop) return backdrop;

  const policy = getPasswordPolicy();

  backdrop = document.createElement('div');
  backdrop.id = 'zeno-account-modal';
  backdrop.className = 'modal-backdrop auth-modal-backdrop';
  backdrop.setAttribute('aria-hidden', 'true');
  backdrop.innerHTML = `
    <div class="modal-card account-modal-card" role="dialog" aria-modal="true" aria-labelledby="zeno-account-title">
      <div class="auth-modal-top account-modal-top">
        <div class="auth-modal-brand">
          <div id="zeno-account-hero-avatar"></div>
          <div class="auth-modal-brand-text">
            <h2 class="auth-modal-title" id="zeno-account-title">Account settings</h2>
            <p class="auth-modal-subtitle" id="zeno-account-subtitle"></p>
          </div>
        </div>
        <button type="button" class="icon-btn auth-close-btn" data-close-account-modal aria-label="Close account settings">
          ${CLOSE_SVG}
        </button>
      </div>

      <div class="account-tabs" role="tablist" aria-label="Account sections">
        <button type="button" class="account-tab is-active" role="tab" aria-selected="true" data-account-tab="profile">
          Profile
        </button>
        <button type="button" class="account-tab" role="tab" aria-selected="false" data-account-tab="security">
          Password &amp; Security
        </button>
        <button type="button" class="account-tab" role="tab" aria-selected="false" data-account-tab="sessions">
          Sessions
        </button>
        <button type="button" class="account-tab" role="tab" aria-selected="false" data-account-tab="admin" id="zeno-account-tab-admin" hidden>
          Admin &amp; Audit
        </button>
      </div>

      <div class="account-modal-body">
        <div class="auth-alert" id="zeno-account-alert" role="alert" aria-live="polite" hidden></div>

        <!-- Profile Panel -->
        <section class="account-panel" id="zeno-account-panel-profile">
          <div class="account-meta-grid">
            <div class="account-meta-card">
              <span class="caption">Email address</span>
              <strong class="body-sm-strong" id="account-meta-email">—</strong>
            </div>
            <div class="account-meta-card">
              <span class="caption">Member since</span>
              <strong class="body-sm-strong" id="account-meta-created">—</strong>
            </div>
          </div>

          <form class="auth-form" id="zeno-profile-form" novalidate>
            <div class="field-group">
              <label class="field-label" for="account-profile-name">Display name</label>
              <div class="account-inline-form-row">
                <input
                  type="text"
                  class="input auth-input"
                  id="account-profile-name"
                  name="name"
                  maxlength="80"
                  aria-describedby="account-profile-name-feedback"
                  required
                />
                <button type="submit" class="btn btn-primary btn-sm" id="zeno-profile-submit">
                  <span>Save name</span>
                </button>
              </div>
              <p class="field-feedback status-line-reserve" id="account-profile-name-feedback" aria-live="polite"></p>
            </div>
          </form>

          <div class="account-sync-bar">
            <div class="account-sync-copy">
              <span class="body-sm-strong">Saved favorites</span>
              <span class="caption" id="account-sync-status">Loading...</span>
            </div>
            <a href="/favorites.html" class="btn btn-tertiary btn-sm">View saved</a>
          </div>

          <div class="account-sync-bar" style="margin-top: var(--space-md); flex-direction: column; align-items: stretch; gap: var(--space-sm);">
            <div class="account-sync-copy">
              <span class="body-sm-strong">Data portability &amp; privacy</span>
              <span class="caption">Download your stored bookmarks and submissions or permanently delete your account across all databases and third-party tools.</span>
            </div>
            <div style="display: flex; gap: var(--space-sm); flex-wrap: wrap;">
              <button type="button" class="btn btn-secondary btn-sm" id="zeno-download-data-btn">
                Download my data (JSON)
              </button>
              <button type="button" class="btn btn-danger btn-sm" id="zeno-delete-account-btn">
                Delete my account
              </button>
            </div>
          </div>

          <div class="account-panel-footer">
            <button type="button" class="btn btn-ghost btn-sm auth-signout-text" data-auth-signout>
              Sign out of Zeno
            </button>
          </div>
        </section>

        <!-- Security / Password Panel -->
        <section class="account-panel" id="zeno-account-panel-security" hidden>
          <p class="body-sm account-section-lead" id="zeno-account-pw-lead">
            Choose a password with at least ${policy.minLength} characters.
          </p>

          <form class="auth-form" id="zeno-password-form" novalidate>
            <div class="field-group" id="account-current-pw-group">
              <label class="field-label" for="account-current-password">Current password</label>
              <div class="password-input-wrap">
                <input
                  type="password"
                  class="input auth-input"
                  id="account-current-password"
                  name="currentPassword"
                  autocomplete="current-password"
                  placeholder="Enter your current password"
                  aria-describedby="account-current-password-feedback"
                />
                <button
                  type="button"
                  class="password-toggle-btn"
                  data-toggle-password="account-current-password"
                  aria-label="Show password"
                  aria-pressed="false"
                >
                  ${EYE_OPEN_SVG}
                </button>
              </div>
              <p class="field-feedback status-line-reserve" id="account-current-password-feedback" aria-live="polite"></p>
            </div>

            <div class="field-group">
              <label class="field-label" for="account-new-password">New password</label>
              <div class="password-input-wrap">
                <input
                  type="password"
                  class="input auth-input"
                  id="account-new-password"
                  name="newPassword"
                  autocomplete="new-password"
                  placeholder="At least ${policy.minLength} characters"
                  aria-describedby="account-new-password-feedback"
                  required
                />
                <button
                  type="button"
                  class="password-toggle-btn"
                  data-toggle-password="account-new-password"
                  aria-label="Show password"
                  aria-pressed="false"
                >
                  ${EYE_OPEN_SVG}
                </button>
              </div>
              <p class="field-feedback status-line-reserve" id="account-new-password-feedback" aria-live="polite"></p>
              <div class="password-strength" id="zeno-account-strength">
                <div class="password-strength-bars" aria-hidden="true">
                  <span class="password-strength-bar"></span>
                  <span class="password-strength-bar"></span>
                  <span class="password-strength-bar"></span>
                </div>
                <span class="password-strength-label">Minimum ${policy.minLength} characters</span>
              </div>
            </div>

            <div class="field-group">
              <label class="field-label" for="account-confirm-password">Confirm new password</label>
              <div class="password-input-wrap">
                <input
                  type="password"
                  class="input auth-input"
                  id="account-confirm-password"
                  name="confirmPassword"
                  autocomplete="new-password"
                  placeholder="Repeat your new password"
                  aria-describedby="account-confirm-password-feedback"
                  required
                />
                <button
                  type="button"
                  class="password-toggle-btn"
                  data-toggle-password="account-confirm-password"
                  aria-label="Show password"
                  aria-pressed="false"
                >
                  ${EYE_OPEN_SVG}
                </button>
              </div>
              <p class="field-feedback status-line-reserve" id="account-confirm-password-feedback" aria-live="polite"></p>
            </div>

            <label class="auth-checkbox-row" for="account-revoke-others">
              <input type="checkbox" id="account-revoke-others" checked />
              <span class="body-sm">Sign out of all other active devices</span>
            </label>

            <button type="submit" class="btn btn-primary auth-submit-btn" id="zeno-account-pw-submit">
              <span>Update password</span>
            </button>
          </form>

          <div class="account-next-step" id="zeno-account-security-next" hidden>
            <span class="body-sm-strong">Password saved.</span>
            <button type="button" class="inline-retry-link" data-account-tab="sessions">Review active sessions</button>
          </div>
        </section>

        <!-- Sessions Panel -->
        <section class="account-panel" id="zeno-account-panel-sessions" hidden>
          <div class="account-sessions-head">
            <div>
              <h3 class="body-sm-strong">Active sessions</h3>
              <p class="caption">Devices currently signed in to your Zeno account.</p>
            </div>
            <button type="button" class="btn btn-tertiary btn-sm" id="zeno-revoke-others-btn">
              <span>Sign out other devices</span>
            </button>
          </div>
          <div class="account-sessions-list" id="zeno-sessions-list"></div>
        </section>

        <!-- Admin Moderation & Audit Log Panel -->
        <section class="account-panel" id="zeno-account-panel-admin" hidden>
          <div class="admin-claim-box" id="zeno-admin-claim-section" hidden>
            <h3 class="body-sm-strong">Claim workspace administrator access</h3>
            <p class="caption">Claim initial admin access to moderate community submissions and inspect the audit trail.</p>
            <button type="button" class="btn btn-primary btn-sm" id="zeno-claim-admin-btn">Claim admin access</button>
          </div>

          <div id="zeno-admin-console-section" hidden>
            <div class="admin-panel-section">
              <div class="account-sessions-head">
                <div>
                  <h3 class="body-sm-strong">Resource moderation queue</h3>
                  <p class="caption">Every approval, rejection, or removal is written to the immutable audit log.</p>
                </div>
                <button type="button" class="btn btn-tertiary btn-sm" id="zeno-admin-refresh-btn">Refresh</button>
              </div>
              <div class="admin-moderation-list" id="zeno-admin-submissions-list"></div>
            </div>

            <div class="admin-panel-section">
              <h3 class="body-sm-strong">Admin audit log</h3>
              <div class="audit-log-list" id="zeno-admin-audit-list"></div>
            </div>
          </div>
        </section>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);

  backdrop.addEventListener('click', async (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    if (event.target === backdrop || target.closest('[data-close-account-modal]')) {
      closeAccountModal();
      return;
    }

    const pwToggle = target.closest('[data-toggle-password]');
    if (pwToggle) {
      togglePasswordInputVisibility(pwToggle);
      return;
    }

    const tabBtn = target.closest('[data-account-tab]');
    if (tabBtn) {
      switchAccountTab(tabBtn.getAttribute('data-account-tab') || 'profile');
      return;
    }

    const revokeBtn = target.closest('[data-revoke-session]');
    if (revokeBtn instanceof HTMLButtonElement) {
      const sessionId = revokeBtn.getAttribute('data-revoke-session');
      if (!sessionId) return;
      revokeBtn.disabled = true;
      const res = await revokeAccountSession(sessionId);
      if (!res.ok) {
        revokeBtn.disabled = false;
        setAccountAlert(res.error || 'Unable to revoke that session.');
        flashButtonError(revokeBtn, 'Retry revoke');
        return;
      }
      showToast('Session revoked', { type: 'success' });
      refreshAccountSessions();
      return;
    }

    if (target.closest('#zeno-revoke-others-btn')) {
      const btn = document.getElementById('zeno-revoke-others-btn');
      setButtonLoading(btn, true, 'Sign out other devices', 'Signing out...');
      const res = await revokeOtherAccountSessions();
      setButtonLoading(btn, false, 'Sign out other devices', 'Signing out...');
      if (!res.ok) {
        setAccountAlert(res.error || 'Unable to sign out other devices.');
        flashButtonError(btn, 'Retry sign out');
        return;
      }
      showToast('Signed out of other devices', { type: 'success' });
      refreshAccountSessions();
      return;
    }

    if (target.closest('#zeno-claim-admin-btn')) {
      const claimBtn = document.getElementById('zeno-claim-admin-btn');
      if (claimBtn instanceof HTMLButtonElement) claimBtn.disabled = true;
      const res = await claimAdminRole();
      if (claimBtn instanceof HTMLButtonElement) claimBtn.disabled = false;
      if (!res.ok) {
        setAccountAlert(res.error || 'Unable to claim admin privileges.');
        flashButtonError(claimBtn, 'Claim failed — retry');
        return;
      }
      setAccountAlert('Administrator privileges activated and logged.', 'success');
      populateAccountModal(getAuthState());
      refreshAdminPanel();
      return;
    }

    if (target.closest('#zeno-admin-refresh-btn')) {
      refreshAdminPanel();
      return;
    }

    const approveBtn = target.closest('[data-admin-approve]');
    if (approveBtn instanceof HTMLButtonElement) {
      const id = approveBtn.getAttribute('data-admin-approve');
      if (!id) return;
      approveBtn.disabled = true;
      const res = await reviewAdminSubmission(id, 'approved');
      if (!res.ok) {
        approveBtn.disabled = false;
        setAccountAlert(res.error || 'Unable to approve submission.');
        flashButtonError(approveBtn, 'Retry');
        return;
      }
      showToast('Submission approved & logged', { type: 'success' });
      refreshAdminPanel();
      return;
    }

    const rejectBtn = target.closest('[data-admin-reject]');
    if (rejectBtn instanceof HTMLButtonElement) {
      const id = rejectBtn.getAttribute('data-admin-reject');
      if (!id) return;
      rejectBtn.disabled = true;
      const res = await reviewAdminSubmission(id, 'rejected');
      if (!res.ok) {
        rejectBtn.disabled = false;
        setAccountAlert(res.error || 'Unable to reject submission.');
        flashButtonError(rejectBtn, 'Retry');
        return;
      }
      showToast('Submission rejected & logged', { type: 'info' });
      refreshAdminPanel();
      return;
    }

    const deleteBtn = target.closest('[data-admin-delete]');
    if (deleteBtn instanceof HTMLButtonElement) {
      const id = deleteBtn.getAttribute('data-admin-delete');
      if (!id) return;
      deleteBtn.disabled = true;
      const res = await deleteAdminSubmission(id);
      if (!res.ok) {
        deleteBtn.disabled = false;
        setAccountAlert(res.error || 'Unable to delete submission.');
        flashButtonError(deleteBtn, 'Retry');
        return;
      }
      showToast('Submission removed & logged', { type: 'success' });
      refreshAdminPanel();
    }
  });

  backdrop.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    if (target.id === 'account-new-password') {
      renderPasswordStrength(document.getElementById('zeno-account-strength'), target.value);
    }
    if (target.classList.contains('is-invalid')) {
      setAuthFieldFeedback(target, 'idle', '');
    }
    if (target.id === 'account-confirm-password' && target.value.length > 0) {
      const newPw = document.getElementById('account-new-password')?.value || '';
      setAuthFieldFeedback(
        target,
        target.value === newPw ? 'valid' : 'error',
        target.value === newPw ? '' : 'Passwords do not match.',
      );
    }
  });

  document.getElementById('zeno-profile-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    setAccountAlert('');
    const formEl = event.currentTarget;
    const nameInput = document.getElementById('account-profile-name');
    const submitBtn = document.getElementById('zeno-profile-submit');
    clearFieldInvalidStates(formEl);
    const name = nameInput?.value?.trim() || '';
    if (name.length < 2) {
      setAuthFieldFeedback(nameInput, 'error', 'Display name must be at least 2 characters.');
      flashButtonError(submitBtn, 'Check name & retry', { formEl });
      nameInput?.focus();
      return;
    }

    setButtonLoading(submitBtn, true, 'Save name', 'Saving...');
    const res = await updateAccountProfile({ name });
    setButtonLoading(submitBtn, false, 'Save name', 'Saving...');

    if (!res.ok) {
      setAuthFieldFeedback(nameInput, 'error', res.error || 'Unable to update your name.');
      flashButtonError(submitBtn, 'Save failed — retry', { formEl });
      return;
    }
    setAuthFieldFeedback(nameInput, 'valid', 'Display name saved.');
    if (submitBtn && !isReducedMotion()) emitParticles(submitBtn, { count: 8 });
    setAccountAlert('Profile updated cleanly across your account.', 'success');
  });

  document.getElementById('zeno-download-data-btn')?.addEventListener('click', async () => {
    setAccountAlert('');
    const btn = document.getElementById('zeno-download-data-btn');
    setButtonLoading(btn, true, 'Download my data (JSON)', 'Preparing...');
    try {
      const authState = getAuthState();
      let blob;
      if (authState.serverConfigured) {
        const response = await fetch('/api/user/export', { credentials: 'include' });
        if (!response.ok) {
          if (response.status === 429) {
            throw new Error('Too many export requests. Please wait a few minutes and try again.');
          }
          throw new Error('Unable to export account data right now.');
        }
        blob = await response.blob();
      } else {
        const localExport = {
          exportedAt: new Date().toISOString(),
          source: 'zeno-browser-storage',
          account: authState.user
            ? {
                id: authState.user.id,
                name: authState.user.name,
                email: authState.user.email,
              }
            : null,
          favorites: getFavorites(),
        };
        blob = new Blob([JSON.stringify(localExport, null, 2)], { type: 'application/json' });
      }
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `zeno-user-data-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      setButtonLoading(btn, false, 'Download my data (JSON)', 'Preparing...');
      setAccountAlert('Your data export download has started successfully.', 'success');
    } catch (err) {
      setButtonLoading(btn, false, 'Download my data (JSON)', 'Preparing...');
      const msg = err instanceof Error && !/fetch|json|typeerror|syntax/i.test(err.message)
        ? err.message
        : 'Unable to download your data right now. Please try again.';
      setAccountAlert(msg, 'error');
    }
  });

  document.getElementById('zeno-delete-account-btn')?.addEventListener('click', async () => {
    setAccountAlert('');
    const authState = getAuthState();
    if (!authState.serverConfigured) {
      setAccountAlert(
        'Server-side account purge requires the full-stack server deployment. You can sign out or clear your local browser data from Privacy & Cookies settings.',
        'error',
      );
      return;
    }

    const confirmed = window.confirm(
      'Are you sure you want to permanently delete your Zeno account? This will erase all your saved bookmarks, resource submissions, admin records, and remove your account profile from Clerk authentication. This action cannot be undone.',
    );
    if (!confirmed) return;

    const btn = document.getElementById('zeno-delete-account-btn');
    setButtonLoading(btn, true, 'Delete my account', 'Deleting...');
    try {
      const response = await fetch('/api/user/account', {
        method: 'DELETE',
        credentials: 'include',
      });
      let data = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }
      if (!response.ok) {
        if (response.status === 429) {
          throw new Error('Too many requests. Please wait a few minutes before trying again.');
        }
        throw new Error(
          typeof data?.error === 'string' && data.error.length <= 160
            ? data.error
            : 'Unable to delete your account right now.',
        );
      }
      setButtonLoading(btn, false, 'Delete my account', 'Deleting...');
      showToast('Account deleted permanently.', { type: 'success' });
      closeAccountModal();
      window.location.href = '/index.html?accountDeleted=1';
    } catch (err) {
      setButtonLoading(btn, false, 'Delete my account', 'Deleting...');
      const msg = err instanceof Error && !/fetch|json|typeerror|syntax/i.test(err.message)
        ? err.message
        : 'Unable to delete your account right now. Please try again.';
      setAccountAlert(msg, 'error');
    }
  });

  document.getElementById('zeno-password-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    setAccountAlert('');
    const formEl = event.currentTarget;
    clearFieldInvalidStates(formEl);
    const state = getAuthState();
    const requiresCurrent = Boolean(state.user?.passwordEnabled);
    const currentInput = document.getElementById('account-current-password');
    const newInput = document.getElementById('account-new-password');
    const confirmInput = document.getElementById('account-confirm-password');
    const currentPassword = currentInput?.value || '';
    const newPassword = newInput?.value || '';
    const confirmPassword = confirmInput?.value || '';
    const revokeOthers = Boolean(document.getElementById('account-revoke-others')?.checked);
    const submitBtn = document.getElementById('zeno-account-pw-submit');
    const idleLabel = requiresCurrent ? 'Update password' : 'Set password';

    if (requiresCurrent && !currentPassword) {
      setAuthFieldFeedback(currentInput, 'error', 'Enter your current password to verify the change.');
      flashButtonError(submitBtn, 'Enter current password', { formEl });
      currentInput?.focus();
      return;
    }

    const pwCheck = validatePasswordInput(newPassword);
    if (!pwCheck.ok) {
      setAuthFieldFeedback(newInput, 'error', pwCheck.error);
      flashButtonError(submitBtn, 'Fix password & retry', { formEl });
      newInput?.focus();
      return;
    }
    if (newPassword !== confirmPassword) {
      setAuthFieldFeedback(confirmInput, 'error', 'New passwords do not match.');
      flashButtonError(submitBtn, 'Passwords mismatch', { formEl });
      confirmInput?.focus();
      return;
    }

    setButtonLoading(submitBtn, true, idleLabel, 'Saving...');
    const res = await changeAccountPassword({
      currentPassword,
      newPassword,
      revokeOtherSessions: revokeOthers,
    });
    setButtonLoading(submitBtn, false, idleLabel, 'Saving...');

    if (!res.ok) {
      setAuthFieldFeedback(currentInput || newInput, 'error', res.error || 'Unable to update your password.');
      setAccountAlert(res.error || 'Unable to update your password.');
      flashButtonError(submitBtn, 'Update failed — retry', { formEl });
      return;
    }

    const pwForm = document.getElementById('zeno-password-form');
    if (pwForm instanceof HTMLFormElement) pwForm.reset();
    renderPasswordStrength(document.getElementById('zeno-account-strength'), '');
    setAccountAlert('Password updated cleanly.', 'success');
    const nextBox = document.getElementById('zeno-account-security-next');
    if (nextBox) nextBox.hidden = false;
    if (submitBtn && !isReducedMotion()) emitParticles(submitBtn, { count: 10 });
    populateAccountModal(getAuthState());
  });

  return backdrop;
}

function buildSetupNoticeModal() {
  let backdrop = document.getElementById('zeno-clerk-setup-modal');
  if (backdrop) return backdrop;

  const { applicationId } = getAuthState();
  backdrop = document.createElement('div');
  backdrop.id = 'zeno-clerk-setup-modal';
  backdrop.className = 'modal-backdrop auth-modal-backdrop';
  backdrop.setAttribute('aria-hidden', 'true');
  backdrop.innerHTML = `
    <div class="modal-card clerk-setup-card" role="dialog" aria-modal="true" aria-labelledby="clerk-setup-title">
      <div class="auth-modal-top">
        <div class="auth-modal-brand">
          <span class="brand-mark auth-modal-mark" aria-hidden="true">${BRAND_MARK_SVG}</span>
          <div class="auth-modal-brand-text">
            <h2 class="auth-modal-title" id="clerk-setup-title">Connect Clerk to sign in</h2>
            <p class="auth-modal-subtitle">Add your Clerk keys in Settings &rarr; Secrets to enable accounts.</p>
          </div>
        </div>
        <button type="button" class="icon-btn auth-close-btn" data-close-setup-modal aria-label="Close setup notice">
          ${CLOSE_SVG}
        </button>
      </div>

      <div class="auth-modal-body clerk-setup-body">
        <div class="auth-modal-main">
          <p class="body-sm clerk-setup-lead">
            Zeno uses Clerk (<code class="mono">${escapeHtml(applicationId)}</code>). Add these secrets and reload to enable accounts and bookmark sync:
          </p>
          <ol class="clerk-setup-steps">
            <li>
              <strong class="body-sm-strong">Publishable key</strong>
              <span class="caption">Add <code class="mono">VITE_CLERK_PUBLISHABLE_KEY</code> from your Clerk Dashboard API Keys page.</span>
            </li>
            <li>
              <strong class="body-sm-strong">Secret key</strong>
              <span class="caption">Add <code class="mono">CLERK_SECRET_KEY</code> for server-side session verification on saved favorites.</span>
            </li>
          </ol>
          <button type="button" class="btn btn-primary auth-submit-btn" data-close-setup-modal>
            <span>Got it</span>
          </button>
        </div>

        <div class="auth-modal-footer">
          <p class="caption auth-modal-footnote">
            By continuing, you agree to Zeno&apos;s
            <a href="/terms.html" class="auth-legal-link">Terms &amp; Conditions</a>
            and
            <a href="/privacy.html" class="auth-legal-link">Privacy Policy</a>.
          </p>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);

  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop || event.target.closest('[data-close-setup-modal]')) {
      closeSetupNoticeModal();
    }
  });

  return backdrop;
}

function openSetupNoticeModal(triggerEl = null) {
  closeAccountDropdown();
  closeMobileDrawerIfOpen();
  const backdrop = buildSetupNoticeModal();
  lastFocusedEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  openModalWithTransition(backdrop, triggerEl);
  updateBodyScrollLock();

  window.setTimeout(() => {
    backdrop.querySelector('[data-close-setup-modal]')?.focus({ preventScroll: true });
  }, 120);
}

function closeSetupNoticeModal() {
  const backdrop = document.getElementById('zeno-clerk-setup-modal');
  if (!backdrop || !backdrop.classList.contains('is-open')) return;
  backdrop.classList.remove('is-open');
  backdrop.setAttribute('aria-hidden', 'true');
  updateBodyScrollLock();
  if (lastFocusedEl) {
    lastFocusedEl.focus({ preventScroll: true });
    lastFocusedEl = null;
  }
}

async function awaitAuthSessionWithFeedback(triggerEl) {
  if (getAuthState().status !== 'loading') return;
  let feedbackTimer = 0;
  let originalHtml = null;
  if (triggerEl instanceof HTMLElement) {
    triggerEl.setAttribute('aria-busy', 'true');
    if (triggerEl instanceof HTMLButtonElement) {
      triggerEl.disabled = true;
      feedbackTimer = window.setTimeout(() => {
        originalHtml = triggerEl.innerHTML;
        triggerEl.innerHTML = `${SPINNER_ARC_SVG}<span>Opening...</span>`;
      }, 90);
    }
  }
  try {
    await initAuthSession();
  } finally {
    if (feedbackTimer) window.clearTimeout(feedbackTimer);
    if (triggerEl instanceof HTMLElement) {
      triggerEl.removeAttribute('aria-busy');
      if (triggerEl instanceof HTMLButtonElement) {
        triggerEl.disabled = false;
        if (originalHtml !== null) triggerEl.innerHTML = originalHtml;
      }
    }
  }
}

export async function openAuthModal(mode = 'signin', triggerEl = null) {
  closeAccountDropdown();
  closeMobileDrawerIfOpen();
  closeAccountModal();

  await awaitAuthSessionWithFeedback(triggerEl);
  const authState = getAuthState();
  if (authState.status === 'authenticated') {
    openAccountModal('profile', triggerEl);
    return;
  }
  if (authState.status === 'unconfigured') {
    openSetupNoticeModal(triggerEl);
    return;
  }

  const backdrop = buildAuthModal();
  lastFocusedEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  applyAuthView(mode === 'signup' ? 'signup' : 'signin', { animateArc: false });
  openModalWithTransition(backdrop, triggerEl);
  updateBodyScrollLock();
  ensureRateLimitPoller();
}

export function closeAuthModal() {
  const backdrop = document.getElementById('zeno-auth-modal');
  if (!backdrop || !backdrop.classList.contains('is-open')) return;
  if (rateLimitTimerId) {
    window.clearInterval(rateLimitTimerId);
    rateLimitTimerId = 0;
  }
  backdrop.classList.remove('is-open');
  backdrop.setAttribute('aria-hidden', 'true');
  updateBodyScrollLock();
  if (lastFocusedEl) {
    lastFocusedEl.focus({ preventScroll: true });
    lastFocusedEl = null;
  }
}

export async function openAccountModal(tab = 'profile', triggerEl = null) {
  closeAccountDropdown();
  closeMobileDrawerIfOpen();
  closeAuthModal();

  await awaitAuthSessionWithFeedback(triggerEl);
  const authState = getAuthState();
  if (authState.status !== 'authenticated') {
    await openAuthModal('signin', triggerEl);
    return;
  }

  const backdrop = buildAccountModal();
  lastFocusedEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  populateAccountModal(authState);
  switchAccountTab(tab);
  openModalWithTransition(backdrop, triggerEl);
  updateBodyScrollLock();

  window.setTimeout(() => {
    backdrop.querySelector('[data-close-account-modal]')?.focus({ preventScroll: true });
  }, 120);
}

export function closeAccountModal() {
  const backdrop = document.getElementById('zeno-account-modal');
  if (!backdrop || !backdrop.classList.contains('is-open')) return;
  backdrop.classList.remove('is-open');
  backdrop.setAttribute('aria-hidden', 'true');
  updateBodyScrollLock();
  if (lastFocusedEl) {
    lastFocusedEl.focus({ preventScroll: true });
    lastFocusedEl = null;
  }
}

async function handleSignOut() {
  closeAccountDropdown();
  closeAccountModal();
  const result = await signOutAccount();
  if (!result.ok) {
    showToast(result.error || 'Unable to sign out', { type: 'error' });
    return;
  }
  showToast('Signed out cleanly', { type: 'success' });
}

function syncPageAuthUI(authState) {
  const status = authState?.status || 'loading';
  const isAuthed = status === 'authenticated' && Boolean(authState.user);
  const isGuest = status === 'guest' || status === 'unconfigured';

  document.documentElement.setAttribute('data-auth-status', status);

  document.querySelectorAll('[data-auth-guest-only]').forEach((el) => {
    if (el instanceof HTMLElement) {
      el.hidden = !isGuest;
    }
  });

  document.querySelectorAll('[data-auth-user-only]').forEach((el) => {
    if (el instanceof HTMLElement) {
      el.hidden = !isAuthed;
    }
  });

  document.querySelectorAll('[data-open-auth]').forEach((el) => {
    if (el instanceof HTMLElement && !el.closest('#zeno-auth-modal')) {
      el.hidden = isAuthed;
    }
  });

  document.querySelectorAll('[data-auth-callout]').forEach((callout) => {
    const titleEl = callout.querySelector('[data-auth-callout-title]');
    const copyEl = callout.querySelector('[data-auth-callout-copy]');

    if (titleEl instanceof HTMLElement && !titleEl.dataset.guestText) {
      titleEl.dataset.guestText = titleEl.textContent || '';
    }
    if (copyEl instanceof HTMLElement && !copyEl.dataset.guestText) {
      copyEl.dataset.guestText = copyEl.textContent || '';
    }

    if (isAuthed) {
      const firstName = getFirstName(authState.user);
      if (titleEl instanceof HTMLElement) {
        titleEl.textContent = 'Account connected. Bookmarks stay in sync.';
      }
      if (copyEl instanceof HTMLElement) {
        copyEl.textContent = `Signed in as ${firstName}. Utilities stay 100% browser-side, and bookmarks sync automatically.`;
      }
    } else {
      if (titleEl instanceof HTMLElement && titleEl.dataset.guestText) {
        titleEl.textContent = titleEl.dataset.guestText;
      }
      if (copyEl instanceof HTMLElement && copyEl.dataset.guestText) {
        copyEl.textContent = copyEl.dataset.guestText;
      }
    }
  });
}

function renderAuthControls(authState) {
  syncPageAuthUI(authState);

  const slot = document.getElementById('zeno-header-auth-slot');
  if (slot) {
    if (authState.status === 'loading') {
      slot.innerHTML = '<span class="auth-header-skeleton" aria-hidden="true"></span>';
    } else if (authState.status === 'authenticated' && authState.user) {
      const firstName = getFirstName(authState.user);
      const syncLabel = !authState.serverConfigured
        ? 'Local cache active'
        : authState.syncStatus === 'syncing'
          ? 'Syncing bookmarks...'
          : authState.syncStatus === 'error'
            ? 'Local cache active'
            : 'Bookmarks synced';

      slot.innerHTML = `
        <div class="auth-menu-anchor">
          <button
            type="button"
            class="auth-account-btn"
            id="zeno-account-trigger"
            aria-haspopup="menu"
            aria-expanded="false"
            aria-controls="zeno-account-dropdown"
          >
            ${renderAvatarMarkup(authState.user)}
            <span class="auth-account-name">${escapeHtml(firstName)}</span>
            ${CHEVRON_SVG}
          </button>

          <div class="auth-dropdown" id="zeno-account-dropdown" role="menu">
            <div class="auth-dropdown-head">
              <div class="body-sm-strong auth-dropdown-user">${escapeHtml(authState.user.name || firstName)}</div>
              <div class="caption auth-dropdown-email">${escapeHtml(authState.user.email || '')}</div>
              <div class="auth-sync-pill">
                <span class="auth-sync-dot ${authState.syncStatus === 'syncing' ? 'is-syncing' : ''}" aria-hidden="true"></span>
                <span>${escapeHtml(syncLabel)}</span>
              </div>
            </div>
            <div class="auth-dropdown-list">
              <button type="button" class="auth-dropdown-item" role="menuitem" data-open-account="profile">
                Account settings
              </button>
              <button type="button" class="auth-dropdown-item" role="menuitem" data-open-account="security">
                Password &amp; security
              </button>
              <a href="/favorites.html" class="auth-dropdown-item" role="menuitem">
                Saved favorites
              </a>
            </div>
            <div class="auth-dropdown-footer">
              <button type="button" class="auth-dropdown-item auth-signout-text" role="menuitem" data-auth-signout>
                Sign out
              </button>
            </div>
          </div>
        </div>
      `;
    } else {
      slot.innerHTML = `
        <button type="button" class="auth-trigger-btn" data-open-auth="signin">
          ${USER_ICON_SVG}
          <span>Sign in</span>
        </button>
      `;
    }
  }

  const mobileSlot = document.getElementById('zeno-mobile-auth-slot');
  if (mobileSlot) {
    if (authState.status === 'authenticated' && authState.user) {
      const firstName = getFirstName(authState.user);
      mobileSlot.innerHTML = `
        <div class="mobile-auth-card">
          <div class="mobile-auth-identity">
            ${renderAvatarMarkup(authState.user)}
            <div style="min-width:0;">
              <div class="body-sm-strong">${escapeHtml(authState.user.name || firstName)}</div>
              <div class="caption">${escapeHtml(authState.user.email || '')}</div>
            </div>
          </div>
          <div class="mobile-auth-actions">
            <button type="button" class="btn btn-tertiary btn-sm" data-open-account="profile">Account</button>
            <button type="button" class="btn btn-ghost btn-sm auth-signout-text" data-auth-signout>Sign out</button>
          </div>
        </div>
      `;
    } else if (authState.status === 'guest' || authState.status === 'unconfigured') {
      mobileSlot.innerHTML = `
        <div class="mobile-auth-actions">
          <button type="button" class="btn btn-primary btn-sm" data-open-auth="signin">Sign in</button>
          <button type="button" class="btn btn-tertiary btn-sm" data-open-auth="signup">Create account</button>
        </div>
      `;
    } else {
      mobileSlot.innerHTML = '';
    }
  }

  const footerSlot = document.getElementById('zeno-footer-auth-slot');
  if (footerSlot) {
    if (authState.status === 'authenticated' && authState.user) {
      const firstName = getFirstName(authState.user);
      footerSlot.innerHTML = `
        <div class="footer-auth-user">
          ${renderAvatarMarkup(authState.user)}
          <span class="footer-auth-name">${escapeHtml(authState.user.name || firstName)}</span>
        </div>
        <div class="footer-auth-actions">
          <button type="button" class="footer-auth-btn footer-auth-btn-secondary" data-open-account="profile">
            Account settings
          </button>
          <button type="button" class="footer-auth-btn footer-auth-btn-ghost" data-auth-signout>
            Sign out
          </button>
        </div>
      `;
    } else if (authState.status === 'guest' || authState.status === 'unconfigured') {
      footerSlot.innerHTML = `
        <div class="footer-auth-actions">
          <button type="button" class="footer-auth-btn footer-auth-btn-primary" data-open-auth="signin">
            Sign in
          </button>
          <button type="button" class="footer-auth-btn footer-auth-btn-secondary" data-open-auth="signup">
            Create account
          </button>
        </div>
      `;
    } else {
      footerSlot.innerHTML = '';
    }
  }

  if (authState.status === 'authenticated') {
    const accountModal = document.getElementById('zeno-account-modal');
    if (accountModal?.classList.contains('is-open')) {
      populateAccountModal(authState);
    }
  }
}

function handleActiveModalFocusTrap(event) {
  if (event.key !== 'Tab') return;
  const openModal = document.querySelector(
    '#zeno-auth-modal.is-open .modal-card, #zeno-account-modal.is-open .modal-card, #zeno-clerk-setup-modal.is-open .modal-card',
  );
  if (!openModal) return;

  const focusables = Array.from(
    openModal.querySelectorAll(
      'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((el) => el instanceof HTMLElement && el.offsetParent !== null);

  if (!focusables.length) return;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];

  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

export function initAuthUI() {
  if (!document.documentElement.getAttribute('data-auth-status')) {
    document.documentElement.setAttribute('data-auth-status', 'loading');
  }

  const headerActions = document.querySelector('.header-actions');
  if (headerActions && !document.getElementById('zeno-header-auth-slot')) {
    const slot = document.createElement('div');
    slot.id = 'zeno-header-auth-slot';
    slot.className = 'header-auth-slot';
    const mobileToggle = document.getElementById('mobile-menu-toggle');
    if (mobileToggle && mobileToggle.parentElement === headerActions) {
      headerActions.insertBefore(slot, mobileToggle);
    } else {
      headerActions.appendChild(slot);
    }
  }

  const mobileNavList = document.querySelector('.mobile-nav-list');
  if (mobileNavList && !document.getElementById('zeno-mobile-auth-slot')) {
    const mobileSlot = document.createElement('div');
    mobileSlot.id = 'zeno-mobile-auth-slot';
    mobileSlot.className = 'mobile-auth-slot';
    mobileNavList.appendChild(mobileSlot);
  }

  const footerBrandCol = document.querySelector('.site-footer .footer-grid > div:first-child');
  if (footerBrandCol && !document.getElementById('zeno-footer-auth-slot')) {
    const footerSlot = document.createElement('div');
    footerSlot.id = 'zeno-footer-auth-slot';
    footerSlot.className = 'footer-auth-slot';
    footerBrandCol.appendChild(footerSlot);
  }

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const trigger = target.closest('#zeno-account-trigger');
    if (trigger) {
      event.stopPropagation();
      dropdownOpen = !dropdownOpen;
      const menu = document.getElementById('zeno-account-dropdown');
      menu?.classList.toggle('is-open', dropdownOpen);
      trigger.setAttribute('aria-expanded', dropdownOpen ? 'true' : 'false');
      return;
    }

    const openAuthBtn = target.closest('[data-open-auth]');
    if (openAuthBtn) {
      openAuthModal(openAuthBtn.getAttribute('data-open-auth') || 'signin', openAuthBtn);
      return;
    }

    const openAccountBtn = target.closest('[data-open-account]');
    if (openAccountBtn) {
      openAccountModal(openAccountBtn.getAttribute('data-open-account') || 'profile', openAccountBtn);
      return;
    }

    if (target.closest('[data-auth-signout]')) {
      closeMobileDrawerIfOpen();
      handleSignOut();
      return;
    }

    if (dropdownOpen && !target.closest('.auth-menu-anchor')) {
      closeAccountDropdown();
    }
  });

  document.addEventListener('keydown', (event) => {
    handleActiveModalFocusTrap(event);
    if (event.key !== 'Escape') return;
    if (dropdownOpen) closeAccountDropdown();
    closeAuthModal();
    closeAccountModal();
    closeSetupNoticeModal();
  });

  subscribeAuth((nextState) => {
    if (previousStatus === 'guest' && nextState.status === 'authenticated' && nextState.user) {
      showToast(`Signed in as ${getFirstName(nextState.user)}`, { type: 'success' });
    }
    previousStatus = nextState.status;
    renderAuthControls(nextState);
  });

  initAuthSession().then((resolved) => {
    const params = new URLSearchParams(window.location.search);
    const requestedAuth = params.get('auth');
    if ((requestedAuth === 'signin' || requestedAuth === 'signup') && resolved?.status !== 'authenticated') {
      openAuthModal(requestedAuth);
      params.delete('auth');
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState(null, '', nextUrl);
    }
  });
}
