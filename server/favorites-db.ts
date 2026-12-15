import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {
  isSafeResourceUrl,
  safeJsonParse,
  sanitizeItemId,
  sanitizePlainText,
} from './security.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'zeno-favorites.db');
if (!DB_PATH.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Resolved database path escapes data directory.');
}

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export interface SanitizedFavorite {
  id: string;
  name: string;
  category: string;
  description: string;
  url: string;
  secondaryUrl: string;
  secondaryLabel: string;
  license: string;
  tags: string[];
  colors?: string[];
  savedAt: string;
}

export interface ResourceSubmissionRecord {
  id: string;
  userId: string;
  userEmail: string;
  name: string;
  category: string;
  url: string;
  license: string;
  tags: string[];
  description: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface AdminAuditLogRecord {
  id: number;
  actorUserId: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  details: Record<string, unknown>;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
}

const ALLOWED_SUBMISSION_CATEGORIES = new Set([
  'Icons',
  'Fonts & Typography',
  'Colors & Gradients',
  'Open Source',
]);

export function sanitizeFavoriteItem(raw: unknown): SanitizedFavorite | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const item = raw as Record<string, unknown>;
  const id = sanitizeItemId(item.id);
  const name = sanitizePlainText(item.name, 120);
  const url = String(item.url || '#').trim().slice(0, 500);

  if (!id || !name || !isSafeResourceUrl(url, { allowRelative: true, requireHttps: true })) {
    return null;
  }

  const secondaryUrlRaw = String(item.secondaryUrl || '').trim().slice(0, 500);
  const secondaryUrl = isSafeResourceUrl(secondaryUrlRaw, { allowRelative: false, requireHttps: true })
    ? secondaryUrlRaw
    : '';

  const tags = Array.isArray(item.tags)
    ? item.tags
        .map((t) => sanitizePlainText(t, 40).toLowerCase())
        .filter(Boolean)
        .slice(0, 8)
    : [];

  const colors = Array.isArray(item.colors)
    ? item.colors
        .filter((c): c is string => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c))
        .slice(0, 8)
    : undefined;

  const savedAtRaw = typeof item.savedAt === 'string' ? item.savedAt.trim() : '';
  const savedAt =
    savedAtRaw && !Number.isNaN(Date.parse(savedAtRaw)) ? new Date(savedAtRaw).toISOString() : new Date().toISOString();

  return {
    id,
    name,
    category: sanitizePlainText(item.category || 'Resource', 60) || 'Resource',
    description: sanitizePlainText(item.description || '', 400),
    url,
    secondaryUrl,
    secondaryLabel: sanitizePlainText(item.secondaryLabel || '', 40),
    license: sanitizePlainText(item.license || '', 60),
    tags,
    ...(colors && colors.length ? { colors } : {}),
    savedAt,
  };
}

export function createDatabaseBackup(): string | null {
  try {
    const backupDir = path.join(DATA_DIR, 'backups');
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
    }
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.join(backupDir, `zeno-favorites-backup-${timestamp}.db`);
    fs.copyFileSync(DB_PATH, backupPath);

    const files = fs
      .readdirSync(backupDir)
      .filter((f) => f.startsWith('zeno-favorites-backup-') && f.endsWith('.db'))
      .sort()
      .reverse();
    if (files.length > 10) {
      for (const oldFile of files.slice(10)) {
        try {
          fs.unlinkSync(path.join(backupDir, oldFile));
        } catch {
          // ignore
        }
      }
    }
    return backupPath;
  } catch (err) {
    if (process.env.NODE_ENV !== 'production') {
      console.error('Database backup failed:', err);
    }
    return null;
  }
}

let initialized = false;

