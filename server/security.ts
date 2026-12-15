import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const EPHEMERAL_HMAC_SECRET = crypto.randomBytes(32);

function getCaptchaSecret(): Buffer {
  const configured = (process.env.CAPTCHA_HMAC_SECRET || process.env.CLERK_SECRET_KEY || '').trim();
  if (configured) {
    return crypto.createHash('sha256').update(configured).digest();
  }
  return EPHEMERAL_HMAC_SECRET;
}

/* ==========================================================================
   Input Sanitization, URL Safety & Prototype Pollution Protection
   ========================================================================== */

const DISALLOWED_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function safeJsonParse<T = unknown>(rawText: string): T {
  return JSON.parse(rawText, (key, value) => {
    if (DISALLOWED_JSON_KEYS.has(key)) {
      throw new Error(`Disallowed JSON key "${key}"`);
    }
    return value;
  }) as T;
}

export function stripControlChars(raw: unknown, { allowNewlines = false } = {}): string {
  const input = String(raw ?? '');
  if (allowNewlines) {
    return input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '');
  }
  return input.replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ');
}

export function sanitizePlainText(
  raw: unknown,
  maxLength = 200,
  { allowNewlines = false } = {},
): string {
  const withoutControls = stripControlChars(raw, { allowNewlines });
  const withoutTags = withoutControls
    .replace(/<[^>]*>/g, '')
    .replace(/javascript:/gi, '')
    .replace(/vbscript:/gi, '')
    .replace(/data:text\/html/gi, '');

  const normalized = allowNewlines
    ? withoutTags
        .replace(/\r\n?/g, '\n')
        .replace(/[^\S\n]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
    : withoutTags.replace(/\s+/g, ' ');

  return normalized.trim().slice(0, maxLength);
}

export function sanitizeItemId(raw: unknown): string {
  const clean = stripControlChars(raw).trim();
  if (!/^[a-zA-Z0-9._:-]{1,120}$/.test(clean)) return '';
  return clean;
}

export function isPrivateOrReservedHostname(hostname: string): boolean {
  const host = String(hostname || '')
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === 'localhost.localdomain' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '::1' ||
    host === '0:0:0:0:0:0:0:1' ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd')
  ) {
    return true;
  }

  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  return false;
}

export function isSafeResourceUrl(
  raw: unknown,
  { allowRelative = true, requireHttps = true }: { allowRelative?: boolean; requireHttps?: boolean } = {},
): boolean {
  const value = stripControlChars(raw).trim();
  if (!value) return allowRelative;
  if (value === '#') return allowRelative;
  if (allowRelative && value.startsWith('/') && !value.startsWith('//') && !value.includes('\\')) {
    return true;
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }

  if (parsed.username || parsed.password) {
    return false;
  }

  const allowedProtocol = requireHttps
    ? parsed.protocol === 'https:'
    : parsed.protocol === 'https:' || parsed.protocol === 'http:';
  if (!allowedProtocol) {
    return false;
  }

  if (!parsed.hostname || !parsed.hostname.includes('.')) {
    return false;
  }

  if (isPrivateOrReservedHostname(parsed.hostname)) {
    return false;
  }

  return true;
}

export function escapeHtmlAttr(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/* ==========================================================================
   Host / Protocol / Trusted Origin & Strict CORS Middleware
   ========================================================================== */

const SAFE_HOST_HEADER_RE = /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/;

export function extractValidatedHost(req: Request): string {
  const rawForwarded = String(req.headers['x-forwarded-host'] || '')
    .split(',')[0]
    .trim();
  const rawHost = String(req.headers.host || '').trim();
  const candidate = rawForwarded || rawHost;
  if (!candidate || !SAFE_HOST_HEADER_RE.test(candidate)) {
    return '';
  }
  return candidate;
}

export function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return proto === 'https';
}

export function isLocalHostname(hostHeader: string): boolean {
  const bare = hostHeader.split(':')[0].toLowerCase();
  return bare === 'localhost' || bare === '127.0.0.1' || bare === '::1';
}

