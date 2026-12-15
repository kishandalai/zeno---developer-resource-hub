import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import compression from 'compression';
import { clerkClient, clerkMiddleware, getAuth } from '@clerk/express';
import {
  claimInitialAdminRole,
  claimWebhookDeliveryId,
  consumeCaptchaNonce,
  createResourceSubmission,
  deleteSubmissionByAdmin,
  deleteUserFavorite,
  deleteUserOwnedSubmission,
  hasAnyPersistedAdmin,
  initFavoritesDatabase,
  isUserPersistedAdmin,
  listAdminAuditLogs,
  listAllSubmissionsForAdmin,
  listUserFavorites,
  listUserSubmissions,
  mergeUserFavorites,
  purgeUserData,
  recordAdminAuditLog,
  replaceUserFavorites,
  sanitizeFavoriteItem,
  sanitizeSubmissionInput,
  updateSubmissionStatusByAdmin,
} from './server/favorites-db.ts';
import type { SanitizedFavorite } from './server/favorites-db.ts';
import {
  createCorsMiddleware,
  createDevPathGuardMiddleware,
  createHttpsEnforcementMiddleware,
  createSafeMiddlewareWrapper,
  createSameOriginMutationMiddleware,
  createSanitizedErrorHandler,
  createSecurityHeadersMiddleware,
  createUrlValidationMiddleware,
  hardenViteMiddleware,
  injectRuntimePageMeta,
  issueCaptchaChallenge,
  redactSensitiveLogText,
  sanitizeItemId,
  sanitizePlainText,
  stripDiagnosticHeadersMiddleware,
  validateJsonUploadBuffer,
  verifyCaptchaChallenge,
  verifySvixWebhookSignature,
} from './server/security.ts';
import {
  enrichOpenSourceProjects,
  getColorInfoFromApi,
  getColorSchemeFromApi,
  getFontsCatalog,
  getUnifiedCatalog,
  searchIconifyIcons,
} from './server/catalog.ts';

dotenv.config({ path: '.env.local' });
dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const APP_URL = (process.env.APP_URL || '').trim();

const CLERK_PUBLISHABLE_KEY = (
  process.env.VITE_CLERK_PUBLISHABLE_KEY ||
  process.env.CLERK_PUBLISHABLE_KEY ||
  ''
).trim();
const CLERK_SECRET_KEY = (process.env.CLERK_SECRET_KEY || '').trim();
const IS_CLERK_CONFIGURED = Boolean(CLERK_PUBLISHABLE_KEY && CLERK_SECRET_KEY);
const CLERK_APP_ID = 'app_3NNddAcQZPwNNWLXVv0g21NxQ5D';
const CLERK_WEBHOOK_SIGNING_SECRET = (process.env.CLERK_WEBHOOK_SIGNING_SECRET || '').trim();
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'kishandalai777@gmail.com').trim().toLowerCase();

const ALLOWED_HTML_PAGES = new Set([
  'index.html',
  'explore.html',
  'icons.html',
  'fonts.html',
  'colors.html',
  'open-source.html',
  'favorites.html',
  'about.html',
  'privacy.html',
  'terms.html',
  'cookies.html',
  'licenses.html',
  '404.html',
  'sso-callback.html',
]);

interface RateLimitBucket {
  timestamps: number[];
  blockedUntil: number;
}

const MAX_RATE_LIMIT_BUCKETS = 10_000;