export function initFavoritesDatabase(): void {
  if (initialized) return;
  createDatabaseBackup();
  initialized = true;

  db.exec(`
    CREATE TABLE IF NOT EXISTS user_favorite (
      user_id TEXT NOT NULL,
      item_id TEXT NOT NULL,
      payload TEXT NOT NULL,
      saved_at TEXT NOT NULL,
      PRIMARY KEY (user_id, item_id)
    );
    CREATE INDEX IF NOT EXISTS idx_user_favorite_saved_at
      ON user_favorite (user_id, saved_at DESC);

    CREATE TABLE IF NOT EXISTS resource_submissions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_email TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      url TEXT NOT NULL,
      license TEXT NOT NULL,
      tags_json TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      reviewed_by TEXT,
      reviewed_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_submissions_user_created
      ON resource_submissions (user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_submissions_status_created
      ON resource_submissions (status, created_at DESC);

    CREATE TABLE IF NOT EXISTS admin_roles (
      user_id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      granted_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id TEXT NOT NULL,
      actor_email TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      details_json TEXT NOT NULL,
      ip_address TEXT NOT NULL,
      user_agent TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audit_logs_created
      ON admin_audit_logs (created_at DESC, id DESC);

    CREATE TABLE IF NOT EXISTS processed_webhooks (
      svix_id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      processed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS used_captcha_nonces (
      nonce TEXT PRIMARY KEY,
      expires_at INTEGER NOT NULL
    );
  `);

  initialized = true;
}

export function listUserFavorites(userId: string): SanitizedFavorite[] {
  const rows = db
    .prepare('SELECT payload FROM user_favorite WHERE user_id = ? ORDER BY saved_at DESC LIMIT 200')
    .all(userId) as Array<{ payload: string }>;

  const result: SanitizedFavorite[] = [];
  for (const row of rows) {
    try {
      const parsed = safeJsonParse<unknown>(row.payload);
      const clean = sanitizeFavoriteItem(parsed);
      if (clean) result.push(clean);
    } catch {
      // Skip corrupted entries
    }
  }
  return result;
}

export function replaceUserFavorites(userId: string, items: SanitizedFavorite[]): SanitizedFavorite[] {
  const capped = items.slice(0, 200);
  const deleteStmt = db.prepare('DELETE FROM user_favorite WHERE user_id = ?');
  const insertStmt = db.prepare(
    'INSERT OR REPLACE INTO user_favorite (user_id, item_id, payload, saved_at) VALUES (?, ?, ?, ?)',
  );

  const tx = db.transaction((entries: SanitizedFavorite[]) => {
    deleteStmt.run(userId);
    for (const entry of entries) {
      insertStmt.run(userId, entry.id, JSON.stringify(entry), entry.savedAt);
    }
  });

  tx(capped);
  return listUserFavorites(userId);
}

export function mergeUserFavorites(userId: string, incoming: SanitizedFavorite[]): SanitizedFavorite[] {
  const capped = incoming.slice(0, 200);
  const upsertStmt = db.prepare(
    'INSERT OR IGNORE INTO user_favorite (user_id, item_id, payload, saved_at) VALUES (?, ?, ?, ?)',
  );

  const tx = db.transaction((entries: SanitizedFavorite[]) => {
    for (const entry of entries) {
      upsertStmt.run(userId, entry.id, JSON.stringify(entry), entry.savedAt);
    }
  });

  tx(capped);
  return listUserFavorites(userId);
}

export function deleteUserFavorite(userId: string, itemId: string): boolean {
  const info = db
    .prepare('DELETE FROM user_favorite WHERE user_id = ? AND item_id = ?')
    .run(userId, itemId);
  return info.changes > 0;
}

export function purgeUserData(userId: string): { deletedFavorites: number; deletedSubmissions: number } {
  const cleanId = sanitizePlainText(userId, 160);
  if (!cleanId) return { deletedFavorites: 0, deletedSubmissions: 0 };
  const tx = db.transaction(() => {
    const favInfo = db.prepare('DELETE FROM user_favorite WHERE user_id = ?').run(cleanId);
    const subInfo = db.prepare('DELETE FROM resource_submissions WHERE user_id = ?').run(cleanId);
    db.prepare('DELETE FROM admin_roles WHERE user_id = ?').run(cleanId);
    return {
      deletedFavorites: favInfo.changes,
      deletedSubmissions: subInfo.changes,
    };
  });
  return tx();
}