export function getTrustedOrigins(
  req: Request,
  { isProd, port, appUrl }: { isProd: boolean; port: number; appUrl: string },
): Set<string> {
  const origins = new Set<string>();

  if (appUrl) {
    try {
      const parsed = new URL(appUrl);
      if (!isProd || parsed.protocol === 'https:' || isLocalHostname(parsed.host)) {
        origins.add(parsed.origin);
      }
    } catch {
      // Ignore invalid APP_URL
    }
  }

  const host = extractValidatedHost(req);
  if (host) {
    if (isProd && !isLocalHostname(host)) {
      origins.add(`https://${host}`);
    } else {
      const proto = isHttpsRequest(req) ? 'https' : 'http';
      origins.add(`${proto}://${host}`);
      origins.add(`https://${host}`);
    }
  }

  if (!isProd) {
    origins.add(`http://localhost:${port}`);
    origins.add(`http://127.0.0.1:${port}`);
    origins.add(`https://localhost:${port}`);
    origins.add(`https://127.0.0.1:${port}`);
  }

  return origins;
}

export function createHttpsEnforcementMiddleware({ isProd }: { isProd: boolean }) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!isProd) {
      next();
      return;
    }

    const host = extractValidatedHost(req);
    if (!host || isLocalHostname(host)) {
      next();
      return;
    }

    if (isHttpsRequest(req)) {
      next();
      return;
    }

    if ((req.method === 'GET' || req.method === 'HEAD') && !req.path.startsWith('/api')) {
      res.redirect(308, `https://${host}${req.originalUrl}`);
      return;
    }

    res.status(403).json({ error: 'HTTPS is required.' });
  };
}

export function createCorsMiddleware({
  isProd,
  port,
  appUrl,
}: {
  isProd: boolean;
  port: number;
  appUrl: string;
}) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const originHeader = String(req.headers.origin || '').trim();
    res.setHeader('Vary', 'Origin');

    if (!originHeader) {
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
      return;
    }

    let parsedOrigin = '';
    try {
      const u = new URL(originHeader);
      if (u.protocol !== 'https:' && (isProd && !isLocalHostname(u.host))) {
        res.status(403).json({ error: 'Origin not allowed by CORS policy.' });
        return;
      }
      parsedOrigin = u.origin;
    } catch {
      res.status(403).json({ error: 'Invalid Origin header.' });
      return;
    }

    const trusted = getTrustedOrigins(req, { isProd, port, appUrl });
    if (!trusted.has(parsedOrigin)) {
      res.status(403).json({ error: 'Origin not allowed by CORS policy.' });
      return;
    }

    res.setHeader('Access-Control-Allow-Origin', parsedOrigin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Requested-With, X-File-Name, X-File-Mime',
    );
    res.setHeader('Access-Control-Max-Age', '600');

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  };
}

export function createSameOriginMutationMiddleware({
  isProd,
  port,
  appUrl,
}: {
  isProd: boolean;
  port: number;
  appUrl: string;
}) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }

    const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase().trim();
    if (fetchSite === 'cross-site') {
      res.status(403).json({ error: 'Cross-site mutation blocked.' });
      return;
    }

    const trusted = getTrustedOrigins(req, { isProd, port, appUrl });
    const originHeader = String(req.headers.origin || '').trim();
    if (originHeader) {
      try {
        const parsed = new URL(originHeader).origin;
        if (trusted.has(parsed)) {
          next();
          return;
        }
      } catch {
        res.status(403).json({ error: 'Invalid request origin.' });
        return;
      }
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }

    const refererHeader = String(req.headers.referer || '').trim();
    if (refererHeader) {
      try {
        const parsed = new URL(refererHeader).origin;
        if (trusted.has(parsed)) {
          next();
          return;
        }
      } catch {
        res.status(403).json({ error: 'Invalid request referer.' });
        return;
      }
      res.status(403).json({ error: 'Cross-origin referer blocked.' });
      return;
    }

    const authHeader = String(req.headers.authorization || '').trim();
    if (authHeader.startsWith('Bearer ')) {
      next();
      return;
    }

    res.status(403).json({ error: 'Missing required origin verification.' });
  };
}

/* ==========================================================================
   Security Headers & Strict Content Security Policy (No Unsafe Inline JS)
   ========================================================================== */

export function extractClerkFrontendOrigin(publishableKey: string): string {
  const key = String(publishableKey || '').trim();
  const match = key.match(/^pk_(?:test|live)_([A-Za-z0-9+/=_-]+)$/);
  if (!match) return '';
  try {
    const decoded = Buffer.from(match[1], 'base64')
      .toString('utf8')
      .replace(/\$+$/, '')
      .trim();
    if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(decoded)) {
      return `https://${decoded}`;
    }
  } catch {
    // Ignore malformed publishable key
  }
  return '';
}

