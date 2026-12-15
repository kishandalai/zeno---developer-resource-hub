import { getFavorites, setFavoritesFromSync } from './favorites.js';
import { safeJsonParse } from './resources.js';

let clerkSdkModule = null;
async function loadClerkSdk() {
  if (!clerkSdkModule) {
    clerkSdkModule = await import('@clerk/clerk-js');
  }
  return clerkSdkModule;
}

function isClerkApiError(err) {
  if (!err || typeof err !== 'object') return false;
  if (typeof clerkSdkModule?.isClerkAPIResponseError === 'function') {
    try {
      if (clerkSdkModule.isClerkAPIResponseError(err)) return true;
    } catch {
      // Fall through to structural check
    }
  }
  return Boolean(err.clerkError === true && Array.isArray(err.errors));
}

const DEFAULT_CLERK_APP_ID = 'app_3NNddAcQZPwNNWLXVv0g21NxQ5D';

const state = {
  status: 'loading', // 'loading' | 'authenticated' | 'guest' | 'unconfigured'
  user: null,
  session: null,
  role: { isAdmin: false, canClaimAdmin: false, email: '' },
  syncStatus: 'idle', // 'idle' | 'syncing' | 'synced' | 'error'
  configured: false,
  serverConfigured: false,
  applicationId: DEFAULT_CLERK_APP_ID,
};

const listeners = new Set();
let clerkInstance = null;
let syncTimer = null;
let initialized = false;
let lastSyncedUserId = null;
let initPromise = null;

let pendingSignIn = null;
let pendingSignUp = null;
let pendingResetSignIn = null;

export function getAuthState() {
  return { ...state };
}

export function subscribeAuth(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  listener(getAuthState());
  return () => listeners.delete(listener);
}

function notifyAuthState() {
  const snapshot = getAuthState();
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch {
      // Ignore individual subscriber failures
    }
  });
  window.dispatchEvent(new CustomEvent('zeno:auth-changed', { detail: snapshot }));
}

function setAuthState(patch) {
  Object.assign(state, patch);
  notifyAuthState();
}

export function getPasswordPolicy() {
  const ps = clerkInstance?.environment?.userSettings?.passwordSettings;
  const minLength = Number(ps?.minLength) > 0 ? Number(ps.minLength) : 8;
  const maxLength = Number(ps?.maxLength) > 0 ? Number(ps.maxLength) : 128;
  return {
    minLength,
    maxLength,
    requireUppercase: Boolean(ps?.requireUppercase),
    requireLowercase: Boolean(ps?.requireLowercase),
    requireNumbers: Boolean(ps?.requireNumbers),
    requireSpecialChar: Boolean(ps?.requireSpecialChar),
  };
}

export function validatePasswordInput(password) {
  const value = String(password || '');
  const policy = getPasswordPolicy();

  if (!value) {
    return {
      ok: false,
      score: 0,
      label: `Use at least ${policy.minLength} characters`,
      error: `Password must be at least ${policy.minLength} characters.`,
    };
  }

  let points = 0;
  if (value.length >= policy.minLength) points += 1;
  if (value.length >= Math.max(policy.minLength + 3, 12)) points += 1;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) points += 1;
  if (/\d/.test(value) || /[^a-zA-Z0-9]/.test(value)) points += 1;

  if (value.length < policy.minLength) {
    return {
      ok: false,
      score: 1,
      label: `Too short (min ${policy.minLength} characters)`,
      error: `Password must be at least ${policy.minLength} characters long.`,
    };
  }

  if (policy.requireUppercase && !/[A-Z]/.test(value)) {
    return { ok: false, score: 1, label: 'Add an uppercase letter', error: 'Password must include an uppercase letter.' };
  }
  if (policy.requireLowercase && !/[a-z]/.test(value)) {
    return { ok: false, score: 1, label: 'Add a lowercase letter', error: 'Password must include a lowercase letter.' };
  }
  if (policy.requireNumbers && !/\d/.test(value)) {
    return { ok: false, score: 1, label: 'Add a number', error: 'Password must include a number.' };
  }
  if (policy.requireSpecialChar && !/[^a-zA-Z0-9]/.test(value)) {
    return { ok: false, score: 1, label: 'Add a special character', error: 'Password must include a special character.' };
  }

  if (points <= 2) return { ok: true, score: 1, label: 'Fair password', error: '' };
  if (points === 3) return { ok: true, score: 2, label: 'Good password', error: '' };
  return { ok: true, score: 3, label: 'Strong password', error: '' };
}

const RATE_LIMIT_STORAGE_PREFIX = 'zeno_auth_rl_';

const RATE_LIMIT_RULES = {
  signin: { maxAttempts: 5, windowMs: 120_000, cooldownMs: 30_000 },
  reset_request: { maxAttempts: 3, windowMs: 180_000, cooldownMs: 45_000 },
  resend_code: { maxAttempts: 1, windowMs: 30_000, cooldownMs: 30_000, escalate: true },
};

function readRateLimitBucket(bucketKey) {
  try {
    const raw = window.sessionStorage.getItem(`${RATE_LIMIT_STORAGE_PREFIX}${bucketKey}`);
    if (!raw) return { attempts: [], blockedUntil: 0, strikes: 0 };
    const parsed = JSON.parse(raw);
    return {
      attempts: Array.isArray(parsed.attempts) ? parsed.attempts.filter((n) => Number.isFinite(n)) : [],
      blockedUntil: Number(parsed.blockedUntil) || 0,
      strikes: Number(parsed.strikes) || 0,
    };
  } catch {
    return { attempts: [], blockedUntil: 0, strikes: 0 };
  }
}

function writeRateLimitBucket(bucketKey, entry) {
  try {
    window.sessionStorage.setItem(`${RATE_LIMIT_STORAGE_PREFIX}${bucketKey}`, JSON.stringify(entry));
  } catch {
    // Ignore storage unavailability
  }
}

export function clearRateLimitCooldown(bucketKey) {
  try {
    window.sessionStorage.removeItem(`${RATE_LIMIT_STORAGE_PREFIX}${bucketKey}`);
  } catch {
    // Ignore
  }
}

export function getRateLimitCooldown(bucketKey) {
  const entry = readRateLimitBucket(bucketKey);
  const now = Date.now();
  if (entry.blockedUntil > now) {
    return Math.ceil((entry.blockedUntil - now) / 1000);
  }
  return 0;
}

function setRateLimitBlock(bucketKey, durationMs) {
  const entry = readRateLimitBucket(bucketKey);
  const now = Date.now();
  entry.blockedUntil = Math.max(entry.blockedUntil || 0, now + durationMs);
  writeRateLimitBucket(bucketKey, entry);
  return Math.ceil((entry.blockedUntil - now) / 1000);
}