function createRateLimiter({
  windowMs,
  maxRequests,
  keyPrefix,
  message,
  useUserKey = false,
}: {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  message: string;
  useUserKey?: boolean;
}) {
  const buckets = new Map<string, RateLimitBucket>();

  const evictIfFull = (now: number) => {
    if (buckets.size < MAX_RATE_LIMIT_BUCKETS) return;
    for (const [k, entry] of buckets.entries()) {
      entry.timestamps = entry.timestamps.filter((t) => now - t < windowMs);
      if (entry.timestamps.length === 0 && entry.blockedUntil <= now) {
        buckets.delete(k);
      }
      if (buckets.size < MAX_RATE_LIMIT_BUCKETS) return;
    }
    while (buckets.size >= MAX_RATE_LIMIT_BUCKETS) {
      const oldestKey = buckets.keys().next().value;
      if (!oldestKey) break;
      buckets.delete(oldestKey);
    }
  };

  const pruneTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of buckets.entries()) {
      entry.timestamps = entry.timestamps.filter((t) => now - t < windowMs);
      if (entry.timestamps.length === 0 && entry.blockedUntil <= now) {
        buckets.delete(key);
      }
    }
  }, Math.max(windowMs, 60_000));
  pruneTimer.unref();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    let identifier = req.ip || req.socket.remoteAddress || 'unknown';
    if (useUserKey && IS_CLERK_CONFIGURED) {
      const auth = getAuth(req);
      if (auth?.userId) {
        identifier = `user:${auth.userId}`;
      }
    }
    const key = `${keyPrefix}:${identifier}`;
    const existing = buckets.get(key);
    if (!existing) {
      evictIfFull(now);
    }
    const entry = existing || { timestamps: [], blockedUntil: 0 };

    entry.timestamps = entry.timestamps.filter((t) => now - t < windowMs);

    if (entry.blockedUntil > now) {
      const retryAfterSeconds = Math.max(1, Math.ceil((entry.blockedUntil - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.setHeader('RateLimit-Limit', String(maxRequests));
      res.setHeader('RateLimit-Remaining', '0');
      res.setHeader('RateLimit-Reset', String(retryAfterSeconds));
      res.status(429).json({ error: message, retryAfterSeconds });
      return;
    }

    if (entry.timestamps.length >= maxRequests) {
      const oldest = entry.timestamps[0] || now;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      entry.blockedUntil = now + retryAfterSeconds * 1000;
      buckets.set(key, entry);
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.setHeader('RateLimit-Limit', String(maxRequests));
      res.setHeader('RateLimit-Remaining', '0');
      res.setHeader('RateLimit-Reset', String(retryAfterSeconds));
      res.status(429).json({ error: message, retryAfterSeconds });
      return;
    }

    entry.timestamps.push(now);
    buckets.set(key, entry);

    const remaining = Math.max(0, maxRequests - entry.timestamps.length);
    const resetSeconds = Math.max(1, Math.ceil(windowMs / 1000));
    res.setHeader('RateLimit-Limit', String(maxRequests));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(resetSeconds));
    next();
  };
}

const apiReadRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 120,
  keyPrefix: 'api-read',
  message: 'Too many requests. Please wait a moment and try again.',
  useUserKey: true,
});

const favoritesReadRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 90,
  keyPrefix: 'fav-read',
  message: 'Too many bookmark requests. Please wait a few seconds.',
  useUserKey: true,
});

const favoritesWriteRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 40,
  keyPrefix: 'fav-write',
  message: 'Too many bookmark updates in a short time. Please pause briefly.',
  useUserKey: true,
});

const submissionWriteRateLimiter = createRateLimiter({
  windowMs: 5 * 60_000,
  maxRequests: 15,
  keyPrefix: 'sub-write',
  message: 'Too many resource submissions in a short window. Please wait a few minutes.',
  useUserKey: true,
});

const accountSensitiveRateLimiter = createRateLimiter({
  windowMs: 15 * 60_000,
  maxRequests: 5,
  keyPrefix: 'account-sensitive',
  message: 'Too many sensitive account requests. Please wait 15 minutes before trying again.',
  useUserKey: true,
});

const captchaChallengeRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 30,
  keyPrefix: 'captcha-challenge',
  message: 'Too many verification challenge requests. Please wait a moment.',
  useUserKey: true,
});

const adminRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 60,
  keyPrefix: 'admin-ops',
  message: 'Too many admin requests. Please pause briefly.',
  useUserKey: true,
});

const webhookRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 120,
  keyPrefix: 'webhook',
  message: 'Too many webhook deliveries.',
});

function requireClerkUserId(req: Request, res: Response): string | null {
  if (!IS_CLERK_CONFIGURED) {
    res.status(503).json({ error: 'Authentication service is not configured.' });
    return null;
  }

  const auth = getAuth(req);
  if (!auth || !auth.userId) {
    res.status(401).json({ error: 'Sign in required.' });
    return null;
  }

  return auth.userId;
}

function requireAuthMiddleware(req: Request, res: Response, next: NextFunction): void {
  const userId = requireClerkUserId(req, res);
  if (!userId) return;
  res.locals.zenoUserId = userId;
  next();
}

interface VerifiedRoleInfo {
  userId: string;
  email: string;
  isAdmin: boolean;
  canClaimAdmin: boolean;
}