export function createSecurityHeadersMiddleware({
  isProd,
  clerkPublishableKey,
}: {
  isProd: boolean;
  clerkPublishableKey: string;
}) {
  const clerkFapiOrigin = extractClerkFrontendOrigin(clerkPublishableKey);
  const clerkAccountPortalOrigin = clerkFapiOrigin
    ? clerkFapiOrigin.replace(/\.clerk\.accounts\.dev$/, '.accounts.dev')
    : '';
  const clerkOrigins = Array.from(
    new Set(
      [
        'https://*.clerk.accounts.dev',
        'https://clerk.accounts.dev',
        'https://*.accounts.dev',
        'https://*.clerk.com',
        'https://clerk.com',
        clerkFapiOrigin,
        clerkAccountPortalOrigin,
      ].filter(Boolean),
    ),
  ).join(' ');

  return (req: Request, res: Response, next: NextFunction): void => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=(), interest-cohort=()',
    );
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Origin-Agent-Cluster', '?1');
    res.setHeader(
      'Cross-Origin-Resource-Policy',
      req.path.startsWith('/api') ? 'same-origin' : 'same-site',
    );

    if (isProd || isHttpsRequest(req)) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    const directives = [
      `default-src 'self'`,
      `script-src 'self' ${clerkOrigins} https://challenges.cloudflare.com`,
      `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`,
      `font-src 'self' https://fonts.gstatic.com data:`,
      `img-src 'self' data: blob: https://img.clerk.com https://avatars.githubusercontent.com https://lh3.googleusercontent.com ${clerkOrigins}`,
      `connect-src 'self' ${clerkOrigins} https://challenges.cloudflare.com${!isProd ? ' ws: wss:' : ''}`,
      `frame-src 'self' ${clerkOrigins} https://challenges.cloudflare.com`,
      `worker-src 'self' blob:`,
      `object-src 'none'`,
      `base-uri 'self'`,
      `form-action 'self' ${clerkOrigins}`,
    ];

    if (isProd && isHttpsRequest(req)) {
      directives.push('upgrade-insecure-requests');
    }

    res.setHeader('Content-Security-Policy', directives.join('; '));
    next();
  };
}

/* ==========================================================================
   File Upload Validation (JSON Backups — Type, MIME, Extension & Magic Bytes)
   ========================================================================== */

const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  '',
  'application/json',
  'text/json',
  'application/x-json',
]);

const BINARY_MAGIC_SIGNATURES: Array<{ label: string; bytes: number[] }> = [
  { label: 'PNG', bytes: [0x89, 0x50, 0x4e, 0x47] },
  { label: 'JPEG', bytes: [0xff, 0xd8, 0xff] },
  { label: 'GIF', bytes: [0x47, 0x49, 0x46, 0x38] },
  { label: 'PDF', bytes: [0x25, 0x50, 0x44, 0x46] },
  { label: 'ZIP', bytes: [0x50, 0x4b, 0x03, 0x04] },
  { label: 'ELF', bytes: [0x7f, 0x45, 0x4c, 0x46] },
  { label: 'EXE', bytes: [0x4d, 0x5a] },
  { label: 'GZIP', bytes: [0x1f, 0x8b] },
  { label: 'SHEBANG', bytes: [0x23, 0x21] },
];

export interface UploadValidationResult {
  ok: boolean;
  error?: string;
  parsed?: unknown[];
}

export function validateJsonUploadBuffer(
  buffer: Buffer,
  { fileName = '', mimeType = '' }: { fileName?: string; mimeType?: string } = {},
): UploadValidationResult {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { ok: false, error: 'Uploaded file is empty.' };
  }
  if (buffer.length > 512 * 1024) {
    return { ok: false, error: 'Uploaded JSON file exceeds the 512 KB limit.' };
  }

  const cleanFileName = stripControlChars(fileName).trim();
  if (cleanFileName) {
    if (cleanFileName.includes('/') || cleanFileName.includes('\\') || cleanFileName.includes('..')) {
      return { ok: false, error: 'Invalid upload file name.' };
    }
    if (!cleanFileName.toLowerCase().endsWith('.json')) {
      return { ok: false, error: 'Only .json files are permitted for import.' };
    }
  }

  const cleanMime = String(mimeType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (!ALLOWED_UPLOAD_MIME_TYPES.has(cleanMime)) {
    return { ok: false, error: 'Unsupported file MIME type. Expected application/json.' };
  }

  for (const sig of BINARY_MAGIC_SIGNATURES) {
    if (sig.bytes.every((byte, idx) => buffer[idx] === byte)) {
      return { ok: false, error: `Rejected unexpected ${sig.label} binary file content.` };
    }
  }

  if (buffer.includes(0x00)) {
    return { ok: false, error: 'Rejected binary content (NUL bytes detected).' };
  }

  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return { ok: false, error: 'Uploaded file must be valid UTF-8 JSON text.' };
  }

  text = text.replace(/^\uFEFF/, '').trim();
  if (!text) {
    return { ok: false, error: 'Uploaded JSON file is empty.' };
  }

  if (/^<(?:!doctype|html|svg|script|xml)/i.test(text)) {
    return { ok: false, error: 'Rejected markup content; only JSON arrays are accepted.' };
  }

  if (!text.startsWith('[')) {
    return { ok: false, error: 'Expected a JSON array of saved Zeno resources.' };
  }

  try {
    const parsed = safeJsonParse<unknown>(text);
    if (!Array.isArray(parsed)) {
      return { ok: false, error: 'Expected a JSON array of saved Zeno resources.' };
    }
    if (parsed.length > 200) {
      return { ok: false, error: 'Import limit is 200 items per upload.' };
    }
    return { ok: true, parsed };
  } catch {
    return { ok: false, error: 'The uploaded file contains invalid or unsafe JSON.' };
  }
}