/* ==========================================================================
   CAPTCHA Nonce Replay Guard
   ========================================================================== */

export function consumeCaptchaNonce(nonce: string, expiresAt: number): boolean {
  const now = Date.now();
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM used_captcha_nonces WHERE expires_at < ?').run(now);
    const info = db
      .prepare('INSERT OR IGNORE INTO used_captcha_nonces (nonce, expires_at) VALUES (?, ?)')
      .run(nonce, expiresAt);
    return info.changes === 1;
  });
  return tx();
}

/* ==========================================================================
   Webhook Replay Deduplication
   ========================================================================== */

export function claimWebhookDeliveryId(svixId: string, eventType: string): boolean {
  const info = db
    .prepare('INSERT OR IGNORE INTO processed_webhooks (svix_id, event_type, processed_at) VALUES (?, ?, ?)')
    .run(svixId, sanitizePlainText(eventType, 80), new Date().toISOString());
  return info.changes === 1;
}

/* ==========================================================================
   Resource Submissions (User-Scoped IDOR Prevention + Moderation)
   ========================================================================== */

export function sanitizeSubmissionInput(raw: unknown): {
  ok: boolean;
  error?: string;
  data?: {
    name: string;
    category: string;
    url: string;
    license: string;
    tags: string[];
    description: string;
  };
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid submission payload.' };
  }
  const obj = raw as Record<string, unknown>;
  const name = sanitizePlainText(obj.name, 100);
  const category = sanitizePlainText(obj.category, 60);
  const url = String(obj.url || '').trim().slice(0, 500);
  const license = sanitizePlainText(obj.license || '', 60) || 'Verify before merge';
  const description = sanitizePlainText(obj.description, 240);

  if (name.length < 2) {
    return { ok: false, error: 'Resource name must be at least 2 characters.' };
  }
  if (!ALLOWED_SUBMISSION_CATEGORIES.has(category)) {
    return { ok: false, error: 'Select a valid resource category.' };
  }
  if (!isSafeResourceUrl(url, { allowRelative: false, requireHttps: true })) {
    return { ok: false, error: 'Provide a valid public https:// resource URL.' };
  }
  if (description.length < 20) {
    return { ok: false, error: 'Description must be at least 20 characters.' };
  }

  const tags = Array.isArray(obj.tags)
    ? obj.tags
        .map((t) => sanitizePlainText(t, 32).toLowerCase())
        .filter(Boolean)
        .slice(0, 6)
    : [];

  return {
    ok: true,
    data: { name, category, url, license, tags, description },
  };
}

function mapSubmissionRow(row: {
  id: string;
  user_id: string;
  user_email: string;
  name: string;
  category: string;
  url: string;
  license: string;
  tags_json: string;
  description: string;
  status: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}): ResourceSubmissionRecord {
  let tags: string[] = [];
  try {
    const parsed = safeJsonParse<unknown>(row.tags_json);
    if (Array.isArray(parsed)) {
      tags = parsed.map((t) => String(t)).slice(0, 6);
    }
  } catch {
    tags = [];
  }
  const status =
    row.status === 'approved' || row.status === 'rejected' ? row.status : 'pending';
  return {
    id: row.id,
    userId: row.user_id,
    userEmail: row.user_email,
    name: row.name,
    category: row.category,
    url: row.url,
    license: row.license,
    tags,
    description: row.description,
    status,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    createdAt: row.created_at,
  };
}