function recordRateLimitAttempt(bucketKey) {
  const rule = RATE_LIMIT_RULES[bucketKey];
  if (!rule) return 0;
  const now = Date.now();
  const entry = readRateLimitBucket(bucketKey);
  entry.attempts = entry.attempts.filter((t) => now - t < rule.windowMs);
  entry.attempts.push(now);

  if (entry.attempts.length >= rule.maxAttempts) {
    const multiplier = rule.escalate ? Math.min(2, 1 + entry.strikes * 0.5) : 1;
    const durationMs = Math.round(rule.cooldownMs * multiplier);
    entry.blockedUntil = now + durationMs;
    entry.strikes = (entry.strikes || 0) + 1;
    entry.attempts = [];
    writeRateLimitBucket(bucketKey, entry);
    return Math.ceil(durationMs / 1000);
  }

  writeRateLimitBucket(bucketKey, entry);
  return 0;
}

function isRateLimitError(err) {
  if (!err) return false;
  if (err.status === 429) return true;
  if (isClerkApiError(err) && Array.isArray(err.errors)) {
    return err.errors.some((e) => String(e.code || '').toLowerCase() === 'too_many_requests');
  }
  return false;
}

function mapClerkError(err, fallback = 'Something went wrong. Please try again.') {
  if (!err) return fallback;

  if (isClerkApiError(err) && Array.isArray(err.errors) && err.errors.length > 0) {
    const first = err.errors[0];
    const code = String(first.code || '').toLowerCase();
    const msg = String(first.longMessage || first.message || '').trim();

    if (code === 'form_password_incorrect') {
      return 'Incorrect email or password. Check your details and try again.';
    }
    if (code === 'form_identifier_not_found') {
      return 'No account found with that email address.';
    }
    if (code === 'form_identifier_exists') {
      return 'An account with this email already exists. Try signing in instead.';
    }
    if (code === 'form_password_pwned') {
      return 'This password was found in an online data breach. Please choose a different password.';
    }
    if (code === 'form_code_incorrect') {
      return 'That verification code is incorrect. Please check and try again.';
    }
    if (code === 'verification_expired' || code === 'verification_failed') {
      return 'That verification code expired or failed. Request a fresh code.';
    }
    if (code === 'session_exists') {
      return 'You are already signed in.';
    }
    if (code === 'too_many_requests') {
      return 'Too many attempts. Please pause briefly and try again.';
    }
    return msg || fallback;
  }

  const rawMessage = String(err?.message || '').trim();
  return rawMessage || fallback;
}

function splitFullName(name) {
  const clean = String(name || '').trim().replace(/\s+/g, ' ');
  if (!clean) return { firstName: '', lastName: '' };
  const idx = clean.indexOf(' ');
  if (idx === -1) return { firstName: clean.slice(0, 60), lastName: '' };
  return {
    firstName: clean.slice(0, idx).slice(0, 60),
    lastName: clean.slice(idx + 1).trim().slice(0, 60),
  };
}

function normalizeClerkUser(clerkUser) {
  if (!clerkUser) return null;
  const email =
    clerkUser.primaryEmailAddress?.emailAddress ||
    clerkUser.emailAddresses?.[0]?.emailAddress ||
    '';
  const fullName =
    clerkUser.fullName ||
    [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(' ').trim() ||
    clerkUser.username ||
    (email ? email.split('@')[0] : 'Account');

  return {
    id: clerkUser.id,
    name: fullName,
    firstName: clerkUser.firstName || '',
    lastName: clerkUser.lastName || '',
    email,
    imageUrl: clerkUser.imageUrl || '',
    hasImage: Boolean(clerkUser.hasImage),
    passwordEnabled: Boolean(clerkUser.passwordEnabled),
    createdAt: clerkUser.createdAt || null,
  };
}

async function getBearerHeaders() {
  const headers = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (clerkInstance?.session) {
    try {
      const token = await clerkInstance.session.getToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // Fall back to cookie auth if available
    }
  }
  return headers;
}

async function mergeAndSyncFavoritesOnSignIn() {
  if (state.status !== 'authenticated' || !state.serverConfigured) return;
  setAuthState({ syncStatus: 'syncing' });
  try {
    const localItems = getFavorites();
    const headers = await getBearerHeaders();
    const res = await fetch('/api/favorites/merge', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({ items: localItems }),
    });
    if (!res.ok) {
      setAuthState({ syncStatus: 'error' });
      return;
    }
    const data = await res.json();
    if (Array.isArray(data.items)) {
      setFavoritesFromSync(data.items);
    }
    setAuthState({ syncStatus: 'synced' });
  } catch {
    setAuthState({ syncStatus: 'error' });
  }
}

export function queueFavoritesCloudSync(items) {
  if (state.status !== 'authenticated' || !state.serverConfigured) return;
  if (syncTimer) window.clearTimeout(syncTimer);
  setAuthState({ syncStatus: 'syncing' });

  syncTimer = window.setTimeout(async () => {
    syncTimer = null;
    if (state.status !== 'authenticated' || !state.serverConfigured) return;
    try {
      const headers = await getBearerHeaders();
      const res = await fetch('/api/favorites', {
        method: 'PUT',
        credentials: 'include',
        headers,
        body: JSON.stringify({ items: Array.isArray(items) ? items : getFavorites() }),
      });
      setAuthState({ syncStatus: res.ok ? 'synced' : 'error' });
    } catch {
      setAuthState({ syncStatus: 'error' });
    }
  }, 450);
}

async function resolveClerkConfig() {
  const envKey = String(import.meta.env?.VITE_CLERK_PUBLISHABLE_KEY || '').trim();
  const metaPk = String(document.querySelector('meta[name="zeno-clerk-pk"]')?.getAttribute('content') || '').trim();
  const metaServerAuth =
    document.querySelector('meta[name="zeno-server-auth"]')?.getAttribute('content') === '1';

  return {
    publishableKey: metaPk || envKey,
    serverConfigured: metaServerAuth || Boolean(metaPk && envKey),
    applicationId: DEFAULT_CLERK_APP_ID,
  };
}

export function getInitialCaptchaSeed() {
  try {
    const raw = document.querySelector('meta[name="zeno-captcha-seed"]')?.getAttribute('content');
    if (!raw) return null;
    const parsed = safeJsonParse(raw);
    if (parsed && typeof parsed === 'object' && typeof parsed.token === 'string' && parsed.prompt) {
      return parsed;
    }
  } catch {
    // Ignore malformed seed
  }
  return null;
}