/* ==========================================================================
   Svix Webhook Signature Verification (Clerk Webhooks)
   ========================================================================== */

export interface WebhookVerifyResult {
  ok: boolean;
  status: number;
  error?: string;
  svixId?: string;
  payload?: Record<string, unknown>;
}

export function verifySvixWebhookSignature({
  rawBody,
  headers,
  signingSecret,
  nowSeconds = Math.floor(Date.now() / 1000),
  toleranceSeconds = 300,
}: {
  rawBody: Buffer;
  headers: Request['headers'];
  signingSecret: string;
  nowSeconds?: number;
  toleranceSeconds?: number;
}): WebhookVerifyResult {
  const secret = String(signingSecret || '').trim();
  if (!secret) {
    return { ok: false, status: 503, error: 'Webhook verification service is unavailable.' };
  }

  const svixId = String(headers['svix-id'] || '').trim();
  const svixTimestamp = String(headers['svix-timestamp'] || '').trim();
  const svixSignature = String(headers['svix-signature'] || '').trim();

  if (!svixId || !svixTimestamp || !svixSignature) {
    return { ok: false, status: 401, error: 'Missing required webhook signature headers.' };
  }

  if (!/^[a-zA-Z0-9_-]{4,120}$/.test(svixId)) {
    return { ok: false, status: 401, error: 'Invalid webhook delivery identifier.' };
  }

  const timestampSec = Number(svixTimestamp);
  if (!Number.isInteger(timestampSec) || Math.abs(nowSeconds - timestampSec) > toleranceSeconds) {
    return { ok: false, status: 401, error: 'Webhook timestamp outside allowed replay window.' };
  }

  const normalizedSecret = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  let secretBytes: Buffer;
  try {
    secretBytes = Buffer.from(normalizedSecret, 'base64');
  } catch {
    return { ok: false, status: 503, error: 'Webhook verification service is unavailable.' };
  }
  if (secretBytes.length < 16) {
    return { ok: false, status: 503, error: 'Webhook verification service is unavailable.' };
  }

  const signedContent = `${svixId}.${svixTimestamp}.${rawBody.toString('utf8')}`;
  const expectedSigB64 = crypto
    .createHmac('sha256', secretBytes)
    .update(signedContent)
    .digest('base64');
  const expectedBuf = Buffer.from(expectedSigB64, 'utf8');

  const candidateTokens = svixSignature.split(/\s+/).filter(Boolean);
  let matched = false;
  for (const token of candidateTokens) {
    const [version, sig] = token.split(',');
    if (version !== 'v1' || !sig) continue;
    const candidateBuf = Buffer.from(sig, 'utf8');
    if (candidateBuf.length === expectedBuf.length && crypto.timingSafeEqual(candidateBuf, expectedBuf)) {
      matched = true;
      break;
    }
  }

  if (!matched) {
    return { ok: false, status: 401, error: 'Invalid webhook signature.' };
  }

  try {
    const parsed = safeJsonParse<Record<string, unknown>>(rawBody.toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, status: 400, error: 'Malformed webhook JSON object.' };
    }
    return { ok: true, status: 200, svixId, payload: parsed };
  } catch {
    return { ok: false, status: 400, error: 'Invalid webhook JSON payload.' };
  }
}

/* ==========================================================================
   HMAC-Signed CAPTCHA Challenge (Anti-Bot Verification Without Leaking Answer)
   ========================================================================== */