export function createResourceSubmission({
  userId,
  userEmail,
  input,
}: {
  userId: string;
  userEmail: string;
  input: {
    name: string;
    category: string;
    url: string;
    license: string;
    tags: string[];
    description: string;
  };
}): ResourceSubmissionRecord {
  const id = `sub_${crypto.randomBytes(8).toString('hex')}`;
  const createdAt = new Date().toISOString();
  const cleanEmail = sanitizePlainText(userEmail, 160);

  db.prepare(
    `INSERT INTO resource_submissions
      (id, user_id, user_email, name, category, url, license, tags_json, description, status, reviewed_by, reviewed_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, ?)`,
  ).run(
    id,
    userId,
    cleanEmail,
    input.name,
    input.category,
    input.url,
    input.license,
    JSON.stringify(input.tags),
    input.description,
    createdAt,
  );

  return {
    id,
    userId,
    userEmail: cleanEmail,
    name: input.name,
    category: input.category,
    url: input.url,
    license: input.license,
    tags: input.tags,
    description: input.description,
    status: 'pending',
    reviewedBy: null,
    reviewedAt: null,
    createdAt,
  };
}

export function listUserSubmissions(userId: string): ResourceSubmissionRecord[] {
  const rows = db
    .prepare(
      'SELECT * FROM resource_submissions WHERE user_id = ? ORDER BY created_at DESC LIMIT 50',
    )
    .all(userId) as Array<Parameters<typeof mapSubmissionRow>[0]>;
  return rows.map(mapSubmissionRow);
}

export function deleteUserOwnedSubmission(userId: string, submissionId: string): boolean {
  const info = db
    .prepare('DELETE FROM resource_submissions WHERE id = ? AND user_id = ?')
    .run(submissionId, userId);
  return info.changes > 0;
}

export function listAllSubmissionsForAdmin(): ResourceSubmissionRecord[] {
  const rows = db
    .prepare('SELECT * FROM resource_submissions ORDER BY created_at DESC LIMIT 100')
    .all() as Array<Parameters<typeof mapSubmissionRow>[0]>;
  return rows.map(mapSubmissionRow);
}

export function updateSubmissionStatusByAdmin(
  submissionId: string,
  status: 'approved' | 'rejected',
  reviewerUserId: string,
): ResourceSubmissionRecord | null {
  const reviewedAt = new Date().toISOString();
  const info = db
    .prepare(
      'UPDATE resource_submissions SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?',
    )
    .run(status, reviewerUserId, reviewedAt, submissionId);

  if (info.changes === 0) return null;
  const row = db
    .prepare('SELECT * FROM resource_submissions WHERE id = ?')
    .get(submissionId) as Parameters<typeof mapSubmissionRow>[0] | undefined;
  return row ? mapSubmissionRow(row) : null;
}

export function deleteSubmissionByAdmin(submissionId: string): boolean {
  const info = db.prepare('DELETE FROM resource_submissions WHERE id = ?').run(submissionId);
  return info.changes > 0;
}

export interface PublicSubmissionRecord {
  id: string;
  name: string;
  category: string;
  url: string;
  license: string;
  tags: string[];
  description: string;
  reviewedAt: string | null;
  createdAt: string;
}

export function listPublicApprovedSubmissions(limit = 100): PublicSubmissionRecord[] {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  const rows = db
    .prepare(
      `SELECT id, name, category, url, license, tags_json, description, reviewed_at, created_at
       FROM resource_submissions
       WHERE status = 'approved'
       ORDER BY COALESCE(reviewed_at, created_at) DESC
       LIMIT ?`,
    )
    .all(safeLimit) as Array<{
    id: string;
    name: string;
    category: string;
    url: string;
    license: string;
    tags_json: string;
    description: string;
    reviewed_at: string | null;
    created_at: string;
  }>;

  return rows
    .filter((row) => isSafeResourceUrl(row.url, { allowRelative: false, requireHttps: true }))
    .map((row) => {
      let tags: string[] = [];
      try {
        const parsed = safeJsonParse<unknown>(row.tags_json);
        if (Array.isArray(parsed)) {
          tags = parsed.map((t) => sanitizePlainText(t, 32).toLowerCase()).filter(Boolean).slice(0, 6);
        }
      } catch {
        tags = [];
      }
      return {
        id: row.id,
        name: row.name,
        category: row.category,
        url: row.url,
        license: row.license,
        tags,
        description: row.description,
        reviewedAt: row.reviewed_at,
        createdAt: row.created_at,
      };
    });
}