async function resolveVerifiedRole(userId: string): Promise<VerifiedRoleInfo> {
  const persistedAdmin = isUserPersistedAdmin(userId);
  let email = '';
  let metadataRole = '';

  if (IS_CLERK_CONFIGURED) {
    try {
      const user = await clerkClient.users.getUser(userId);
      const primaryEmailObj = user.emailAddresses.find((e) => e.id === user.primaryEmailAddressId);
      email = String(primaryEmailObj?.emailAddress || user.emailAddresses[0]?.emailAddress || '')
        .trim()
        .toLowerCase();
      metadataRole = String((user.publicMetadata as Record<string, unknown> | undefined)?.role || '')
        .trim()
        .toLowerCase();
    } catch {
      // Leave unverified metadata empty on lookup failure
    }
  }

  const isDesignatedAdmin = Boolean(ADMIN_EMAIL && email && email === ADMIN_EMAIL);
  const isAdmin = persistedAdmin || isDesignatedAdmin || metadataRole === 'admin';
  const hasAdmins = hasAnyPersistedAdmin();
  const canClaimAdmin = !hasAdmins && (!ADMIN_EMAIL || Boolean(email && email === ADMIN_EMAIL));

  return {
    userId,
    email,
    isAdmin,
    canClaimAdmin,
  };
}

async function requireAdminMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  const userId = requireClerkUserId(req, res);
  if (!userId) return;

  try {
    const role = await resolveVerifiedRole(userId);
    if (!role.isAdmin) {
      res.status(403).json({ error: 'Administrator privileges required.' });
      return;
    }
    res.locals.zenoAdmin = role;
    next();
  } catch {
    res.status(403).json({ error: 'Unable to verify administrator privileges.' });
  }
}

function parseFavoriteArray(raw: unknown): SanitizedFavorite[] | null {
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  const cleaned: SanitizedFavorite[] = [];
  for (const entry of raw.slice(0, 200)) {
    const valid = sanitizeFavoriteItem(entry);
    if (valid && !seen.has(valid.id)) {
      seen.add(valid.id);
      cleaned.push(valid);
    }
  }
  return cleaned;
}

function buildHtmlWithMeta(rawHtml: string): string {
  return injectRuntimePageMeta(rawHtml, {
    clerkPublishableKey: CLERK_PUBLISHABLE_KEY,
    serverConfigured: IS_CLERK_CONFIGURED,
    captchaChallenge: issueCaptchaChallenge(),
  });
}