export interface CaptchaChallenge {
  token: string;
  prompt: string;
  a: number;
  b: number;
  op: '+' | '-';
  expiresAt: number;
}

export function issueCaptchaChallenge(): CaptchaChallenge {
  const op: '+' | '-' = crypto.randomInt(0, 2) === 0 ? '+' : '-';
  const a = op === '+' ? crypto.randomInt(2, 16) : crypto.randomInt(9, 20);
  const b = op === '+' ? crypto.randomInt(1, 10) : crypto.randomInt(1, 8);
  const answer = op === '+' ? a + b : a - b;
  const nonce = crypto.randomBytes(16).toString('hex');
  const iat = Date.now();
  const exp = iat + 15 * 60 * 1000;
  const secret = getCaptchaSecret();

  const answerHash = crypto
    .createHmac('sha256', secret)
    .update(`${nonce}:${answer}:${iat}`)
    .digest('hex');

  const payload = { nonce, iat, exp, answerHash };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');

  return {
    token: `${payloadB64}.${sig}`,
    prompt: `${a} ${op} ${b}`,
    a,
    b,
    op,
    expiresAt: exp,
  };
}

export function verifyCaptchaChallenge({
  token,
  answer,
  honeypot = '',
  consumeNonce,
  minSolveDelayMs = 1200,
}: {
  token: unknown;
  answer: unknown;
  honeypot?: unknown;
  consumeNonce: (nonce: string, expiresAt: number) => boolean;
  minSolveDelayMs?: number;
}): { ok: boolean; error?: string } {
  if (String(honeypot || '').trim() !== '') {
    return { ok: false, error: 'Automated submission rejected.' };
  }

  const rawToken = String(token || '').trim();
  const dotIdx = rawToken.indexOf('.');
  if (dotIdx <= 0) {
    return { ok: false, error: 'Missing or invalid verification challenge.' };
  }

  const payloadB64 = rawToken.slice(0, dotIdx);
  const sig = rawToken.slice(dotIdx + 1);
  if (!payloadB64 || !sig) {
    return { ok: false, error: 'Missing or invalid verification challenge.' };
  }

  const secret = getCaptchaSecret();
  const expectedSig = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedSigBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedSigBuf.length || !crypto.timingSafeEqual(sigBuf, expectedSigBuf)) {
    return { ok: false, error: 'Verification token signature check failed.' };
  }

  let decoded: { nonce?: unknown; iat?: unknown; exp?: unknown; answerHash?: unknown };
  try {
    decoded = safeJsonParse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, error: 'Malformed verification challenge payload.' };
  }

  const nonce = String(decoded.nonce || '');
  const iat = Number(decoded.iat);
  const exp = Number(decoded.exp);
  const expectedAnswerHash = String(decoded.answerHash || '');

  if (!/^[a-f0-9]{32}$/.test(nonce) || !Number.isFinite(iat) || !Number.isFinite(exp)) {
    return { ok: false, error: 'Invalid verification challenge metadata.' };
  }

  const now = Date.now();
  if (now > exp) {
    return { ok: false, error: 'Verification challenge expired. Refresh and solve the new check.' };
  }
  if (now - iat < minSolveDelayMs) {
    return { ok: false, error: 'Please complete the human verification check before submitting.' };
  }

  const numericAnswer = Number(String(answer ?? '').trim());
  if (!Number.isInteger(numericAnswer) || numericAnswer < 0 || numericAnswer > 100) {
    return { ok: false, error: 'Incorrect human verification answer.' };
  }

  const candidateHash = crypto
    .createHmac('sha256', secret)
    .update(`${nonce}:${numericAnswer}:${iat}`)
    .digest('hex');

  const candBuf = Buffer.from(candidateHash, 'utf8');
  const expBuf = Buffer.from(expectedAnswerHash, 'utf8');
  if (candBuf.length !== expBuf.length || !crypto.timingSafeEqual(candBuf, expBuf)) {
    return { ok: false, error: 'Incorrect human verification answer.' };
  }

  const freshNonce = consumeNonce(nonce, exp);
  if (!freshNonce) {
    return { ok: false, error: 'Verification challenge was already used. Refresh to try again.' };
  }

  return { ok: true };
}

/* ==========================================================================
   Runtime HTML Meta Injection (Clerk Public Key + Initial CAPTCHA Seed)
   ========================================================================== */