export async function fetchMyAccountRole() {
  if (state.status !== 'authenticated' || !state.serverConfigured) {
    return { isAdmin: false, canClaimAdmin: false, email: '' };
  }
  try {
    const headers = await getBearerHeaders();
    const res = await fetch('/api/me', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers,
    });
    if (!res.ok) return state.role;
    const data = await res.json();
    const nextRole = {
      isAdmin: Boolean(data.isAdmin),
      canClaimAdmin: Boolean(data.canClaimAdmin),
      email: String(data.email || ''),
    };
    setAuthState({ role: nextRole });
    return nextRole;
  } catch {
    return state.role;
  }
}

export async function claimAdminRole() {
  try {
    const headers = await getBearerHeaders();
    const res = await fetch('/api/admin/claim', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: data.error || 'Unable to claim admin role.' };
    }
    await fetchMyAccountRole();
    return { ok: true, isAdmin: Boolean(data.isAdmin) };
  } catch {
    return { ok: false, error: 'Network error while claiming admin access.' };
  }
}

export async function fetchFreshCaptchaChallenge() {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/captcha/challenge', {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
    headers,
  });
  if (!res.ok) {
    throw new Error('Unable to load human verification challenge.');
  }
  return res.json();
}

export async function importFavoritesUpload(file) {
  if (state.status !== 'authenticated' || !state.serverConfigured) {
    return { ok: false, localOnly: true };
  }
  try {
    const headers = await getBearerHeaders();
    delete headers['Content-Type'];
    const rawBuffer = await file.arrayBuffer();
    const res = await fetch('/api/favorites/import', {
      method: 'POST',
      credentials: 'include',
      headers: {
        ...headers,
        'Content-Type': file.type || 'application/json',
        'X-File-Name': encodeURIComponent(file.name || 'zeno-favorites.json'),
        'X-File-Mime': file.type || 'application/json',
      },
      body: rawBuffer,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: data.error || 'Upload rejected by server security check.' };
    }
    if (Array.isArray(data.items)) {
      setFavoritesFromSync(data.items);
    }
    return { ok: true, importedCount: Number(data.importedCount) || 0, items: data.items || [] };
  } catch {
    return { ok: false, error: 'Unable to upload backup right now.' };
  }
}

export async function submitResourceToServer(payload) {
  try {
    const headers = await getBearerHeaders();
    const res = await fetch('/api/submissions', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: data.error || 'Unable to submit resource.' };
    }
    return { ok: true, item: data.item };
  } catch {
    return { ok: false, error: 'Network error while submitting resource.' };
  }
}

export async function fetchMySubmissions() {
  if (state.status !== 'authenticated' || !state.serverConfigured) {
    return { ok: true, items: [] };
  }
  try {
    const headers = await getBearerHeaders();
    const res = await fetch('/api/submissions', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, items: [], error: data.error || 'Unable to load submissions.' };
    return { ok: true, items: Array.isArray(data.items) ? data.items : [] };
  } catch {
    return { ok: false, items: [], error: 'Unable to load submissions.' };
  }
}