/* ==========================================================================
   Admin Roles & Immutable Audit Logging
   ========================================================================== */

export function hasAnyPersistedAdmin(): boolean {
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM admin_roles').get() as { cnt: number };
  return (row?.cnt || 0) > 0;
}

export function isUserPersistedAdmin(userId: string): boolean {
  const row = db
    .prepare('SELECT 1 AS ok FROM admin_roles WHERE user_id = ? LIMIT 1')
    .get(userId) as { ok?: number } | undefined;
  return Boolean(row?.ok);
}

export function claimInitialAdminRole(userId: string, email: string): boolean {
  const tx = db.transaction(() => {
    const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM admin_roles').get() as { cnt: number };
    if ((countRow?.cnt || 0) > 0) return false;
    db.prepare(
      'INSERT INTO admin_roles (user_id, email, granted_by, created_at) VALUES (?, ?, ?, ?)',
    ).run(userId, sanitizePlainText(email, 160), 'first-run-bootstrap', new Date().toISOString());
    return true;
  });
  return tx();
}

export function recordAdminAuditLog({
  actorUserId,
  actorEmail,
  action,
  targetType,
  targetId,
  details = {},
  ipAddress = '',
  userAgent = '',
}: {
  actorUserId: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  details?: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
}): AdminAuditLogRecord {
  const createdAt = new Date().toISOString();
  const cleanEmail = sanitizePlainText(actorEmail, 160);
  const cleanAction = sanitizePlainText(action, 80);
  const cleanTargetType = sanitizePlainText(targetType, 60);
  const cleanTargetId = sanitizePlainText(targetId, 120);
  const cleanIp = sanitizePlainText(ipAddress, 80);
  const cleanUa = sanitizePlainText(userAgent, 220);

  const info = db
    .prepare(
      `INSERT INTO admin_audit_logs
        (actor_user_id, actor_email, action, target_type, target_id, details_json, ip_address, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      actorUserId,
      cleanEmail,
      cleanAction,
      cleanTargetType,
      cleanTargetId,
      JSON.stringify(details),
      cleanIp,
      cleanUa,
      createdAt,
    );

  return {
    id: Number(info.lastInsertRowid),
    actorUserId,
    actorEmail: cleanEmail,
    action: cleanAction,
    targetType: cleanTargetType,
    targetId: cleanTargetId,
    details,
    ipAddress: cleanIp,
    userAgent: cleanUa,
    createdAt,
  };
}

export function listAdminAuditLogs(limit = 100): AdminAuditLogRecord[] {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  const rows = db
    .prepare('SELECT * FROM admin_audit_logs ORDER BY id DESC LIMIT ?')
    .all(safeLimit) as Array<{
    id: number;
    actor_user_id: string;
    actor_email: string;
    action: string;
    target_type: string;
    target_id: string;
    details_json: string;
    ip_address: string;
    user_agent: string;
    created_at: string;
  }>;

  return rows.map((row) => {
    let details: Record<string, unknown> = {};
    try {
      const parsed = safeJsonParse<unknown>(row.details_json);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        details = parsed as Record<string, unknown>;
      }
    } catch {
      details = {};
    }
    return {
      id: row.id,
      actorUserId: row.actor_user_id,
      actorEmail: row.actor_email,
      action: row.action,
      targetType: row.target_type,
      targetId: row.target_id,
      details,
      ipAddress: row.ip_address,
      userAgent: row.user_agent,
      createdAt: row.created_at,
    };
  });
}