export function injectRuntimePageMeta(
  html: string,
  {
    clerkPublishableKey,
    serverConfigured,
    captchaChallenge,
  }: {
    clerkPublishableKey: string;
    serverConfigured: boolean;
    captchaChallenge: CaptchaChallenge;
  },
): string {
  const gaId = (process.env.VITE_GA_MEASUREMENT_ID || process.env.GA_MEASUREMENT_ID || '').trim();
  const tags = [
    `<meta name="zeno-clerk-pk" content="${escapeHtmlAttr(clerkPublishableKey)}" />`,
    `<meta name="zeno-server-auth" content="${serverConfigured ? '1' : '0'}" />`,
    `<meta name="zeno-captcha-seed" content="${escapeHtmlAttr(JSON.stringify(captchaChallenge))}" />`,
    ...(gaId ? [`<meta name="zeno-ga-id" content="${escapeHtmlAttr(gaId)}" />`] : []),
  ].join('\n    ');

  if (html.includes('</head>')) {
    return html.replace('</head>', `    ${tags}\n  </head>`);
  }
  return html;
}

/* ==========================================================================
   Server Error & Middleware Stack-Trace Sanitization
   ========================================================================== */

export interface SanitizedClientError {
  status: number;
  message: string;
  code: string;
}

const SAFE_HTTP_STATUS_MESSAGES: Record<number, { message: string; code: string }> = {
  400: { message: 'Bad request.', code: 'BAD_REQUEST' },
  401: { message: 'Authentication required.', code: 'UNAUTHORIZED' },
  403: { message: 'Forbidden.', code: 'FORBIDDEN' },
  404: { message: 'Resource not found.', code: 'NOT_FOUND' },
  405: { message: 'Method not allowed.', code: 'METHOD_NOT_ALLOWED' },
  408: { message: 'Request timed out.', code: 'REQUEST_TIMEOUT' },
  413: { message: 'Request payload exceeds allowed size limit.', code: 'PAYLOAD_TOO_LARGE' },
  415: { message: 'Unsupported request encoding or media type.', code: 'UNSUPPORTED_MEDIA_TYPE' },
  422: { message: 'Unprocessable request.', code: 'UNPROCESSABLE_ENTITY' },
  429: { message: 'Too many requests. Please try again later.', code: 'RATE_LIMITED' },
  500: { message: 'Internal server error.', code: 'INTERNAL_ERROR' },
  502: { message: 'Upstream service unavailable.', code: 'BAD_GATEWAY' },
  503: { message: 'Service temporarily unavailable.', code: 'SERVICE_UNAVAILABLE' },
  504: { message: 'Gateway timeout. Request took too long to complete.', code: 'GATEWAY_TIMEOUT' },
};

const DIAGNOSTIC_RESPONSE_HEADERS = [
  'x-powered-by',
  'x-clerk-auth-reason',
  'x-clerk-auth-message',
  'x-clerk-auth-status',
  'x-clerk-debug',
];

export function isJsonErrorPreferred(req: Request): boolean {
  const pathStr = String(req.path || req.originalUrl || '');
  if (pathStr.startsWith('/api') || pathStr.startsWith('/catalog')) {
    return true;
  }
  const accept = String(req.headers.accept || '').toLowerCase();
  return accept.includes('application/json') && !accept.includes('text/html');
}