export async function deleteMySubmission(id) {
  try {
    const headers = await getBearerHeaders();
    const res = await fetch(`/api/submissions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data.error || 'Unable to delete submission.' };
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to delete submission.' };
  }
}

export async function fetchAdminSubmissions() {
  try {
    const headers = await getBearerHeaders();
    const res = await fetch('/api/admin/submissions', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, items: [], error: data.error || 'Admin access required.' };
    return { ok: true, items: Array.isArray(data.items) ? data.items : [] };
  } catch {
    return { ok: false, items: [], error: 'Unable to load moderation queue.' };
  }
}

export async function reviewAdminSubmission(id, status) {
  try {
    const headers = await getBearerHeaders();
    const res = await fetch(`/api/admin/submissions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      credentials: 'include',
      headers,
      body: JSON.stringify({ status }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data.error || 'Unable to update submission status.' };
    return { ok: true, item: data.item };
  } catch {
    return { ok: false, error: 'Unable to update submission status.' };
  }
}

export async function deleteAdminSubmission(id) {
  try {
    const headers = await getBearerHeaders();
    const res = await fetch(`/api/admin/submissions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data.error || 'Unable to delete submission.' };
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to delete submission.' };
  }
}

export async function fetchAdminAuditLogs() {
  try {
    const headers = await getBearerHeaders();
    const res = await fetch('/api/admin/audit-logs', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, logs: [], error: data.error || 'Admin access required.' };
    return { ok: true, logs: Array.isArray(data.logs) ? data.logs : [] };
  } catch {
    return { ok: false, logs: [], error: 'Unable to load audit logs.' };
  }
}

function applyClerkSnapshot(clerkUser, clerkSession) {
  const resolvedSession = clerkSession || null;
  const resolvedUser = clerkUser || resolvedSession?.user || null;
  if (resolvedUser && resolvedSession) {
    const normalized = normalizeClerkUser(resolvedUser);
    const shouldMerge = lastSyncedUserId !== normalized.id;
    lastSyncedUserId = normalized.id;

    setAuthState({
      status: 'authenticated',
      user: normalized,
      session: { id: resolvedSession.id },
      syncStatus: state.serverConfigured ? state.syncStatus : 'idle',
    });

    if (shouldMerge) {
      mergeAndSyncFavoritesOnSignIn();
      fetchMyAccountRole();
    }
    return;
  }

  lastSyncedUserId = null;
  setAuthState({
    status: 'guest',
    user: null,
    session: null,
    role: { isAdmin: false, canClaimAdmin: false, email: '' },
    syncStatus: 'idle',
  });
}

export async function initAuthSession() {
  if (initPromise) return initPromise;
  initialized = true;

  window.addEventListener('zeno:favorites-local-mutation', (event) => {
    const items = event instanceof CustomEvent ? event.detail : getFavorites();
    queueFavoritesCloudSync(items);
  });

  initPromise = (async () => {
    const { publishableKey, serverConfigured, applicationId } = await resolveClerkConfig();
    if (!publishableKey) {
      setAuthState({
        status: 'unconfigured',
        user: null,
        session: null,
        syncStatus: 'idle',
        configured: false,
        serverConfigured: false,
        applicationId,
      });
      return getAuthState();
    }

    try {
      const { Clerk } = await loadClerkSdk();
      const clerk = new Clerk(publishableKey);
      await clerk.load({ telemetry: false });

      clerkInstance = clerk;
      state.configured = true;
      state.serverConfigured = serverConfigured;
      state.applicationId = applicationId;

      applyClerkSnapshot(clerk.user, clerk.session);

      clerk.addListener(({ user, session }) => {
        applyClerkSnapshot(user, session);
      });

      return getAuthState();
    } catch (err) {
      if (import.meta.env?.DEV) {
        console.error('Unable to initialize Clerk authentication:', err);
      }
      setAuthState({
        status: 'unconfigured',
        user: null,
        session: null,
        role: { isAdmin: false, canClaimAdmin: false, email: '' },
        syncStatus: 'idle',
        configured: false,
        serverConfigured,
        applicationId,
      });
      return getAuthState();
    }
  })();

  return initPromise;
}

async function ensureClerkReady() {
  if (!clerkInstance) {
    await initAuthSession();
  }
  return clerkInstance;
}

export async function signInWithPassword({ email, password }) {
  const remaining = getRateLimitCooldown('signin');
  if (remaining > 0) {
    return {
      ok: false,
      rateLimited: true,
      retryAfterSeconds: remaining,
      error: `Too many sign-in attempts. Wait ${remaining}s or use email code / password reset.`,
    };
  }

  const clerk = await ensureClerkReady();
  if (!clerk) {
    return { ok: false, unconfigured: true, error: 'Authentication is not configured yet.' };
  }

  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPassword = String(password || '');

  try {
    pendingSignIn = null;
    let attempt = await clerk.client.signIn.create({
      strategy: 'password',
      identifier: cleanEmail,
      password: cleanPassword,
    });

    if (attempt.status === 'needs_first_factor') {
      const passwordFactor = attempt.supportedFirstFactors?.find((f) => f.strategy === 'password');
      if (passwordFactor) {
        attempt = await attempt.attemptFirstFactor({
          strategy: 'password',
          password: cleanPassword,
        });
      } else {
        const emailCodeFactor = attempt.supportedFirstFactors?.find((f) => f.strategy === 'email_code');
        if (emailCodeFactor) {
          attempt = await attempt.prepareFirstFactor({
            strategy: 'email_code',
            emailAddressId: emailCodeFactor.emailAddressId,
          });
          pendingSignIn = attempt;
          clearRateLimitCooldown('signin');
          return {
            ok: true,
            status: 'needs_verification',
            verificationType: 'signin_first_factor',
            email: cleanEmail,
            info: 'This account uses a one-time sign-in code. Enter the 6-digit code sent to your email.',
          };
        }
      }
    }

    if (attempt.status === 'needs_second_factor' || attempt.status === 'needs_client_trust') {
      const emailSecondFactor = attempt.supportedSecondFactors?.find((f) => f.strategy === 'email_code');
      if (emailSecondFactor) {
        attempt = await attempt.prepareSecondFactor({
          strategy: 'email_code',
          emailAddressId: emailSecondFactor.emailAddressId,
        });
        pendingSignIn = attempt;
        clearRateLimitCooldown('signin');
        return {
          ok: true,
          status: 'needs_verification',
          verificationType: 'signin_second_factor',
          email: cleanEmail,
          info: 'Enter the 6-digit security verification code sent to your email.',
        };
      }
      return {
        ok: false,
        error: 'Additional verification is required on this account.',
      };
    }

    if (attempt.status === 'complete' && attempt.createdSessionId) {
      clearRateLimitCooldown('signin');
      await clerk.setActive({ session: attempt.createdSessionId });
      applyClerkSnapshot(clerk.user, clerk.session);
      return { ok: true, status: 'complete', user: normalizeClerkUser(clerk.user) };
    }

    return { ok: false, error: 'Unable to complete sign-in. Please try again.' };
  } catch (err) {
    if (isRateLimitError(err)) {
      const blocked = setRateLimitBlock('signin', 30_000);
      return {
        ok: false,
        rateLimited: true,
        retryAfterSeconds: blocked,
        error: `Too many sign-in attempts. Try again in ${blocked}s.`,
      };
    }
    const triggeredCooldown = recordRateLimitAttempt('signin');
    if (triggeredCooldown > 0) {
      return {
        ok: false,
        rateLimited: true,
        retryAfterSeconds: triggeredCooldown,
        error: `Multiple failed attempts detected. Try again in ${triggeredCooldown}s or reset your password.`,
      };
    }
    return { ok: false, error: mapClerkError(err, 'Unable to sign in.') };
  }
}

export async function signInWithEmailCode({ email }) {
  const remaining = getRateLimitCooldown('resend_code');
  if (remaining > 0) {
    return {
      ok: false,
      rateLimited: true,
      retryAfterSeconds: remaining,
      error: `Please wait ${remaining}s before requesting another code.`,
    };
  }

  const clerk = await ensureClerkReady();
  if (!clerk) {
    return { ok: false, unconfigured: true, error: 'Authentication is not configured yet.' };
  }

  const cleanEmail = String(email || '').trim().toLowerCase();
  try {
    pendingSignIn = null;
    const attempt = await clerk.client.signIn.create({ identifier: cleanEmail });
    const emailCodeFactor = attempt.supportedFirstFactors?.find((f) => f.strategy === 'email_code');
    if (!emailCodeFactor) {
      return {
        ok: false,
        error: 'Email code sign-in is not available for this account. Please use your password.',
      };
    }
    pendingSignIn = await attempt.prepareFirstFactor({
      strategy: 'email_code',
      emailAddressId: emailCodeFactor.emailAddressId,
    });
    const cooldown = recordRateLimitAttempt('resend_code');
    return {
      ok: true,
      status: 'needs_verification',
      verificationType: 'signin_first_factor',
      email: cleanEmail,
      cooldownSeconds: cooldown || 30,
      info: `We sent a 6-digit one-time sign-in code to ${cleanEmail}.`,
    };
  } catch (err) {
    if (isRateLimitError(err)) {
      const blocked = setRateLimitBlock('resend_code', 45_000);
      return {
        ok: false,
        rateLimited: true,
        retryAfterSeconds: blocked,
        error: `Too many code requests. Wait ${blocked}s and try again.`,
      };
    }
    return { ok: false, error: mapClerkError(err, 'Unable to send sign-in code.') };
  }
}

export async function verifySignInCode({ code, verificationType }) {
  const clerk = await ensureClerkReady();
  if (!clerk || !pendingSignIn) {
    return { ok: false, error: 'Verification session expired. Please sign in again.' };
  }

  const cleanCode = String(code || '').trim();
  try {
    const attempt =
      verificationType === 'signin_first_factor'
        ? await pendingSignIn.attemptFirstFactor({ strategy: 'email_code', code: cleanCode })
        : await pendingSignIn.attemptSecondFactor({ strategy: 'email_code', code: cleanCode });

    pendingSignIn = attempt;

    if (attempt.status === 'complete' && attempt.createdSessionId) {
      pendingSignIn = null;
      clearRateLimitCooldown('signin');
      clearRateLimitCooldown('resend_code');
      await clerk.setActive({ session: attempt.createdSessionId });
      applyClerkSnapshot(clerk.user, clerk.session);
      return { ok: true, user: normalizeClerkUser(clerk.user) };
    }

    return { ok: false, error: 'Unable to verify that code. Please try again.' };
  } catch (err) {
    return { ok: false, error: mapClerkError(err, 'Invalid verification code.') };
  }
}

export async function resendSignInCode(verificationType) {
  const remaining = getRateLimitCooldown('resend_code');
  if (remaining > 0) {
    return {
      ok: false,
      rateLimited: true,
      retryAfterSeconds: remaining,
      error: `Please wait ${remaining}s before resending.`,
    };
  }
  if (!pendingSignIn) {
    return { ok: false, error: 'No active verification session.' };
  }
  try {
    if (verificationType === 'signin_first_factor') {
      const factor = pendingSignIn.supportedFirstFactors?.find((f) => f.strategy === 'email_code');
      if (!factor) return { ok: false, error: 'Email verification is unavailable.' };
      pendingSignIn = await pendingSignIn.prepareFirstFactor({
        strategy: 'email_code',
        emailAddressId: factor.emailAddressId,
      });
    } else {
      const factor = pendingSignIn.supportedSecondFactors?.find((f) => f.strategy === 'email_code');
      if (!factor) return { ok: false, error: 'Email verification is unavailable.' };
      pendingSignIn = await pendingSignIn.prepareSecondFactor({
        strategy: 'email_code',
        emailAddressId: factor.emailAddressId,
      });
    }
    const cooldownSeconds = recordRateLimitAttempt('resend_code');
    return { ok: true, cooldownSeconds: cooldownSeconds || 30 };
  } catch (err) {
    if (isRateLimitError(err)) {
      const blocked = setRateLimitBlock('resend_code', 45_000);
      return { ok: false, rateLimited: true, retryAfterSeconds: blocked, error: `Please wait ${blocked}s before resending.` };
    }
    return { ok: false, error: mapClerkError(err, 'Unable to resend code.') };
  }
}

export async function signUpWithPassword({ name, email, password }) {
  const clerk = await ensureClerkReady();
  if (!clerk) {
    return { ok: false, unconfigured: true, error: 'Authentication is not configured yet.' };
  }

  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPassword = String(password || '');
  const { firstName, lastName } = splitFullName(name);

  try {
    pendingSignUp = null;
    const attempt = await clerk.client.signUp.create({
      ...(firstName ? { firstName } : {}),
      ...(lastName ? { lastName } : {}),
      emailAddress: cleanEmail,
      password: cleanPassword,
    });

    if (attempt.status === 'complete' && attempt.createdSessionId) {
      await clerk.setActive({ session: attempt.createdSessionId });
      applyClerkSnapshot(clerk.user, clerk.session);
      return { ok: true, status: 'complete', user: normalizeClerkUser(clerk.user) };
    }

    if (attempt.unverifiedFields?.includes('email_address') || attempt.status === 'missing_requirements') {
      if (attempt.unverifiedFields?.includes('email_address')) {
        const prepared = await attempt.prepareEmailAddressVerification({ strategy: 'email_code' });
        pendingSignUp = prepared;
        const cooldownSeconds = recordRateLimitAttempt('resend_code');
        return {
          ok: true,
          status: 'needs_verification',
          email: cleanEmail,
          cooldownSeconds: cooldownSeconds || 30,
        };
      }
      if (attempt.missingFields?.length) {
        return {
          ok: false,
          error: `Please provide: ${attempt.missingFields.join(', ').replace(/_/g, ' ')}.`,
        };
      }
    }

    return { ok: false, error: 'Unable to finish creating your account.' };
  } catch (err) {
    if (isRateLimitError(err)) {
      const blocked = setRateLimitBlock('signin', 30_000);
      return { ok: false, rateLimited: true, retryAfterSeconds: blocked, error: `Too many requests. Wait ${blocked}s.` };
    }
    return { ok: false, error: mapClerkError(err, 'Unable to create your account.') };
  }
}

export async function verifySignUpEmailCode({ code }) {
  const clerk = await ensureClerkReady();
  if (!clerk || !pendingSignUp) {
    return { ok: false, error: 'Sign-up session expired. Please submit your details again.' };
  }

  const cleanCode = String(code || '').trim();
  try {
    const res = await pendingSignUp.attemptEmailAddressVerification({ code: cleanCode });
    pendingSignUp = res;

    if (res.status === 'complete' && res.createdSessionId) {
      pendingSignUp = null;
      clearRateLimitCooldown('resend_code');
      await clerk.setActive({ session: res.createdSessionId });
      applyClerkSnapshot(clerk.user, clerk.session);
      return { ok: true, user: normalizeClerkUser(clerk.user) };
    }

    return { ok: false, error: 'Verification incomplete. Please check the code and try again.' };
  } catch (err) {
    return { ok: false, error: mapClerkError(err, 'Invalid verification code.') };
  }
}

export async function resendSignUpEmailCode() {
  const remaining = getRateLimitCooldown('resend_code');
  if (remaining > 0) {
    return {
      ok: false,
      rateLimited: true,
      retryAfterSeconds: remaining,
      error: `Please wait ${remaining}s before resending.`,
    };
  }
  if (!pendingSignUp) {
    return { ok: false, error: 'No pending sign-up verification found.' };
  }
  try {
    pendingSignUp = await pendingSignUp.prepareEmailAddressVerification({ strategy: 'email_code' });
    const cooldownSeconds = recordRateLimitAttempt('resend_code');
    return { ok: true, cooldownSeconds: cooldownSeconds || 30 };
  } catch (err) {
    if (isRateLimitError(err)) {
      const blocked = setRateLimitBlock('resend_code', 45_000);
      return { ok: false, rateLimited: true, retryAfterSeconds: blocked, error: `Please wait ${blocked}s before resending.` };
    }
    return { ok: false, error: mapClerkError(err, 'Unable to resend verification code.') };
  }
}

export async function requestPasswordReset({ email }) {
  const remaining = getRateLimitCooldown('reset_request');
  if (remaining > 0) {
    return {
      ok: false,
      rateLimited: true,
      retryAfterSeconds: remaining,
      error: `Too many reset requests. Please wait ${remaining}s before requesting another code.`,
    };
  }

  const clerk = await ensureClerkReady();
  if (!clerk) {
    return { ok: false, unconfigured: true, error: 'Authentication is not configured yet.' };
  }

  const cleanEmail = String(email || '').trim().toLowerCase();
  try {
    pendingResetSignIn = null;
    const attempt = await clerk.client.signIn.create({
      strategy: 'reset_password_email_code',
      identifier: cleanEmail,
    });
    pendingResetSignIn = attempt;
    recordRateLimitAttempt('reset_request');
    const resendCooldown = recordRateLimitAttempt('resend_code');
    return { ok: true, email: cleanEmail, cooldownSeconds: resendCooldown || 30 };
  } catch (err) {
    if (isRateLimitError(err)) {
      const blocked = setRateLimitBlock('reset_request', 45_000);
      return {
        ok: false,
        rateLimited: true,
        retryAfterSeconds: blocked,
        error: `Too many reset requests. Try again in ${blocked}s.`,
      };
    }
    return { ok: false, error: mapClerkError(err, 'Unable to send password reset code.') };
  }
}

export async function completePasswordReset({ code, newPassword }) {
  const clerk = await ensureClerkReady();
  if (!clerk || !pendingResetSignIn) {
    return { ok: false, error: 'Reset session expired. Request a new code.' };
  }

  const cleanCode = String(code || '').trim();
  const cleanPassword = String(newPassword || '');

  try {
    let res = await pendingResetSignIn.attemptFirstFactor({
      strategy: 'reset_password_email_code',
      code: cleanCode,
      password: cleanPassword,
    });

    if (res.status === 'needs_new_password') {
      res = await res.resetPassword({
        password: cleanPassword,
        signOutOfOtherSessions: true,
      });
    }

    pendingResetSignIn = res;

    if (res.status === 'complete' && res.createdSessionId) {
      pendingResetSignIn = null;
      clearRateLimitCooldown('reset_request');
      clearRateLimitCooldown('resend_code');
      clearRateLimitCooldown('signin');
      await clerk.setActive({ session: res.createdSessionId });
      applyClerkSnapshot(clerk.user, clerk.session);
      return { ok: true, user: normalizeClerkUser(clerk.user) };
    }

    return { ok: false, error: 'Could not complete password reset. Please try again.' };
  } catch (err) {
    return { ok: false, error: mapClerkError(err, 'Unable to reset your password.') };
  }
}

export async function resendPasswordResetCode(email) {
  const remaining = getRateLimitCooldown('resend_code');
  if (remaining > 0) {
    return {
      ok: false,
      rateLimited: true,
      retryAfterSeconds: remaining,
      error: `Please wait ${remaining}s before resending.`,
    };
  }
  return requestPasswordReset({ email });
}

export async function signOutAccount() {
  if (syncTimer) {
    window.clearTimeout(syncTimer);
    syncTimer = null;
  }
  pendingSignIn = null;
  pendingSignUp = null;
  pendingResetSignIn = null;

  if (!clerkInstance) {
    return { ok: false, error: 'Authentication is not active.' };
  }
  try {
    await clerkInstance.signOut();
    lastSyncedUserId = null;
    setAuthState({
      status: 'guest',
      user: null,
      session: null,
      role: { isAdmin: false, canClaimAdmin: false, email: '' },
      syncStatus: 'idle',
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: mapClerkError(err, 'Unable to sign out right now.') };
  }
}

export async function updateAccountProfile({ name }) {
  if (!clerkInstance?.user) {
    return { ok: false, error: 'Please sign in first.' };
  }
  const cleanName = String(name || '').trim();
  if (cleanName.length < 2) {
    return { ok: false, error: 'Display name must be at least 2 characters.' };
  }
  if (cleanName.length > 80) {
    return { ok: false, error: 'Display name must be 80 characters or fewer.' };
  }

  const { firstName, lastName } = splitFullName(cleanName);
  try {
    const updatedUser = await clerkInstance.user.update({ firstName, lastName });
    applyClerkSnapshot(updatedUser, clerkInstance.session);
    return { ok: true, user: state.user };
  } catch (err) {
    return { ok: false, error: mapClerkError(err, 'Unable to update your profile.') };
  }
}

export async function changeAccountPassword({ currentPassword, newPassword, revokeOtherSessions = true }) {
  if (!clerkInstance?.user) {
    return { ok: false, error: 'Please sign in first.' };
  }

  const requiresCurrent = Boolean(clerkInstance.user.passwordEnabled);
  const payload = {
    newPassword: String(newPassword || ''),
    signOutOfOtherSessions: Boolean(revokeOtherSessions),
    ...(requiresCurrent ? { currentPassword: String(currentPassword || '') } : {}),
  };

  try {
    const updatedUser = await clerkInstance.user.updatePassword(payload);
    applyClerkSnapshot(updatedUser, clerkInstance.session);
    return { ok: true };
  } catch (err) {
    if (
      isClerkApiError(err) &&
      err.errors?.some((e) => e.code === 'session_reverification_required') &&
      clerkInstance.session &&
      requiresCurrent &&
      currentPassword
    ) {
      try {
        const verification = await clerkInstance.session.startVerification({ level: 'first_factor' });
        if (verification.status === 'needs_first_factor') {
          await clerkInstance.session.attemptFirstFactorVerification({
            strategy: 'password',
            password: String(currentPassword),
          });
          const retryUser = await clerkInstance.user.updatePassword(payload);
          applyClerkSnapshot(retryUser, clerkInstance.session);
          return { ok: true };
        }
      } catch (retryErr) {
        return { ok: false, error: mapClerkError(retryErr, 'Please re-authenticate and try again.') };
      }
    }
    return { ok: false, error: mapClerkError(err, 'Unable to update your password.') };
  }
}

export async function listAccountSessions() {
  if (!clerkInstance?.user) {
    return { ok: false, sessions: [], error: 'Please sign in first.' };
  }
  try {
    const sessions = await clerkInstance.user.getSessions();
    const currentId = clerkInstance.session?.id;
    const sorted = [...(Array.isArray(sessions) ? sessions : [])].sort((a, b) => {
      if (a.id === currentId) return -1;
      if (b.id === currentId) return 1;
      return new Date(b.lastActiveAt || 0).getTime() - new Date(a.lastActiveAt || 0).getTime();
    });
    return { ok: true, sessions: sorted };
  } catch (err) {
    return { ok: false, sessions: [], error: mapClerkError(err, 'Unable to load active sessions.') };
  }
}

export async function revokeAccountSession(sessionId) {
  if (!clerkInstance?.user) {
    return { ok: false, error: 'Please sign in first.' };
  }
  try {
    const sessions = await clerkInstance.user.getSessions();
    const target = sessions.find((s) => s.id === sessionId);
    if (!target) {
      return { ok: false, error: 'Session not found.' };
    }
    await target.revoke();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: mapClerkError(err, 'Unable to revoke that session.') };
  }
}

export async function revokeOtherAccountSessions() {
  if (!clerkInstance?.user) {
    return { ok: false, error: 'Please sign in first.' };
  }
  try {
    const currentId = clerkInstance.session?.id;
    const sessions = await clerkInstance.user.getSessions();
    const others = sessions.filter((s) => s.id !== currentId && s.status === 'active');
    await Promise.all(others.map((s) => s.revoke()));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: mapClerkError(err, 'Unable to sign out other sessions.') };
  }
}

const OAUTH_RETURN_STORAGE_KEY = 'zeno_oauth_return_to';
const SUPPORTED_OAUTH_STRATEGIES = new Set(['oauth_google', 'oauth_github']);

function isInsideIframe() {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function sanitizeReturnPath(raw, fallback = '/') {
  const input = String(raw || '').trim();
  if (!input) return fallback;
  if (input.startsWith('/') && !input.startsWith('//')) {
    return input.startsWith('/sso-callback') ? fallback : input;
  }
  try {
    const parsed = new URL(input, window.location.origin);
    if (parsed.origin === window.location.origin) {
      const relative = `${parsed.pathname}${parsed.search}${parsed.hash}`;
      return relative.startsWith('/sso-callback') ? fallback : relative;
    }
  } catch {
    // Invalid URL falls back safely
  }
  return fallback;
}

export function getEnabledOAuthProviders() {
  const social = clerkInstance?.environment?.userSettings?.social;
  if (!social || typeof social !== 'object') {
    return { google: true, github: true };
  }
  return {
    google: Boolean(social.oauth_google?.enabled && social.oauth_google?.authenticatable !== false),
    github: Boolean(social.oauth_github?.enabled && social.oauth_github?.authenticatable !== false),
  };
}

export function openOAuthPopupWindow(providerLabel = 'your account') {
  const width = 520;
  const height = 660;
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
  const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
  const features = `width=${width},height=${height},left=${left},top=${top},popup=yes,resizable=yes,scrollbars=yes`;
  const popup = window.open('about:blank', 'zeno_oauth_popup', features);
  if (!popup) return null;

  try {
    const label = String(providerLabel || 'your account').trim() || 'your account';
    popup.document.title = `Sign in with ${label} — Zeno`;
    popup.document.body.style.cssText =
      'margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,-apple-system,sans-serif;background:#f3f5f1;color:#0e0f0c;';
    const wrap = popup.document.createElement('div');
    wrap.style.cssText = 'text-align:center;padding:24px;';
    const heading = popup.document.createElement('p');
    heading.style.cssText = 'font-size:15px;font-weight:600;margin:0 0 6px;';
    heading.textContent = `Connecting to ${label}…`;
    const sub = popup.document.createElement('p');
    sub.style.cssText = 'font-size:13px;color:#575a56;margin:0;';
    sub.textContent = 'Complete sign-in in this window.';
    wrap.append(heading, sub);
    popup.document.body.replaceChildren(wrap);
  } catch {
    // Ignore cross-origin document write errors
  }

  return popup;
}

async function waitForPopupAuthCompletion(clerk, popup) {
  return new Promise((resolve) => {
    let settled = false;
    let pollId = 0;
    let closeGraceId = 0;
    let removeAuthListener = null;

    const finish = (outcome) => {
      if (settled) return;
      settled = true;
      if (pollId) window.clearInterval(pollId);
      if (closeGraceId) window.clearTimeout(closeGraceId);
      window.removeEventListener('message', onSameOriginMessage);
      if (typeof removeAuthListener === 'function') {
        try {
          removeAuthListener();
        } catch {
          // Ignore listener cleanup errors
        }
      }
      resolve(outcome);
    };

    const onSameOriginMessage = async (event) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data;
      if (!data || data.type !== 'ZENO_OAUTH_COMPLETE') return;
      if (data.ok) {
        try {
          await clerk.client?.reload();
          if (!clerk.session && clerk.client?.sessions?.length) {
            await clerk.setActive({ session: clerk.client.sessions[0].id });
          }
        } catch {
          // Session may already be active
        }
        applyClerkSnapshot(clerk.user, clerk.session);
        finish({ ok: true, completed: true, user: normalizeClerkUser(clerk.user) });
      } else {
        finish({
          ok: false,
          error: data.error || 'Unable to complete sign-in. Please try again.',
        });
      }
    };

    window.addEventListener('message', onSameOriginMessage);

    removeAuthListener = clerk.addListener(({ user, session }) => {
      if (user && session) {
        applyClerkSnapshot(user, session);
        finish({ ok: true, completed: true, user: normalizeClerkUser(user) });
      }
    });

    pollId = window.setInterval(() => {
      if (clerk.user && clerk.session) {
        applyClerkSnapshot(clerk.user, clerk.session);
        finish({ ok: true, completed: true, user: normalizeClerkUser(clerk.user) });
        return;
      }

      let isClosed = false;
      try {
        isClosed = !popup || popup.closed;
      } catch {
        isClosed = false;
      }

      if (isClosed) {
        window.clearInterval(pollId);
        pollId = 0;
        // Allow brief grace window for Clerk's Account Portal postMessage + client reload
        closeGraceId = window.setTimeout(async () => {
          if (settled) return;
          try {
            await clerk.client?.reload();
            if (clerk.user && clerk.session) {
              applyClerkSnapshot(clerk.user, clerk.session);
              finish({ ok: true, completed: true, user: normalizeClerkUser(clerk.user) });
              return;
            }
            const latestSession = clerk.client?.sessions?.[0];
            if (latestSession?.id) {
              await clerk.setActive({ session: latestSession.id });
              applyClerkSnapshot(clerk.user, clerk.session);
              finish({ ok: true, completed: true, user: normalizeClerkUser(clerk.user) });
              return;
            }
            const verStatus = clerk.client?.signIn?.firstFactorVerification?.status;
            if (verStatus === 'transferable') {
              const signUpRes = await clerk.client.signUp.create({ transfer: true });
              if (signUpRes.status === 'complete' && signUpRes.createdSessionId) {
                await clerk.setActive({ session: signUpRes.createdSessionId });
                applyClerkSnapshot(clerk.user, clerk.session);
                finish({ ok: true, completed: true, user: normalizeClerkUser(clerk.user) });
                return;
              }
            }
          } catch {
            // Fall through to cancellation result
          }
          finish({
            ok: false,
            cancelled: true,
            error: 'Sign-in window was closed before completing authorization.',
          });
        }, 1050);
      }
    }, 350);
  });
}

export async function authenticateWithOAuth(strategy, { popup = null } = {}) {
  if (!SUPPORTED_OAUTH_STRATEGIES.has(strategy)) {
    try {
      popup?.close();
    } catch {
      // Ignore
    }
    return { ok: false, error: 'Unsupported sign-in provider.' };
  }

  const clerk = await ensureClerkReady();
  if (!clerk) {
    try {
      popup?.close();
    } catch {
      // Ignore
    }
    return { ok: false, unconfigured: true, error: 'Authentication is not configured yet.' };
  }

  if (clerk.user && clerk.session) {
    try {
      popup?.close();
    } catch {
      // Ignore
    }
    applyClerkSnapshot(clerk.user, clerk.session);
    return { ok: true, completed: true, alreadySignedIn: true, user: normalizeClerkUser(clerk.user) };
  }

  const providers = getEnabledOAuthProviders();
  if (
    (strategy === 'oauth_google' && !providers.google) ||
    (strategy === 'oauth_github' && !providers.github)
  ) {
    try {
      popup?.close();
    } catch {
      // Ignore
    }
    return {
      ok: false,
      error: `${strategy === 'oauth_google' ? 'Google' : 'GitHub'} sign-in is not enabled on this workspace.`,
    };
  }

  const returnPath = sanitizeReturnPath(
    `${window.location.pathname}${window.location.search}${window.location.hash}`,
    '/',
  );

  try {
    window.sessionStorage.setItem(OAUTH_RETURN_STORAGE_KEY, returnPath);
  } catch {
    // Ignore storage restriction errors
  }

  const redirectUrl = `${window.location.origin}/sso-callback`;
  const redirectUrlComplete = `${window.location.origin}${returnPath}`;
  const signInResource = clerk.client.signIn;

  // Prefer Clerk's native popup OAuth flow so Google & GitHub work seamlessly inside iframes and tabs
  if (popup && !popup.closed && typeof signInResource.authenticateWithPopup === 'function') {
    try {
      await signInResource.authenticateWithPopup({
        strategy,
        redirectUrl,
        redirectUrlComplete,
        popup,
      });
      return await waitForPopupAuthCompletion(clerk, popup);
    } catch (err) {
      try {
        popup.close();
      } catch {
        // Ignore
      }
      return {
        ok: false,
        error: mapClerkError(err, 'Unable to start single sign-on. Please try again.'),
      };
    }
  }

  // If popup was blocked inside an iframe, do not attempt an iframe redirect (blocked by Google/GitHub X-Frame-Options)
  if (isInsideIframe()) {
    return {
      ok: false,
      popupBlocked: true,
      error: 'Pop-up was blocked by your browser. Allow pop-ups for this site and click again to sign in.',
    };
  }

  // Standalone top-level browser tab fallback when popups are blocked
  try {
    await signInResource.authenticateWithRedirect({
      strategy,
      redirectUrl,
      redirectUrlComplete,
    });
    return { ok: true, redirecting: true };
  } catch (err) {
    return {
      ok: false,
      error: mapClerkError(err, 'Unable to start single sign-on. Please try again.'),
    };
  }
}

export async function completeOAuthCallback() {
  const params = new URLSearchParams(window.location.search);
  const queryReturn =
    params.get('sign_in_force_redirect_url') ||
    params.get('sign_up_force_redirect_url') ||
    '';

  let storedReturn = '/';
  try {
    const saved = window.sessionStorage.getItem(OAUTH_RETURN_STORAGE_KEY);
    storedReturn = sanitizeReturnPath(saved || queryReturn, '/');
    window.sessionStorage.removeItem(OAUTH_RETURN_STORAGE_KEY);
  } catch {
    storedReturn = sanitizeReturnPath(queryReturn, '/');
  }

  const urlError = params.get('error_description') || params.get('error');
  if (urlError) {
    return {
      ok: false,
      redirectTo: storedReturn,
      error:
        urlError === 'access_denied'
          ? 'Sign-in was cancelled before completing authorization.'
          : String(urlError).slice(0, 200),
    };
  }

  const clerk = await ensureClerkReady();
  if (!clerk) {
    return {
      ok: false,
      redirectTo: storedReturn,
      error: 'Authentication is not configured yet.',
    };
  }

  try {
    await clerk.client?.reload();
  } catch {
    // Proceed with currently loaded client state
  }

  if (clerk.user && clerk.session) {
    applyClerkSnapshot(clerk.user, clerk.session);
    return { ok: true, redirectTo: storedReturn };
  }

  let navigatedTo = '';
  const intent = params.get('intent');
  const reloadResource = intent === 'signUp' ? 'signUp' : intent === 'signIn' ? 'signIn' : undefined;

  try {
    await clerk.handleRedirectCallback(
      {
        signInForceRedirectUrl: storedReturn,
        signUpForceRedirectUrl: storedReturn,
        signInFallbackRedirectUrl: storedReturn,
        signUpFallbackRedirectUrl: storedReturn,
        signInUrl: '/?auth=signin',
        signUpUrl: '/?auth=signup',
        transferable: true,
        ...(reloadResource ? { reloadResource } : {}),
      },
      async (to) => {
        navigatedTo = sanitizeReturnPath(to, storedReturn);
      },
    );

    if (clerk.user && clerk.session) {
      applyClerkSnapshot(clerk.user, clerk.session);
      return { ok: true, redirectTo: navigatedTo || storedReturn };
    }

    // Fallback: if signIn verified as transferable and Clerk did not auto-complete, complete transfer explicitly
    const signInVer = clerk.client?.signIn?.firstFactorVerification;
    if (signInVer?.status === 'transferable') {
      const signUpAttempt = await clerk.client.signUp.create({ transfer: true });
      if (signUpAttempt.status === 'complete' && signUpAttempt.createdSessionId) {
        await clerk.setActive({ session: signUpAttempt.createdSessionId });
        applyClerkSnapshot(clerk.user, clerk.session);
        return { ok: true, redirectTo: storedReturn };
      }
    }

    const signUpVer = clerk.client?.signUp?.verifications?.externalAccount;
    if (signUpVer?.status === 'transferable') {
      const signInAttempt = await clerk.client.signIn.create({ transfer: true });
      if (signInAttempt.status === 'complete' && signInAttempt.createdSessionId) {
        await clerk.setActive({ session: signInAttempt.createdSessionId });
        applyClerkSnapshot(clerk.user, clerk.session);
        return { ok: true, redirectTo: storedReturn };
      }
    }

    const signInError = signInVer?.error;
    if (signInError) {
      return {
        ok: false,
        redirectTo: storedReturn,
        error: mapClerkError(signInError, 'Unable to complete sign-in.'),
      };
    }

    const signUpError = signUpVer?.error;
    if (signUpError) {
      return {
        ok: false,
        redirectTo: storedReturn,
        error: mapClerkError(signUpError, 'Unable to complete account creation.'),
      };
    }

    return {
      ok: false,
      redirectTo: storedReturn,
      error: 'Additional verification is required to finish signing in. Please try signing in with email or retry.',
    };
  } catch (err) {
    return {
      ok: false,
      redirectTo: storedReturn,
      error: mapClerkError(err, 'Unable to complete single sign-on. Please try again.'),
    };
  }
}