async function startServer(): Promise<void> {
  initFavoritesDatabase();

  const app = express();
  // Always keep Express env as 'production' so Express's built-in finalhandler never leaks stack traces.
  app.set('env', 'production');
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Strip internal diagnostic headers (e.g. Clerk auth reason/message headers) before sending responses
  app.use(stripDiagnosticHeadersMiddleware());

  // Apply security headers early so even rejected/error responses carry full hardening headers
  app.use(
    createSecurityHeadersMiddleware({
      isProd: IS_PROD,
      clerkPublishableKey: CLERK_PUBLISHABLE_KEY,
    }),
  );

  // Reject malformed percent-encodings or NUL bytes before routing, auth, or Vite middleware
  app.use(createUrlValidationMiddleware());

  // Gzip / Brotli compression
  app.use(compression());

  // Slow request tracing middleware (> 500ms warning, path only — no query strings)
  app.use((req, res, next) => {
    const start = process.hrtime();
    res.on('finish', () => {
      const diff = process.hrtime(start);
      const durationMs = diff[0] * 1000 + diff[1] / 1e6;
      if (durationMs > 500 && !IS_PROD) {
        console.warn(`[Slow request] ${req.method} ${req.path} took ${durationMs.toFixed(1)}ms`);
      }
    });
    next();
  });

  // 10s Timeout guard on API requests
  app.use('/api', (req, res, next) => {
    res.setTimeout(10_000, () => {
      if (!res.headersSent) {
        res.status(504).json({ error: 'Gateway timeout. Request took too long to complete.' });
      }
    });
    next();
  });

  const sameOriginMutation = createSameOriginMutationMiddleware({
    isProd: IS_PROD,
    port: PORT,
    appUrl: APP_URL,
  });

  app.use(createHttpsEnforcementMiddleware({ isProd: IS_PROD }));
  app.use(
    '/api',
    createCorsMiddleware({
      isProd: IS_PROD,
      port: PORT,
      appUrl: APP_URL,
    }),
  );
  app.use(
    '/catalog',
    createCorsMiddleware({
      isProd: IS_PROD,
      port: PORT,
      appUrl: APP_URL,
    }),
  );

  // Svix cryptographic signature authentication for Clerk webhooks (raw body preserved)
  app.post(
    '/api/webhooks/clerk',
    webhookRateLimiter,
    express.raw({ type: 'application/json', limit: '256kb' }),
    (req, res) => {
      if (!Buffer.isBuffer(req.body)) {
        res.status(400).json({ error: 'Expected raw webhook JSON payload.' });
        return;
      }

      const verified = verifySvixWebhookSignature({
        rawBody: req.body,
        headers: req.headers,
        signingSecret: CLERK_WEBHOOK_SIGNING_SECRET,
      });

      if (!verified.ok || !verified.payload || !verified.svixId) {
        res.status(verified.status).json({ error: verified.error || 'Webhook verification failed.' });
        return;
      }

      const eventType = sanitizePlainText(verified.payload.type || '', 80);
      const isFresh = claimWebhookDeliveryId(verified.svixId, eventType);
      if (!isFresh) {
        res.status(200).json({ ok: true, duplicate: true });
        return;
      }

      if (eventType === 'user.deleted') {
        const dataObj = verified.payload.data as Record<string, unknown> | undefined;
        const targetUserId = sanitizeItemId(dataObj?.id || '');
        if (targetUserId) {
          const purged = purgeUserData(targetUserId);
          res.status(200).json({ ok: true, eventType, purged });
          return;
        }
      }

      res.status(200).json({ ok: true, received: true, eventType });
    },
  );

  if (IS_CLERK_CONFIGURED) {
    app.use(
      createSafeMiddlewareWrapper(
        clerkMiddleware({
          publishableKey: CLERK_PUBLISHABLE_KEY,
          secretKey: CLERK_SECRET_KEY,
          debug: false,
        }),
      ),
    );
  }

  // Raw file upload endpoint (validates extension, MIME, and binary magic signatures BEFORE JSON parse)
  app.post(
    '/api/favorites/import',
    sameOriginMutation,
    favoritesWriteRateLimiter,
    requireAuthMiddleware,
    express.raw({ type: '*/*', limit: '512kb' }),
    (req, res) => {
      const userId = String(res.locals.zenoUserId || '');
      if (!Buffer.isBuffer(req.body)) {
        res.status(400).json({ error: 'Expected raw JSON file bytes.' });
        return;
      }

      let rawFileName = '';
      try {
        rawFileName = decodeURIComponent(String(req.headers['x-file-name'] || ''));
      } catch {
        rawFileName = String(req.headers['x-file-name'] || '');
      }
      const mimeType = String(req.headers['x-file-mime'] || req.headers['content-type'] || '');

      const validation = validateJsonUploadBuffer(req.body, {
        fileName: rawFileName,
        mimeType,
      });
      if (!validation.ok || !validation.parsed) {
        res.status(400).json({ error: validation.error || 'Uploaded file failed validation.' });
        return;
      }

      const validItems = parseFavoriteArray(validation.parsed);
      if (!validItems || validItems.length === 0) {
        res.status(400).json({ error: 'No valid Zeno bookmark entries found in uploaded JSON.' });
        return;
      }

      const items = mergeUserFavorites(userId, validItems);
      res.status(200).json({ ok: true, importedCount: validItems.length, items });
    },
  );

  app.use('/api', express.json({ limit: '512kb' }));

  app.get('/api/health', apiReadRateLimiter, requireAuthMiddleware, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      authProvider: 'clerk',
      clerkConfigured: IS_CLERK_CONFIGURED,
    });
  });

  app.get('/api/auth/config', apiReadRateLimiter, requireAuthMiddleware, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      configured: IS_CLERK_CONFIGURED,
      publishableKey: IS_CLERK_CONFIGURED ? CLERK_PUBLISHABLE_KEY : '',
      applicationId: CLERK_APP_ID,
    });
  });

  app.get('/api/me', apiReadRateLimiter, requireAuthMiddleware, async (_req, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const userId = String(res.locals.zenoUserId || '');
      const role = await resolveVerifiedRole(userId);
      res.json(role);
    } catch (err) {
      next(err);
    }
  });

  app.get(
    '/api/user/export',
    accountSensitiveRateLimiter,
    requireAuthMiddleware,
    async (_req, res, next) => {
      try {
        res.setHeader('Cache-Control', 'no-store');
        const userId = String(res.locals.zenoUserId || '');
        let clerkProfile = null;
        if (IS_CLERK_CONFIGURED) {
          try {
            clerkProfile = await clerkClient.users.getUser(userId);
          } catch {
            // ignore if clerk user fetch fails
          }
        }
        const favorites = listUserFavorites(userId);
        const submissions = listUserSubmissions(userId);
        const exportData = {
          exportedAt: new Date().toISOString(),
          userId,
          profile: clerkProfile
            ? {
                id: clerkProfile.id,
                email: clerkProfile.emailAddresses?.[0]?.emailAddress,
                firstName: clerkProfile.firstName,
                lastName: clerkProfile.lastName,
                createdAt: clerkProfile.createdAt,
              }
            : null,
          favorites,
          submissions,
        };
        res.setHeader('Content-Disposition', 'attachment; filename="zeno-user-data-export.json"');
        res.json(exportData);
      } catch (err) {
        next(err);
      }
    },
  );

  app.delete(
    '/api/user/account',
    sameOriginMutation,
    accountSensitiveRateLimiter,
    requireAuthMiddleware,
    async (_req, res, next) => {
      try {
        const userId = String(res.locals.zenoUserId || '');

        // 1. Purge user data from all local database tables
        const purged = purgeUserData(userId);

        // 2. Delete user from third-party Clerk authentication
        if (IS_CLERK_CONFIGURED) {
          try {
            await clerkClient.users.deleteUser(userId);
          } catch (err) {
            if (!IS_PROD) {
              console.error('Failed to delete Clerk user account:', err);
            }
          }
        }

        res.json({ ok: true, purged });
      } catch (err) {
        next(err);
      }
    },
  );

  app.get('/api/captcha/challenge', captchaChallengeRateLimiter, requireAuthMiddleware, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(issueCaptchaChallenge());
  });

  app.get('/api/favorites', favoritesReadRateLimiter, requireAuthMiddleware, (req, res) => {
    const userId = String(res.locals.zenoUserId || '');
    const items = listUserFavorites(userId);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ items });
  });

  app.put(
    '/api/favorites',
    sameOriginMutation,
    favoritesWriteRateLimiter,
    requireAuthMiddleware,
    (req, res) => {
      const userId = String(res.locals.zenoUserId || '');
      const parsed = parseFavoriteArray(req.body?.items);
      if (!parsed) {
        res.status(400).json({ error: 'Expected an items array.' });
        return;
      }
      const items = replaceUserFavorites(userId, parsed);
      res.json({ items });
    },
  );

  app.post(
    '/api/favorites/merge',
    sameOriginMutation,
    favoritesWriteRateLimiter,
    requireAuthMiddleware,
    (req, res) => {
      const userId = String(res.locals.zenoUserId || '');
      const parsed = parseFavoriteArray(req.body?.items);
      if (!parsed) {
        res.status(400).json({ error: 'Expected an items array.' });
        return;
      }
      const items = mergeUserFavorites(userId, parsed);
      res.json({ items });
    },
  );

  app.delete(
    '/api/favorites/:id',
    sameOriginMutation,
    favoritesWriteRateLimiter,
    requireAuthMiddleware,
    (req, res) => {
      const userId = String(res.locals.zenoUserId || '');
      const itemId = sanitizeItemId(req.params.id);
      if (!itemId) {
        res.status(400).json({ error: 'Invalid favorite identifier.' });
        return;
      }
      const removed = deleteUserFavorite(userId, itemId);
      res.json({ ok: true, removed });
    },
  );

  app.get('/api/submissions', apiReadRateLimiter, requireAuthMiddleware, (_req, res) => {
    const userId = String(res.locals.zenoUserId || '');
    res.setHeader('Cache-Control', 'no-store');
    res.json({ items: listUserSubmissions(userId) });
  });

  app.post(
    '/api/submissions',
    sameOriginMutation,
    submissionWriteRateLimiter,
    requireAuthMiddleware,
    async (req, res, next) => {
      try {
        const captchaResult = verifyCaptchaChallenge({
          token: req.body?.captchaToken,
          answer: req.body?.captchaAnswer,
          honeypot: req.body?.website,
          consumeNonce: consumeCaptchaNonce,
        });

        if (!captchaResult.ok) {
          res.status(400).json({ error: captchaResult.error || 'Human verification failed.' });
          return;
        }

        const sanitized = sanitizeSubmissionInput(req.body);
        if (!sanitized.ok || !sanitized.data) {
          res.status(400).json({ error: sanitized.error || 'Invalid resource submission.' });
          return;
        }

        const userId = String(res.locals.zenoUserId || '');
        const role = await resolveVerifiedRole(userId);
        const item = createResourceSubmission({
          userId,
          userEmail: role.email,
          input: sanitized.data,
        });

        res.status(201).json({ item });
      } catch (err) {
        next(err);
      }
    },
  );

  app.delete(
    '/api/submissions/:id',
    sameOriginMutation,
    favoritesWriteRateLimiter,
    requireAuthMiddleware,
    (req, res) => {
      const userId = String(res.locals.zenoUserId || '');
      const submissionId = sanitizeItemId(req.params.id);
      if (!submissionId) {
        res.status(400).json({ error: 'Invalid submission identifier.' });
        return;
      }

      const deleted = deleteUserOwnedSubmission(userId, submissionId);
      if (!deleted) {
        res.status(404).json({ error: 'Submission not found.' });
        return;
      }
      res.json({ ok: true });
    },
  );

  app.post(
    '/api/admin/claim',
    sameOriginMutation,
    adminRateLimiter,
    requireAuthMiddleware,
    async (req, res, next) => {
      try {
        const userId = String(res.locals.zenoUserId || '');
        const role = await resolveVerifiedRole(userId);
        if (!role.canClaimAdmin && !role.isAdmin) {
          res.status(403).json({ error: 'Admin access cannot be claimed by this account.' });
          return;
        }

        const claimed = claimInitialAdminRole(userId, role.email);
        if (claimed) {
          recordAdminAuditLog({
            actorUserId: userId,
            actorEmail: role.email,
            action: 'admin.bootstrap.claimed',
            targetType: 'admin_role',
            targetId: userId,
            details: { email: role.email },
            ipAddress: req.ip || '',
            userAgent: String(req.headers['user-agent'] || ''),
          });
        }

        res.json({ ok: true, claimed, isAdmin: claimed || role.isAdmin });
      } catch (err) {
        next(err);
      }
    },
  );

  app.get('/api/admin/submissions', adminRateLimiter, requireAdminMiddleware, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ items: listAllSubmissionsForAdmin() });
  });

  app.patch(
    '/api/admin/submissions/:id',
    sameOriginMutation,
    adminRateLimiter,
    requireAdminMiddleware,
    (req, res) => {
      const admin = res.locals.zenoAdmin as VerifiedRoleInfo;
      const submissionId = sanitizeItemId(req.params.id);
      const statusRaw = String(req.body?.status || '').trim();
      if (!submissionId || (statusRaw !== 'approved' && statusRaw !== 'rejected')) {
        res.status(400).json({ error: 'Provide a valid submission id and status (approved or rejected).' });
        return;
      }

      const updated = updateSubmissionStatusByAdmin(submissionId, statusRaw, admin.userId);
      if (!updated) {
        res.status(404).json({ error: 'Submission not found.' });
        return;
      }

      recordAdminAuditLog({
        actorUserId: admin.userId,
        actorEmail: admin.email,
        action: statusRaw === 'approved' ? 'submission.approved' : 'submission.rejected',
        targetType: 'resource_submission',
        targetId: submissionId,
        details: {
          name: updated.name,
          category: updated.category,
          ownerUserId: updated.userId,
        },
        ipAddress: req.ip || '',
        userAgent: String(req.headers['user-agent'] || ''),
      });

      res.json({ item: updated });
    },
  );

  app.delete(
    '/api/admin/submissions/:id',
    sameOriginMutation,
    adminRateLimiter,
    requireAdminMiddleware,
    (req, res) => {
      const admin = res.locals.zenoAdmin as VerifiedRoleInfo;
      const submissionId = sanitizeItemId(req.params.id);
      if (!submissionId) {
        res.status(400).json({ error: 'Invalid submission identifier.' });
        return;
      }

      const deleted = deleteSubmissionByAdmin(submissionId);
      if (!deleted) {
        res.status(404).json({ error: 'Submission not found.' });
        return;
      }

      recordAdminAuditLog({
        actorUserId: admin.userId,
        actorEmail: admin.email,
        action: 'submission.deleted',
        targetType: 'resource_submission',
        targetId: submissionId,
        details: {},
        ipAddress: req.ip || '',
        userAgent: String(req.headers['user-agent'] || ''),
      });

      res.json({ ok: true });
    },
  );

  app.get('/api/admin/audit-logs', adminRateLimiter, requireAdminMiddleware, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ logs: listAdminAuditLogs(100) });
  });

  // Public normalized catalog & rate-limited external API proxy endpoints
  app.get('/catalog/resources', apiReadRateLimiter, (req, res) => {
    const result = getUnifiedCatalog({
      category: String(req.query.category || ''),
      q: String(req.query.q || ''),
      source: String(req.query.source || ''),
      verified: String(req.query.verified || 'all'),
      tag: String(req.query.tag || ''),
      sort: String(req.query.sort || 'featured'),
      page: Number(req.query.page || 1),
      limit: Number(req.query.limit || 200),
    });
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    res.json(result);
  });

  app.get('/catalog/icons/search', apiReadRateLimiter, async (req, res, next) => {
    try {
      const result = await searchIconifyIcons({
        query: String(req.query.q || ''),
        prefix: String(req.query.prefix || 'all'),
        page: Number(req.query.page || 1),
        limit: Number(req.query.limit || 24),
      });
      res.setHeader(
        'Cache-Control',
        result.sourceStatus === 'rate-limited' || result.sourceStatus === 'fallback'
          ? 'no-store'
          : 'public, max-age=120, stale-while-revalidate=600',
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/catalog/fonts', apiReadRateLimiter, async (req, res, next) => {
    try {
      const result = await getFontsCatalog({
        query: String(req.query.q || ''),
        classification: String(req.query.classification || 'all'),
        page: Number(req.query.page || 1),
        limit: Number(req.query.limit || 12),
        includeUpstream: req.query.local !== '1',
      });
      res.setHeader('Cache-Control', 'public, max-age=180, stale-while-revalidate=600');
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/catalog/colors/scheme', apiReadRateLimiter, async (req, res, next) => {
    try {
      const result = await getColorSchemeFromApi({
        hex: String(req.query.hex || ''),
        mode: String(req.query.mode || 'analogic'),
        count: Number(req.query.count || 5),
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error || 'Invalid color query.' });
        return;
      }
      res.setHeader(
        'Cache-Control',
        result.available ? 'public, max-age=300, stale-while-revalidate=600' : 'no-store',
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/catalog/colors/id', apiReadRateLimiter, async (req, res, next) => {
    try {
      const result = await getColorInfoFromApi({
        hex: String(req.query.hex || ''),
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error || 'Invalid HEX color.' });
        return;
      }
      res.setHeader(
        'Cache-Control',
        result.available ? 'public, max-age=300, stale-while-revalidate=600' : 'no-store',
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/catalog/open-source/enrich', apiReadRateLimiter, async (req, res, next) => {
    try {
      const rawIds = String(req.query.ids || '')
        .split(',')
        .map((id) => sanitizeItemId(id))
        .filter(Boolean);
      const result = await enrichOpenSourceProjects({ ids: rawIds });
      res.setHeader(
        'Cache-Control',
        result.rateLimited ? 'no-store' : 'public, max-age=180, stale-while-revalidate=600',
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.use('/catalog', apiReadRateLimiter, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).json({ error: 'Catalog endpoint not found.' });
  });

  // Require authentication & rate limiting on every unmatched /api route so unauthenticated probing returns 401
  app.use('/api', apiReadRateLimiter, (req, res) => {
    const userId = requireClerkUserId(req, res);
    if (!userId) return;
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Support extensionless /sso-callback and trailing-slash /sso-callback/ URLs cleanly
  app.get(/^\/sso-callback\/?$/, (req, res) => {
    const queryIdx = req.originalUrl.indexOf('?');
    const qs = queryIdx !== -1 ? req.originalUrl.slice(queryIdx) : '';
    res.redirect(302, `/sso-callback.html${qs}`);
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });

    app.use(createDevPathGuardMiddleware());

    app.get(/^\/(?:index\.html)?$|^\/[a-zA-Z0-9-]+\.html$/, async (req, res, next) => {
      try {
        const cleanFile = req.path === '/' ? 'index.html' : req.path.replace(/^\/+/, '');
        const isKnown = ALLOWED_HTML_PAGES.has(cleanFile);
        const targetFile = isKnown ? cleanFile : '404.html';
        const fullPath = path.resolve(process.cwd(), targetFile);
        if (!fullPath.startsWith(process.cwd() + path.sep) || !fs.existsSync(fullPath)) {
          next();
          return;
        }
        const rawHtml = fs.readFileSync(fullPath, 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const finalHtml = buildHtmlWithMeta(transformed);
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.status(isKnown ? 200 : 404).send(finalHtml);
      } catch (err) {
        next(err);
      }
    });

    app.use(hardenViteMiddleware(vite.middlewares));

    app.use(async (req, res, next) => {
      try {
        const notFoundPath = path.resolve(process.cwd(), '404.html');
        if (notFoundPath.startsWith(process.cwd() + path.sep) && fs.existsSync(notFoundPath)) {
          const rawHtml = fs.readFileSync(notFoundPath, 'utf8');
          const transformed = await vite.transformIndexHtml('/404.html', rawHtml);
          const finalHtml = buildHtmlWithMeta(transformed);
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.status(404).send(finalHtml);
          return;
        }
        res.status(404).type('text/plain').send('Not found');
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const prodHtmlCache = new Map<string, string>();
    const readProdHtml = (fullPath: string): string | null => {
      const cached = prodHtmlCache.get(fullPath);
      if (cached !== undefined) return cached;
      if (!fs.existsSync(fullPath)) return null;
      const content = fs.readFileSync(fullPath, 'utf8');
      prodHtmlCache.set(fullPath, content);
      return content;
    };

    app.get(/^\/(?:index\.html)?$|^\/[a-zA-Z0-9-]+\.html$/, (req, res, next) => {
      try {
        const cleanFile = req.path === '/' ? 'index.html' : req.path.replace(/^\/+/, '');
        const isKnown = ALLOWED_HTML_PAGES.has(cleanFile);
        const targetFile = isKnown ? cleanFile : '404.html';
        const fullPath = path.resolve(distDir, targetFile);
        if (!fullPath.startsWith(distDir + path.sep)) {
          next();
          return;
        }
        const rawHtml = readProdHtml(fullPath);
        if (rawHtml === null) {
          next();
          return;
        }
        const finalHtml = buildHtmlWithMeta(rawHtml);
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.status(isKnown ? 200 : 404).send(finalHtml);
      } catch (err) {
        next(err);
      }
    });

    // Block source maps, internal directories, and dotfiles in production before static serving
    app.use((req, res, next) => {
      const p = String(req.path || '/');
      if (/\.map$/i.test(p) || /^\/(?:assets\/aistudio|server|data)(?:\/|$)/i.test(p) || /(?:^|\/)\.(?!well-known(?:\/|$))/i.test(p)) {
        res.setHeader('Cache-Control', 'no-store');
        res.status(404).type('text/plain').send('Not found');
        return;
      }
      next();
    });

    app.use(
      express.static(distDir, {
        index: false,
        dotfiles: 'ignore',
        maxAge: '365d',
        immutable: true,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );

    app.use((_req, res) => {
      const notFoundPath = path.resolve(distDir, '404.html');
      const rawHtml = notFoundPath.startsWith(distDir + path.sep) ? readProdHtml(notFoundPath) : null;
      res.setHeader('Cache-Control', 'no-store');
      if (rawHtml !== null) {
        const finalHtml = buildHtmlWithMeta(rawHtml);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.status(404).send(finalHtml);
      } else {
        res.status(404).type('text/plain').send('Not found');
      }
    });
  }

  // Global error handler — strictly sanitizes all errors & middleware stack traces before responding
  app.use(createSanitizedErrorHandler({ isProd: IS_PROD }));

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Zeno server running on http://0.0.0.0:${PORT}`);
  });
}

process.on('unhandledRejection', (reason) => {
  if (!IS_PROD) {
    console.error('[Unhandled Rejection]', redactSensitiveLogText(reason));
  } else {
    console.error('[Unhandled Rejection]');
  }
});

startServer().catch((err) => {
  if (!IS_PROD) {
    console.error('Failed to start Zeno server:', redactSensitiveLogText(err));
  } else {
    console.error('Failed to start Zeno server.');
  }
  process.exit(1);
});