export function sanitizeServerError(err: unknown): SanitizedClientError {
  const errObj = (err && typeof err === 'object' ? err : {}) as {
    type?: unknown;
    status?: unknown;
    statusCode?: unknown;
    code?: unknown;
  };
  const errType = typeof errObj.type === 'string' ? errObj.type : '';
  const errCode = typeof errObj.code === 'string' ? errObj.code : '';
  const rawStatus =
    typeof errObj.status === 'number'
      ? errObj.status
      : typeof errObj.statusCode === 'number'
        ? errObj.statusCode
        : undefined;

  if (errType === 'entity.too.large' || errType === 'parameters.too.many' || rawStatus === 413) {
    return {
      status: 413,
      message: 'Request payload exceeds allowed size limit.',
      code: 'PAYLOAD_TOO_LARGE',
    };
  }

  if (errType === 'entity.parse.failed' || (err instanceof SyntaxError && rawStatus === 400)) {
    return {
      status: 400,
      message: 'Malformed JSON request body.',
      code: 'MALFORMED_JSON',
    };
  }

  if (errType === 'encoding.unsupported' || errType === 'charset.unsupported' || rawStatus === 415) {
    return {
      status: 415,
      message: 'Unsupported request encoding or media type.',
      code: 'UNSUPPORTED_MEDIA_TYPE',
    };
  }

  if (errType === 'request.aborted' || errType === 'request.size.invalid') {
    return {
      status: 400,
      message: 'Incomplete or invalid request body.',
      code: 'INVALID_REQUEST_BODY',
    };
  }

  if (err instanceof URIError) {
    return {
      status: 400,
      message: 'Malformed request URL.',
      code: 'MALFORMED_URL',
    };
  }

  if (rawStatus === 408 || errCode === 'ETIMEDOUT') {
    return {
      status: 408,
      message: 'Request timed out.',
      code: 'REQUEST_TIMEOUT',
    };
  }

  if (rawStatus && rawStatus >= 400 && rawStatus < 500 && SAFE_HTTP_STATUS_MESSAGES[rawStatus]) {
    const safe = SAFE_HTTP_STATUS_MESSAGES[rawStatus];
    return {
      status: rawStatus,
      message: safe.message,
      code: safe.code,
    };
  }

  if (rawStatus === 503 || rawStatus === 504) {
    const safe = SAFE_HTTP_STATUS_MESSAGES[rawStatus];
    return {
      status: rawStatus,
      message: safe.message,
      code: safe.code,
    };
  }

  return {
    status: 500,
    message: 'Internal server error.',
    code: 'INTERNAL_ERROR',
  };
}

export function redactSensitiveLogText(raw: unknown): string {
  return String(raw || '')
    .replace(/(?:sk|pk|whsec)_(?:live|test)_[A-Za-z0-9+/=_-]{8,}/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [REDACTED_TOKEN]')
    .replace(/([?&](?:key|token|secret|password|apikey)=)[^&\s]+/gi, '$1[REDACTED]');
}

export function stripDiagnosticHeadersMiddleware() {
  return (_req: Request, res: Response, next: NextFunction): void => {
    const origWriteHead = res.writeHead.bind(res);
    res.writeHead = ((...args: Parameters<Response['writeHead']>) => {
      for (const header of DIAGNOSTIC_RESPONSE_HEADERS) {
        if (res.hasHeader(header)) {
          res.removeHeader(header);
        }
      }
      return origWriteHead(...args);
    }) as Response['writeHead'];
    next();
  };
}

export function createUrlValidationMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    const rawUrl = String(req.url || '/');
    const queryIdx = rawUrl.indexOf('?');
    const rawPath = queryIdx === -1 ? rawUrl : rawUrl.slice(0, queryIdx);

    if (rawPath.includes('\0') || /%00/i.test(rawPath)) {
      res.setHeader('Cache-Control', 'no-store');
      if (isJsonErrorPreferred(req)) {
        res.status(400).json({ error: 'Malformed request URL.' });
      } else {
        res.status(400).type('text/plain').send('Malformed request URL.');
      }
      return;
    }

    try {
      decodeURIComponent(rawPath);
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      if (isJsonErrorPreferred(req)) {
        res.status(400).json({ error: 'Malformed request URL.' });
      } else {
        res.status(400).type('text/plain').send('Malformed request URL.');
      }
      return;
    }

    next();
  };
}

export function createSafeMiddlewareWrapper(
  middleware: (req: Request, res: Response, next: NextFunction) => unknown,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    try {
      const result = middleware(req, res, next);
      if (result && typeof (result as Promise<unknown>).catch === 'function') {
        (result as Promise<unknown>).catch((err: unknown) => next(err));
      }
    } catch (err) {
      next(err);
    }
  };
}

const DEV_BLOCKED_PATH_PATTERNS = [
  /^\/server(?:\.ts|\/|$)/i,
  /^\/data(?:\/|$)/i,
  /^\/@fs(?:\/|$)/i,
  /^\/__open-in-editor(?:\/|$)/i,
  /^\/(?:package(?:-lock)?|tsconfig|metadata)\.json$/i,
  /^\/vite\.config\.[a-z]+$/i,
  /(?:^|\/)\.(?!well-known(?:\/|$))/i,
];

const PUBLIC_CATALOG_DATA_PATHS = new Set([
  '/data/icons.json',
  '/data/fonts.json',
  '/data/colors.json',
  '/data/open-source.json',
]);

export function createDevPathGuardMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    const pathStr = String(req.path || '/');
    if (pathStr.startsWith('/node_modules/.vite/') || PUBLIC_CATALOG_DATA_PATHS.has(pathStr)) {
      next();
      return;
    }
    const isBlocked = DEV_BLOCKED_PATH_PATTERNS.some((pattern) => pattern.test(pathStr));
    if (isBlocked) {
      res.setHeader('Cache-Control', 'no-store');
      if (isJsonErrorPreferred(req)) {
        res.status(404).json({ error: 'Resource not found.' });
      } else {
        res.status(404).type('text/plain').send('Not found');
      }
      return;
    }
    next();
  };
}

interface ConnectLayer {
  route?: string;
  handle?: unknown;
}

interface ConnectServerLike {
  (req: Request, res: Response, next: NextFunction): void;
  stack?: ConnectLayer[];
}

export function hardenViteMiddleware(viteMiddlewares: ConnectServerLike) {
  // Strip Vite's built-in stack-trace error overlay middleware and editor-launch middleware
  // so any middleware error flows to Express's sanitized global error handler instead.
  if (Array.isArray(viteMiddlewares.stack)) {
    viteMiddlewares.stack = viteMiddlewares.stack.filter((layer) => {
      const fn = layer?.handle;
      if (!fn) return false;
      if (typeof fn === 'function') {
        if (fn.length === 4) return false;
        if (fn.name === 'viteErrorMiddleware' || fn.name === 'launchEditorMiddleware') return false;
      }
      return true;
    });
  }

  return (req: Request, res: Response, next: NextFunction): void => {
    const origWriteHead = res.writeHead.bind(res);
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    let restored = false;
    let interceptedStatus = 0;

    const restore = (): void => {
      if (restored) return;
      restored = true;
      res.writeHead = origWriteHead;
      res.write = origWrite;
      res.end = origEnd;
    };

    res.writeHead = ((statusCode: number, ...rest: unknown[]) => {
      if (statusCode >= 400) {
        interceptedStatus = statusCode;
        res.statusCode = statusCode;
        return res;
      }
      return (origWriteHead as (...args: unknown[]) => Response)(statusCode, ...rest);
    }) as Response['writeHead'];

    res.write = ((chunk: unknown, ...rest: unknown[]) => {
      if (interceptedStatus >= 400 || res.statusCode >= 400) {
        interceptedStatus = interceptedStatus || res.statusCode;
        return true;
      }
      return (origWrite as (...args: unknown[]) => boolean)(chunk, ...rest);
    }) as Response['write'];

    res.end = ((...args: unknown[]) => {
      const effectiveStatus = interceptedStatus || res.statusCode;
      restore();
      if (effectiveStatus >= 400) {
        const mapped =
          SAFE_HTTP_STATUS_MESSAGES[effectiveStatus] ||
          (effectiveStatus >= 500
            ? SAFE_HTTP_STATUS_MESSAGES[500]
            : SAFE_HTTP_STATUS_MESSAGES[400]);
        const safeStatus =
          SAFE_HTTP_STATUS_MESSAGES[effectiveStatus] ? effectiveStatus : effectiveStatus >= 500 ? 500 : 400;

        res.removeHeader('Content-Length');
        res.removeHeader('Content-Encoding');
        res.removeHeader('ETag');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.statusCode = safeStatus;

        if (isJsonErrorPreferred(req)) {
          const body = JSON.stringify({ error: mapped.message });
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          return origEnd(body);
        }

        const body = mapped.message;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        return origEnd(body);
      }
      return (origEnd as (...endArgs: unknown[]) => Response)(...args);
    }) as Response['end'];

    try {
      viteMiddlewares(req, res, (err?: unknown) => {
        restore();
        if (err) {
          next(err);
          return;
        }
        next();
      });
    } catch (err) {
      restore();
      next(err);
    }
  };
}

export function createSanitizedErrorHandler({ isProd }: { isProd: boolean }) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    const sanitized = sanitizeServerError(err);

    if (!isProd && sanitized.status >= 500) {
      const errObj = err as { message?: unknown; stack?: unknown } | null;
      const summary = redactSensitiveLogText(errObj?.stack || errObj?.message || 'Unknown error');
      console.error(`[Server Error] ${req.method} ${req.path} -> ${sanitized.status} (${sanitized.code})\n${summary}`);
    } else if (sanitized.status >= 500) {
      console.error(`[Server Error] ${req.method} ${req.path} -> ${sanitized.status} (${sanitized.code})`);
    }

    if (res.headersSent) {
      if (!res.writableEnded) {
        res.end();
      }
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (isJsonErrorPreferred(req)) {
      res.status(sanitized.status).json({ error: sanitized.message });
      return;
    }

    res.status(sanitized.status).type('text/plain').send(sanitized.message);
  };
}

