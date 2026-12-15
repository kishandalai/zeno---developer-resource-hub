import fs from 'node:fs';
import path from 'node:path';
import { listPublicApprovedSubmissions } from './favorites-db.ts';
import { isSafeResourceUrl, safeJsonParse, sanitizeItemId, sanitizePlainText } from './security.ts';

export type ApprovedCategory =
  | 'Icons'
  | 'Fonts & Typography'
  | 'Colors & Gradients'
  | 'Open Source';

export type VerificationStatus = 'verified' | 'community' | 'unverified';

export type UpstreamStatus =
  | 'live'
  | 'cached'
  | 'rate-limited'
  | 'fallback'
  | 'unconfigured';

export interface UpstreamMetadata {
  stars?: number;
  forks?: number;
  repoUpdatedAt?: string;
  repoLicense?: string;
  latestVersion?: string;
  npmUpdatedAt?: string;
  fetchedAt?: string;
}

export interface NormalizedResource {
  id: string;
  name: string;
  category: ApprovedCategory;
  subCategory: string;
  language?: string;
  description: string;
  url: string;
  docsUrl: string;
  secondaryUrl?: string;
  secondaryLabel?: string;
  license: string;
  attribution: string;
  source: string;
  tags: string[];
  featured: boolean;
  addedDate: string;
  lastUpdated: string;
  verified: boolean;
  verificationStatus: VerificationStatus;
  githubRepo?: string;
  npmPackage?: string;
  fontsourceId?: string;
  googleFamily?: string;
  weights?: number[];
  fallback?: string;
  recommendedPair?: string;
  colors?: string[];
  upstreamMeta?: UpstreamMetadata;
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  hasPrev: boolean;
  hasNext: boolean;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  storedAt: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'public', 'data');
const REQUEST_TIMEOUT_MS = 6000;
const MAX_CACHE_ENTRIES = 400;
const USER_AGENT = 'Zeno-Developer-Toolkit/1.0 (https://zeno.dev)';

const ALLOWED_GITHUB_REPO_RE = /^[a-zA-Z0-9._-]{1,80}\/[a-zA-Z0-9._-]{1,100}$/;
const ALLOWED_NPM_PACKAGE_RE = /^(?:@[a-z0-9-~][a-z0-9-._~]{0,60}\/)?[a-z0-9-~][a-z0-9-._~]{0,120}$/;

const inflightRequests = new Map<string, Promise<unknown>>();
const responseCache = new Map<string, CacheEntry<unknown>>();
const upstreamCooldownUntil = new Map<string, number>();

interface CuratedDatasetCache {
  mtimeKey: string;
  resources: NormalizedResource[];
  rawIcons: {
    libraries: Array<Record<string, unknown>>;
    icons: Array<Record<string, unknown>>;
  };
  rawFonts: {
    googleFonts: Array<Record<string, unknown>>;
    resources: Array<Record<string, unknown>>;
  };
  rawColors: {
    palettes: Array<Record<string, unknown>>;
    resources: Array<Record<string, unknown>>;
  };
  rawOpenSource: {
    projects: Array<Record<string, unknown>>;
  };
}

let curatedCache: CuratedDatasetCache | null = null;

function pruneCacheIfNeeded(): void {
  const now = Date.now();
  for (const [key, entry] of responseCache.entries()) {
    if (entry.expiresAt <= now) {
      responseCache.delete(key);
    }
  }
  while (responseCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = responseCache.keys().next().value;
    if (!oldestKey) break;
    responseCache.delete(oldestKey);
  }
}

function getCached<T>(key: string): { hit: true; value: T; storedAt: string } | { hit: false } {
  const entry = responseCache.get(key) as CacheEntry<T> | undefined;
  if (!entry) return { hit: false };
  if (entry.expiresAt <= Date.now()) {
    responseCache.delete(key);
    return { hit: false };
  }
  return { hit: true, value: entry.value, storedAt: entry.storedAt };
}

function setCached<T>(key: string, value: T, ttlMs: number): string {
  pruneCacheIfNeeded();
  const storedAt = new Date().toISOString();
  responseCache.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
    storedAt,
  });
  return storedAt;
}

function runDeduped<T>(key: string, work: () => Promise<T>): Promise<T> {
  const existing = inflightRequests.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = work().finally(() => {
    inflightRequests.delete(key);
  });
  inflightRequests.set(key, promise);
  return promise;
}

function parseRateLimitDelayMs(headers: Headers, defaultMs = 60_000): number {
  const retryAfter = headers.get('retry-after');
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(15 * 60_000, Math.max(5_000, seconds * 1000));
    }
  }
  const reset = headers.get('x-ratelimit-reset');
  if (reset) {
    const resetEpoch = Number(reset);
    if (Number.isFinite(resetEpoch) && resetEpoch > 0) {
      const deltaMs = resetEpoch * 1000 - Date.now();
      if (deltaMs > 0) {
        return Math.min(15 * 60_000, Math.max(5_000, deltaMs));
      }
    }
  }
  return defaultMs;
}

interface UpstreamFetchOutcome<T> {
  ok: boolean;
  data?: T;
  status: UpstreamStatus;
  statusCode?: number;
  cachedAt?: string;
}

async function fetchUpstreamJson<T>({
  provider,
  cacheKey,
  url,
  ttlMs,
  headers = {},
}: {
  provider: string;
  cacheKey: string;
  url: string;
  ttlMs: number;
  headers?: Record<string, string>;
}): Promise<UpstreamFetchOutcome<T>> {
  const cached = getCached<T>(cacheKey);
  if (cached.hit) {
    return { ok: true, data: cached.value, status: 'cached', cachedAt: cached.storedAt };
  }

  const cooldown = upstreamCooldownUntil.get(provider) || 0;
  if (cooldown > Date.now()) {
    return { ok: false, status: 'rate-limited', statusCode: 429 };
  }

  return runDeduped(cacheKey, async (): Promise<UpstreamFetchOutcome<T>> => {
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': USER_AGENT,
          ...headers,
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      const remaining = response.headers.get('x-ratelimit-remaining');
      if (remaining === '0') {
        const delayMs = parseRateLimitDelayMs(response.headers, 120_000);
        upstreamCooldownUntil.set(provider, Date.now() + delayMs);
      }

      if (response.status === 429 || (response.status === 403 && remaining === '0')) {
        const delayMs = parseRateLimitDelayMs(response.headers, 120_000);
        upstreamCooldownUntil.set(provider, Date.now() + delayMs);
        return { ok: false, status: 'rate-limited', statusCode: response.status };
      }

      if (!response.ok) {
        return { ok: false, status: 'fallback', statusCode: response.status };
      }

      const rawText = await response.text();
      const parsed = safeJsonParse<T>(rawText);
      const storedAt = setCached(cacheKey, parsed, ttlMs);
      return { ok: true, data: parsed, status: 'live', cachedAt: storedAt };
    } catch {
      return { ok: false, status: 'fallback' };
    }
  });
}

function normalizeApprovedCategory(raw: unknown): ApprovedCategory | null {
  const value = sanitizePlainText(raw, 40).toLowerCase();
  if (value === 'icons' || value === 'icon' || value === 'icon libraries') return 'Icons';
  if (value === 'fonts & typography' || value === 'fonts' || value === 'typography') {
    return 'Fonts & Typography';
  }
  if (value === 'colors & gradients' || value === 'colors' || value === 'gradients') {
    return 'Colors & Gradients';
  }
  if (value === 'open source' || value === 'open-source' || value === 'developer resources') {
    return 'Open Source';
  }
  return null;
}

function normalizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const tag of raw.slice(0, 8)) {
    const val = sanitizePlainText(tag, 32).toLowerCase();
    if (val && !seen.has(val)) {
      seen.add(val);
      clean.push(val);
    }
  }
  return clean;
}

function normalizeDateString(raw: unknown, fallback = '2026-12-12'): string {
  const str = sanitizePlainText(raw, 32);
  if (!str) return fallback;
  const parsed = Date.parse(str);
  if (!Number.isFinite(parsed)) return fallback;
  return str.slice(0, 10);
}

function safeHttpsOrFallback(raw: unknown, fallback = ''): string {
  const cleaned = sanitizePlainText(raw, 500);
  if (!cleaned) return fallback;
  if (isSafeResourceUrl(cleaned, { allowRelative: false, requireHttps: true })) {
    return cleaned;
  }
  return fallback;
}

export function canonicalUrlKey(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) {
    return trimmed.toLowerCase();
  }
  try {
    const u = new URL(trimmed);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const pathname = u.pathname.replace(/\/+$/, '') || '';
    const search = u.search || '';
    return `${host}${pathname}${search}`.toLowerCase();
  } catch {
    return '';
  }
}

export function dedupeResources(items: NormalizedResource[]): NormalizedResource[] {
  const byId = new Map<string, NormalizedResource>();
  const byUrl = new Map<string, string>();
  const byNameCategory = new Map<string, string>();

  const scoreItem = (item: NormalizedResource): number => {
    let score = item.verified ? 100 : 10;
    if (item.verificationStatus === 'verified') score += 50;
    if (item.featured) score += 10;
    if (item.docsUrl && item.docsUrl !== item.url) score += 5;
    if (item.githubRepo) score += 4;
    if (item.npmPackage) score += 4;
    if (item.attribution) score += 2;
    return score;
  };

  const mergeFields = (winner: NormalizedResource, loser: NormalizedResource): NormalizedResource => {
    const mergedTags = Array.from(new Set([...winner.tags, ...loser.tags])).slice(0, 8);
    return {
      ...winner,
      tags: mergedTags,
      docsUrl: winner.docsUrl || loser.docsUrl || winner.url,
      secondaryUrl: winner.secondaryUrl || loser.secondaryUrl,
      secondaryLabel: winner.secondaryLabel || loser.secondaryLabel,
      githubRepo: winner.githubRepo || loser.githubRepo,
      npmPackage: winner.npmPackage || loser.npmPackage,
      fontsourceId: winner.fontsourceId || loser.fontsourceId,
      attribution: winner.attribution || loser.attribution,
    };
  };

  for (const item of items) {
    if (!item || !item.id || !item.name || !item.url) continue;

    const urlKey = canonicalUrlKey(item.url);
    const nameKey = `${item.name.trim().toLowerCase()}::${item.category}`;

    const existingIdFromUrl = urlKey ? byUrl.get(urlKey) : undefined;
    const existingIdFromName = byNameCategory.get(nameKey);
    const conflictId = byId.has(item.id)
      ? item.id
      : existingIdFromUrl || existingIdFromName;

    if (!conflictId) {
      byId.set(item.id, item);
      if (urlKey) byUrl.set(urlKey, item.id);
      byNameCategory.set(nameKey, item.id);
      continue;
    }

    const existing = byId.get(conflictId);
    if (!existing) {
      byId.set(item.id, item);
      if (urlKey) byUrl.set(urlKey, item.id);
      byNameCategory.set(nameKey, item.id);
      continue;
    }

    if (scoreItem(item) > scoreItem(existing)) {
      byId.delete(conflictId);
      const merged = mergeFields(item, existing);
      byId.set(merged.id, merged);
      if (urlKey) byUrl.set(urlKey, merged.id);
      byNameCategory.set(nameKey, merged.id);
    } else {
      const merged = mergeFields(existing, item);
      byId.set(existing.id, merged);
    }
  }

  return Array.from(byId.values());
}

function readJsonFileSafe<T>(filename: string, fallback: T): { mtimeMs: number; data: T } {
  try {
    const filePath = path.resolve(DATA_DIR, filename);
    if (!filePath.startsWith(DATA_DIR + path.sep) || !fs.existsSync(filePath)) {
      return { mtimeMs: 0, data: fallback };
    }
    const stat = fs.statSync(filePath);
    const raw = fs.readFileSync(filePath, 'utf8');
    return {
      mtimeMs: stat.mtimeMs,
      data: safeJsonParse<T>(raw),
    };
  } catch {
    return { mtimeMs: 0, data: fallback };
  }
}

function loadCuratedDatasets(): CuratedDatasetCache {
  const iconsFile = readJsonFileSafe<{
    libraries?: Array<Record<string, unknown>>;
    icons?: Array<Record<string, unknown>>;
  }>('icons.json', { libraries: [], icons: [] });
  const fontsFile = readJsonFileSafe<{
    googleFonts?: Array<Record<string, unknown>>;
    resources?: Array<Record<string, unknown>>;
  }>('fonts.json', { googleFonts: [], resources: [] });
  const colorsFile = readJsonFileSafe<{
    palettes?: Array<Record<string, unknown>>;
    resources?: Array<Record<string, unknown>>;
  }>('colors.json', { palettes: [], resources: [] });
  const openSourceFile = readJsonFileSafe<{
    projects?: Array<Record<string, unknown>>;
  }>('open-source.json', { projects: [] });

  const mtimeKey = `${iconsFile.mtimeMs}:${fontsFile.mtimeMs}:${colorsFile.mtimeMs}:${openSourceFile.mtimeMs}`;
  if (curatedCache && curatedCache.mtimeKey === mtimeKey) {
    return curatedCache;
  }

  const normalized: NormalizedResource[] = [];

  for (const lib of iconsFile.data.libraries || []) {
    const url = safeHttpsOrFallback(lib.url);
    if (!url) continue;
    const docsUrl = safeHttpsOrFallback(lib.docsUrl, url);
    const repoUrl = safeHttpsOrFallback(lib.repoUrl);
    const githubRepoRaw = sanitizePlainText(lib.githubRepo, 140);
    const npmRaw = sanitizePlainText(lib.npmPackage, 140);

    normalized.push({
      id: sanitizeItemId(lib.id) || `lib-${sanitizeItemId(lib.slug)}`,
      name: sanitizePlainText(lib.name, 120),
      category: 'Icons',
      subCategory: 'Icon Library',
      description: sanitizePlainText(lib.description, 400),
      url,
      docsUrl,
      secondaryUrl: repoUrl || undefined,
      secondaryLabel: repoUrl ? 'GitHub' : undefined,
      license: sanitizePlainText(lib.license || 'MIT', 60),
      attribution: sanitizePlainText(lib.attribution || lib.name, 120),
      source: sanitizePlainText(lib.source || 'curated', 40),
      tags: normalizeTags(lib.tags),
      featured: Boolean(lib.featured),
      addedDate: normalizeDateString(lib.addedDate, '2026-03-10'),
      lastUpdated: normalizeDateString(lib.lastUpdated, '2026-12-12'),
      verified: lib.verified !== false,
      verificationStatus: lib.verified !== false ? 'verified' : 'unverified',
      githubRepo: ALLOWED_GITHUB_REPO_RE.test(githubRepoRaw) ? githubRepoRaw : undefined,
      npmPackage: ALLOWED_NPM_PACKAGE_RE.test(npmRaw) ? npmRaw : undefined,
    });
  }

  for (const font of fontsFile.data.googleFonts || []) {
    const url = safeHttpsOrFallback(font.url);
    if (!url) continue;
    const docsUrl = safeHttpsOrFallback(font.docsUrl, url);
    const fontsourceId = sanitizeItemId(font.fontsourceId);
    const npmCandidate = fontsourceId ? `@fontsource/${fontsourceId}` : '';

    normalized.push({
      id: sanitizeItemId(font.id),
      name: sanitizePlainText(font.name, 120),
      category: 'Fonts & Typography',
      subCategory: sanitizePlainText(font.classification || 'Typeface', 60),
      description: sanitizePlainText(font.description, 400),
      url,
      docsUrl,
      secondaryUrl: docsUrl !== url ? docsUrl : undefined,
      secondaryLabel: docsUrl !== url ? 'Fontsource' : undefined,
      license: sanitizePlainText(font.license || 'SIL OFL 1.1', 60),
      attribution: sanitizePlainText(font.attribution || 'Google Fonts', 120),
      source: sanitizePlainText(font.source || 'google-fonts', 40),
      tags: normalizeTags(font.tags),
      featured: Boolean(font.featured),
      addedDate: normalizeDateString(font.addedDate, '2026-03-10'),
      lastUpdated: normalizeDateString(font.lastUpdated, '2026-12-12'),
      verified: font.verified !== false,
      verificationStatus: font.verified !== false ? 'verified' : 'unverified',
      fontsourceId: fontsourceId || undefined,
      googleFamily: sanitizePlainText(font.googleFamily, 140) || undefined,
      npmPackage: ALLOWED_NPM_PACKAGE_RE.test(npmCandidate) ? npmCandidate : undefined,
      weights: Array.isArray(font.weights)
        ? font.weights.map((w) => Number(w)).filter((w) => Number.isFinite(w) && w >= 100 && w <= 900)
        : undefined,
      fallback: sanitizePlainText(font.fallback, 120) || undefined,
      recommendedPair: sanitizePlainText(font.recommendedPair, 80) || undefined,
    });
  }

  for (const res of fontsFile.data.resources || []) {
    const url = safeHttpsOrFallback(res.url);
    if (!url) continue;
    const docsUrl = safeHttpsOrFallback(res.docsUrl, url);
    const secondaryUrl = safeHttpsOrFallback(res.secondaryUrl);
    normalized.push({
      id: sanitizeItemId(res.id),
      name: sanitizePlainText(res.name, 120),
      category: 'Fonts & Typography',
      subCategory: sanitizePlainText(res.subCategory || 'Typography Tool', 60),
      description: sanitizePlainText(res.description, 400),
      url,
      docsUrl,
      secondaryUrl: secondaryUrl || undefined,
      secondaryLabel: secondaryUrl ? sanitizePlainText(res.secondaryLabel || 'GitHub', 32) : undefined,
      license: sanitizePlainText(res.license || 'Free', 60),
      attribution: sanitizePlainText(res.attribution || res.name, 120),
      source: sanitizePlainText(res.source || 'curated', 40),
      tags: normalizeTags(res.tags),
      featured: Boolean(res.featured),
      addedDate: normalizeDateString(res.addedDate, '2026-03-10'),
      lastUpdated: normalizeDateString(res.lastUpdated, '2026-12-12'),
      verified: res.verified !== false,
      verificationStatus: res.verified !== false ? 'verified' : 'unverified',
    });
  }

  for (const res of colorsFile.data.resources || []) {
    const url = safeHttpsOrFallback(res.url);
    if (!url) continue;
    const docsUrl = safeHttpsOrFallback(res.docsUrl, url);
    normalized.push({
      id: sanitizeItemId(res.id),
      name: sanitizePlainText(res.name, 120),
      category: 'Colors & Gradients',
      subCategory: sanitizePlainText(res.subCategory || 'Color Tool', 60),
      description: sanitizePlainText(res.description, 400),
      url,
      docsUrl,
      license: sanitizePlainText(res.license || 'Free', 60),
      attribution: sanitizePlainText(res.attribution || res.name, 120),
      source: sanitizePlainText(res.source || 'curated', 40),
      tags: normalizeTags(res.tags),
      featured: Boolean(res.featured),
      addedDate: normalizeDateString(res.addedDate, '2026-03-10'),
      lastUpdated: normalizeDateString(res.lastUpdated, '2026-12-12'),
      verified: res.verified !== false,
      verificationStatus: res.verified !== false ? 'verified' : 'unverified',
    });
  }

  for (const pal of colorsFile.data.palettes || []) {
    const id = sanitizeItemId(pal.id);
    if (!id) continue;
    const colors = Array.isArray(pal.colors)
      ? pal.colors
          .map((c) => sanitizePlainText(c, 16))
          .filter((c) => /^#[0-9A-Fa-f]{6}$/.test(c))
      : [];
    normalized.push({
      id,
      name: sanitizePlainText(pal.name, 120),
      category: 'Colors & Gradients',
      subCategory: 'Curated Palette',
      description: sanitizePlainText(pal.description, 400),
      url: `/colors.html#${encodeURIComponent(id)}`,
      docsUrl: 'https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum.html',
      license: 'CC0-1.0',
      attribution: 'Zeno Curated Palettes',
      source: sanitizePlainText(pal.source || 'curated', 40),
      tags: normalizeTags(pal.tags),
      featured: false,
      addedDate: normalizeDateString(pal.addedDate, '2026-03-14'),
      lastUpdated: normalizeDateString(pal.lastUpdated, '2026-12-12'),
      verified: pal.verified !== false,
      verificationStatus: pal.verified !== false ? 'verified' : 'unverified',
      colors,
    });
  }

  for (const proj of openSourceFile.data.projects || []) {
    const repoUrl = safeHttpsOrFallback(proj.repoUrl);
    if (!repoUrl) continue;
    const docsUrl = safeHttpsOrFallback(proj.docsUrl, repoUrl);
    const githubRepoRaw = sanitizePlainText(proj.githubRepo, 140);
    const npmRaw = sanitizePlainText(proj.npmPackage, 140);

    normalized.push({
      id: sanitizeItemId(proj.id),
      name: sanitizePlainText(proj.name, 120),
      category: 'Open Source',
      subCategory: sanitizePlainText(proj.category || 'GitHub projects', 60),
      language: sanitizePlainText(proj.language || 'TypeScript', 40),
      description: sanitizePlainText(proj.description, 400),
      url: repoUrl,
      docsUrl,
      secondaryUrl: docsUrl !== repoUrl ? docsUrl : undefined,
      secondaryLabel: docsUrl !== repoUrl ? 'Docs' : undefined,
      license: sanitizePlainText(proj.license || 'MIT', 60),
      attribution: sanitizePlainText(proj.attribution || proj.name, 120),
      source: sanitizePlainText(proj.source || 'github', 40),
      tags: normalizeTags(proj.tags),
      featured: Boolean(proj.featured),
      addedDate: normalizeDateString(proj.addedDate, '2026-03-10'),
      lastUpdated: normalizeDateString(proj.lastUpdated, '2026-12-12'),
      verified: proj.verified !== false,
      verificationStatus: proj.verified !== false ? 'verified' : 'unverified',
      githubRepo: ALLOWED_GITHUB_REPO_RE.test(githubRepoRaw) ? githubRepoRaw : undefined,
      npmPackage: ALLOWED_NPM_PACKAGE_RE.test(npmRaw) ? npmRaw : undefined,
    });
  }

  curatedCache = {
    mtimeKey,
    resources: dedupeResources(normalized),
    rawIcons: {
      libraries: iconsFile.data.libraries || [],
      icons: iconsFile.data.icons || [],
    },
    rawFonts: {
      googleFonts: fontsFile.data.googleFonts || [],
      resources: fontsFile.data.resources || [],
    },
    rawColors: {
      palettes: colorsFile.data.palettes || [],
      resources: colorsFile.data.resources || [],
    },
    rawOpenSource: {
      projects: openSourceFile.data.projects || [],
    },
  };

  return curatedCache;
}

export function getUnifiedCatalog({
  category = '',
  q = '',
  source = '',
  verified = 'all',
  tag = '',
  sort = 'featured',
  page = 1,
  limit = 12,
}: {
  category?: string;
  q?: string;
  source?: string;
  verified?: string;
  tag?: string;
  sort?: string;
  page?: number;
  limit?: number;
}) {
  const dataset = loadCuratedDatasets();
  const approvedSubmissions = listPublicApprovedSubmissions(100);

  const communityNormalized: NormalizedResource[] = [];
  for (const sub of approvedSubmissions) {
    const cat = normalizeApprovedCategory(sub.category);
    if (!cat) continue;
    communityNormalized.push({
      id: `community-${sub.id}`,
      name: sanitizePlainText(sub.name, 120),
      category: cat,
      subCategory: 'Community Submission',
      description: sanitizePlainText(sub.description, 400),
      url: sub.url,
      docsUrl: sub.url,
      license: sanitizePlainText(sub.license || 'Open Source', 60),
      attribution: 'Community contributor',
      source: 'community-submission',
      tags: normalizeTags(sub.tags),
      featured: false,
      addedDate: normalizeDateString(sub.createdAt, '2026-12-12'),
      lastUpdated: normalizeDateString(sub.reviewedAt || sub.createdAt, '2026-12-12'),
      verified: false,
      verificationStatus: 'community',
    });
  }

  const allMerged = dedupeResources([...dataset.resources, ...communityNormalized]);

  const cleanCategory = sanitizePlainText(category, 40);
  const cleanQuery = sanitizePlainText(q, 100).toLowerCase();
  const cleanSource = sanitizePlainText(source, 40).toLowerCase();
  const cleanVerified = sanitizePlainText(verified, 20).toLowerCase();
  const cleanTag = sanitizePlainText(tag, 32).toLowerCase();
  const cleanSort = sanitizePlainText(sort, 20).toLowerCase();

  const filtered = allMerged.filter((item) => {
    if (cleanCategory && cleanCategory.toLowerCase() !== 'all' && item.category !== cleanCategory) {
      return false;
    }
    if (cleanSource && cleanSource !== 'all' && item.source.toLowerCase() !== cleanSource) {
      return false;
    }
    if (cleanVerified === 'verified' && !item.verified) return false;
    if (cleanVerified === 'community' && item.verified) return false;
    if (cleanTag && !item.tags.includes(cleanTag)) return false;
    if (cleanQuery) {
      const haystack = `${item.name} ${item.category} ${item.subCategory} ${item.language || ''} ${item.description} ${item.license} ${item.attribution} ${item.source} ${item.tags.join(' ')}`.toLowerCase();
      if (!haystack.includes(cleanQuery)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (cleanSort === 'az') {
      return a.name.localeCompare(b.name);
    }
    if (cleanSort === 'newest') {
      return (b.addedDate || '').localeCompare(a.addedDate || '') || a.name.localeCompare(b.name);
    }
    if (cleanSort === 'updated') {
      return (b.lastUpdated || '').localeCompare(a.lastUpdated || '') || a.name.localeCompare(b.name);
    }
    if (a.verified !== b.verified) return a.verified ? -1 : 1;
    if (a.featured !== b.featured) return a.featured ? -1 : 1;
    return (b.addedDate || '').localeCompare(a.addedDate || '') || a.name.localeCompare(b.name);
  });

  const safeLimit = Math.max(1, Math.min(200, Math.floor(Number(limit) || 12)));
  const totalItems = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeLimit));
  const safePage = Math.max(1, Math.min(totalPages, Math.floor(Number(page) || 1)));
  const start = (safePage - 1) * safeLimit;
  const items = filtered.slice(start, start + safeLimit);

  const verifiedCount = allMerged.filter((i) => i.verified).length;
  const communityCount = allMerged.length - verifiedCount;
  const sources = Array.from(new Set(allMerged.map((i) => i.source))).sort();

  return {
    items,
    pagination: {
      page: safePage,
      pageSize: safeLimit,
      totalItems,
      totalPages,
      hasPrev: safePage > 1,
      hasNext: safePage < totalPages,
    } satisfies PaginationMeta,
    sources,
    stats: {
      total: allMerged.length,
      verified: verifiedCount,
      community: communityCount,
      iconsLibraries: dataset.rawIcons.libraries.length,
      curatedIcons: dataset.rawIcons.icons.length,
      curatedFonts: dataset.rawFonts.googleFonts.length,
      typographyResources: dataset.rawFonts.resources.length,
      colorPalettes: dataset.rawColors.palettes.length,
      colorResources: dataset.rawColors.resources.length,
      openSourceProjects: dataset.rawOpenSource.projects.length,
    },
  };
}

/* ==========================================================================
   Iconify API Search & Strict SVG Sanitization
   ========================================================================== */

const ICONIFY_PREFIX_MAP: Record<string, string> = {
  lucide: 'lucide',
  heroicons: 'heroicons',
  tabler: 'tabler',
  phosphor: 'ph',
  ph: 'ph',
  'material-symbols': 'material-symbols',
  'simple-icons': 'simple-icons',
};

const REVERSE_ICONIFY_PREFIX_MAP: Record<string, string> = {
  lucide: 'lucide',
  heroicons: 'heroicons',
  tabler: 'tabler',
  ph: 'phosphor',
  'material-symbols': 'material-symbols',
  'simple-icons': 'simple-icons',
};

const ICONIFY_COLLECTION_META: Record<
  string,
  { title: string; license: string; attribution: string; url: string }
> = {
  lucide: {
    title: 'Lucide',
    license: 'ISC',
    attribution: 'Lucide Contributors',
    url: 'https://lucide.dev',
  },
  heroicons: {
    title: 'Heroicons',
    license: 'MIT',
    attribution: 'Tailwind Labs',
    url: 'https://heroicons.com',
  },
  tabler: {
    title: 'Tabler Icons',
    license: 'MIT',
    attribution: 'Paweł Kuna & Contributors',
    url: 'https://tabler.io/icons',
  },
  ph: {
    title: 'Phosphor Icons',
    license: 'MIT',
    attribution: 'Helena Zhang & Tobias Fried',
    url: 'https://phosphoricons.com',
  },
  'material-symbols': {
    title: 'Material Symbols',
    license: 'Apache-2.0',
    attribution: 'Google Design',
    url: 'https://fonts.google.com/icons',
  },
  'simple-icons': {
    title: 'Simple Icons',
    license: 'CC0-1.0',
    attribution: 'Simple Icons Contributors',
    url: 'https://simpleicons.org',
  },
};

const ALLOWED_SVG_TAGS = new Set([
  'path',
  'circle',
  'rect',
  'line',
  'polyline',
  'polygon',
  'ellipse',
  'g',
]);

const ALLOWED_SVG_ATTRS = new Set([
  'd',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'width',
  'height',
  'points',
  'fill',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-dasharray',
  'stroke-dashoffset',
  'fill-rule',
  'clip-rule',
  'opacity',
  'fill-opacity',
  'stroke-opacity',
  'transform',
]);

function isSafeSvgAttrValue(attr: string, val: string): boolean {
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > 4000) return false;
  if (/javascript:|vbscript:|data:|expression\s*\(|url\s*\(/i.test(trimmed)) return false;
  if (attr === 'd') return /^[mMlLhHvVcCsSqQtTaAzZ0-9.,eE+\-\s]+$/.test(trimmed);
  if (attr === 'points') return /^[0-9.,eE+\-\s]+$/.test(trimmed);
  if (attr === 'fill' || attr === 'stroke') {
    return /^(?:none|currentColor|#[0-9a-fA-F]{3,8}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\))$/.test(
      trimmed,
    );
  }
  if (attr === 'transform') {
    return /^(?:(?:translate|scale|rotate|skewX|skewY|matrix)\([0-9.,eE+\-\s]+\)\s*)+$/.test(
      trimmed,
    );
  }
  if (attr === 'fill-rule' || attr === 'clip-rule') {
    return trimmed === 'evenodd' || trimmed === 'nonzero';
  }
  if (attr === 'stroke-linecap') {
    return trimmed === 'butt' || trimmed === 'round' || trimmed === 'square';
  }
  if (attr === 'stroke-linejoin') {
    return trimmed === 'miter' || trimmed === 'round' || trimmed === 'bevel';
  }
  return /^[a-zA-Z0-9.%+\-\s]{1,40}$/.test(trimmed);
}

export function sanitizeSvgBody(rawBody: unknown): string {
  const input = String(rawBody || '').trim();
  if (!input || input.length > 24_000) return '';
  if (/<(?:script|foreignObject|iframe|object|embed|style|use|image|a|animate|set)\b/i.test(input)) {
    return '';
  }

  const tagRegex = /<\s*(\/?)\s*([a-zA-Z0-9]+)([^>]*?)\s*(\/?)\s*>/g;
  const output: string[] = [];
  let match: RegExpExecArray | null;

  while ((match = tagRegex.exec(input)) !== null) {
    const isClosing = match[1] === '/';
    const tag = match[2].toLowerCase();
    const rawAttrs = match[3] || '';
    const isSelfClosing = match[4] === '/';

    if (!ALLOWED_SVG_TAGS.has(tag)) {
      continue;
    }

    if (isClosing) {
      output.push(`</${tag}>`);
      continue;
    }

    const attrs: string[] = [];
    const attrRegex = /([a-zA-Z][a-zA-Z0-9-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = attrRegex.exec(rawAttrs)) !== null) {
      const attrName = attrMatch[1].toLowerCase();
      const attrVal = attrMatch[2] ?? attrMatch[3] ?? '';
      if (!ALLOWED_SVG_ATTRS.has(attrName)) continue;
      if (!isSafeSvgAttrValue(attrName, attrVal)) continue;
      const escaped = attrVal.replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      attrs.push(`${attrName}="${escaped}"`);
    }

    const attrStr = attrs.length ? ` ${attrs.join(' ')}` : '';
    output.push(`<${tag}${attrStr}${isSelfClosing ? '/>' : '>'}`);
  }

  return output.join('');
}

export interface IconSearchResultItem {
  id: string;
  name: string;
  library: string;
  category: string;
  mode: 'stroke' | 'fill';
  strokeWidth: number;
  viewBox: string;
  tags: string[];
  markup: string;
  source: string;
  license: string;
  attribution: string;
  docsUrl: string;
  verified: boolean;
}

export async function searchIconifyIcons({
  query = '',
  prefix = 'all',
  page = 1,
  limit = 24,
}: {
  query?: string;
  prefix?: string;
  page?: number;
  limit?: number;
}) {
  const dataset = loadCuratedDatasets();
  const cleanQuery = sanitizePlainText(query, 64).toLowerCase();
  const cleanPrefix = sanitizePlainText(prefix, 32).toLowerCase();

  const localIcons: IconSearchResultItem[] = dataset.rawIcons.icons
    .filter((item) => {
      const lib = sanitizePlainText(item.library, 32).toLowerCase();
      if (cleanPrefix && cleanPrefix !== 'all' && lib !== cleanPrefix) return false;
      if (!cleanQuery) return true;
      const name = String(item.name || '').toLowerCase();
      const cat = String(item.category || '').toLowerCase();
      const tags = Array.isArray(item.tags) ? item.tags.join(' ').toLowerCase() : '';
      return name.includes(cleanQuery) || cat.includes(cleanQuery) || tags.includes(cleanQuery);
    })
    .map((item) => {
      const lib = sanitizePlainText(item.library, 32).toLowerCase();
      const mappedPrefix = ICONIFY_PREFIX_MAP[lib] || 'lucide';
      const meta = ICONIFY_COLLECTION_META[mappedPrefix] || ICONIFY_COLLECTION_META.lucide;
      return {
        id: sanitizeItemId(item.id),
        name: sanitizePlainText(item.name, 60),
        library: lib,
        category: sanitizePlainText(item.category || 'General', 40),
        mode: item.mode === 'fill' ? 'fill' : 'stroke',
        strokeWidth: Number(item.strokeWidth) || 2,
        viewBox: sanitizePlainText(item.viewBox || '0 0 24 24', 32),
        tags: normalizeTags(item.tags),
        markup: String(item.markup || ''),
        source: 'curated',
        license: meta.license,
        attribution: meta.attribution,
        docsUrl: meta.url,
        verified: true,
      };
    });

  let upstreamStatus: UpstreamStatus = 'fallback';
  const remoteIcons: IconSearchResultItem[] = [];

  if (cleanQuery.length >= 2) {
    const allowedPrefixes =
      cleanPrefix && cleanPrefix !== 'all' && ICONIFY_PREFIX_MAP[cleanPrefix]
        ? [ICONIFY_PREFIX_MAP[cleanPrefix]]
        : Object.values(ICONIFY_PREFIX_MAP).filter((v, i, arr) => arr.indexOf(v) === i);

    const searchUrl =
      `https://api.iconify.design/search?query=${encodeURIComponent(cleanQuery)}` +
      `&prefixes=${encodeURIComponent(allowedPrefixes.join(','))}&limit=48`;

    const searchOutcome = await fetchUpstreamJson<{
      icons?: string[];
      collections?: Record<string, { name?: string; license?: { spdx?: string; title?: string }; author?: { name?: string; url?: string } }>;
    }>({
      provider: 'iconify',
      cacheKey: `iconify:search:${cleanQuery}:${allowedPrefixes.join(',')}`,
      url: searchUrl,
      ttlMs: 15 * 60_000,
    });

    if (searchOutcome.ok && searchOutcome.data) {
      upstreamStatus = searchOutcome.status;
      const iconTokens = Array.isArray(searchOutcome.data.icons) ? searchOutcome.data.icons.slice(0, 48) : [];
      const collections = searchOutcome.data.collections || {};
      const grouped = new Map<string, string[]>();

      for (const token of iconTokens) {
        const cleanToken = String(token || '').trim();
        const colonIdx = cleanToken.indexOf(':');
        if (colonIdx <= 0) continue;
        const pfx = cleanToken.slice(0, colonIdx);
        const iconName = cleanToken.slice(colonIdx + 1);
        if (!ICONIFY_COLLECTION_META[pfx] || !/^[a-zA-Z0-9._-]+$/.test(iconName)) continue;
        const list = grouped.get(pfx) || [];
        if (list.length < 24) {
          list.push(iconName);
          grouped.set(pfx, list);
        }
      }

      const batchResults = await Promise.all(
        Array.from(grouped.entries()).map(async ([pfx, names]) => {
          const dataUrl = `https://api.iconify.design/${encodeURIComponent(pfx)}.json?icons=${encodeURIComponent(names.join(','))}`;
          const bundle = await fetchUpstreamJson<{
            width?: number;
            height?: number;
            icons?: Record<string, { body?: string; width?: number; height?: number }>;
          }>({
            provider: 'iconify',
            cacheKey: `iconify:bundle:${pfx}:${names.join(',')}`,
            url: dataUrl,
            ttlMs: 30 * 60_000,
          });
          return { pfx, bundle };
        }),
      );

      for (const { pfx, bundle } of batchResults) {
        if (!bundle.ok || !bundle.data?.icons) continue;
        const defaultW = Number(bundle.data.width) || 24;
        const defaultH = Number(bundle.data.height) || 24;
        const colInfo = collections[pfx];
        const fallbackMeta = ICONIFY_COLLECTION_META[pfx];
        const zenoLib = REVERSE_ICONIFY_PREFIX_MAP[pfx] || pfx;

        for (const [iconName, iconObj] of Object.entries(bundle.data.icons)) {
          const sanitizedBody = sanitizeSvgBody(iconObj?.body);
          if (!sanitizedBody) continue;
          const w = Number(iconObj?.width) || defaultW;
          const h = Number(iconObj?.height) || defaultH;
          const isStroke =
            /stroke\s*=\s*"currentColor"/i.test(sanitizedBody) ||
            (/fill\s*=\s*"none"/i.test(sanitizedBody) && /stroke\s*=/i.test(sanitizedBody));

          remoteIcons.push({
            id: `iconify-${zenoLib}-${iconName}`,
            name: sanitizePlainText(iconName, 60),
            library: zenoLib,
            category: 'Iconify API',
            mode: isStroke ? 'stroke' : 'fill',
            strokeWidth: isStroke ? 2 : 0,
            viewBox: `0 0 ${w} ${h}`,
            tags: [zenoLib, cleanQuery, 'iconify'],
            markup: sanitizedBody,
            source: 'iconify-api',
            license: sanitizePlainText(
              colInfo?.license?.spdx || colInfo?.license?.title || fallbackMeta.license,
              60,
            ),
            attribution: sanitizePlainText(colInfo?.author?.name || fallbackMeta.attribution, 120),
            docsUrl: fallbackMeta.url,
            verified: true,
          });
        }
      }
    } else {
      upstreamStatus = searchOutcome.status;
    }
  } else {
    upstreamStatus = 'cached';
  }

  // Merge and deduplicate (preferring local curated SVGs over Iconify duplicates)
  const seenKeys = new Set<string>();
  const merged: IconSearchResultItem[] = [];
  for (const item of [...localIcons, ...remoteIcons]) {
    const key = `${item.library}::${item.name.toLowerCase()}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    merged.push(item);
  }

  const safeLimit = Math.max(1, Math.min(60, Math.floor(Number(limit) || 24)));
  const totalItems = merged.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeLimit));
  const safePage = Math.max(1, Math.min(totalPages, Math.floor(Number(page) || 1)));
  const start = (safePage - 1) * safeLimit;

  return {
    items: merged.slice(start, start + safeLimit),
    pagination: {
      page: safePage,
      pageSize: safeLimit,
      totalItems,
      totalPages,
      hasPrev: safePage > 1,
      hasNext: safePage < totalPages,
    } satisfies PaginationMeta,
    sourceStatus: upstreamStatus,
    localCount: localIcons.length,
    liveCount: merged.length - localIcons.length,
  };
}

/* ==========================================================================
   Fonts Catalog (Curated + Fontsource API + Google Fonts Developer API)
   ========================================================================== */

export interface FontCatalogEntry {
  id: string;
  fontsourceId?: string;
  name: string;
  classification: 'Sans-serif' | 'Serif' | 'Display' | 'Monospace';
  googleFamily: string;
  weights: number[];
  fallback: string;
  recommendedPair: string;
  description: string;
  url: string;
  docsUrl: string;
  npmPackage?: string;
  attribution: string;
  license: string;
  source: string;
  verified: boolean;
  tags: string[];
  lastUpdated: string;
}

function mapFontClassification(raw: unknown): FontCatalogEntry['classification'] {
  const val = sanitizePlainText(raw, 40).toLowerCase();
  if (val === 'serif') return 'Serif';
  if (val === 'monospace') return 'Monospace';
  if (val === 'display' || val === 'handwriting') return 'Display';
  return 'Sans-serif';
}

function defaultFontFallback(classification: FontCatalogEntry['classification']): string {
  if (classification === 'Serif') return 'Georgia, Cambria, serif';
  if (classification === 'Monospace') return 'ui-monospace, SFMono-Regular, monospace';
  return 'system-ui, -apple-system, sans-serif';
}

export async function getFontsCatalog({
  query = '',
  classification = 'all',
  page = 1,
  limit = 12,
  includeUpstream = true,
}: {
  query?: string;
  classification?: string;
  page?: number;
  limit?: number;
  includeUpstream?: boolean;
}) {
  const dataset = loadCuratedDatasets();
  const bySlug = new Map<string, FontCatalogEntry>();

  for (const raw of dataset.rawFonts.googleFonts) {
    const name = sanitizePlainText(raw.name, 100);
    const fontsourceId =
      sanitizeItemId(raw.fontsourceId) ||
      name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const cls = mapFontClassification(raw.classification);
    const weights = Array.isArray(raw.weights)
      ? raw.weights.map((w) => Number(w)).filter((w) => Number.isFinite(w) && w >= 100 && w <= 900)
      : [400, 500, 600, 700];

    bySlug.set(fontsourceId, {
      id: sanitizeItemId(raw.id) || `font-${fontsourceId}`,
      fontsourceId,
      name,
      classification: cls,
      googleFamily:
        sanitizePlainText(raw.googleFamily, 140) ||
        `${name.replace(/\s+/g, '+')}:wght@${weights.join(';')}`,
      weights,
      fallback: sanitizePlainText(raw.fallback, 100) || defaultFontFallback(cls),
      recommendedPair: sanitizePlainText(raw.recommendedPair || 'Inter', 80),
      description: sanitizePlainText(raw.description, 320),
      url: safeHttpsOrFallback(raw.url, `https://fonts.google.com/specimen/${encodeURIComponent(name)}`),
      docsUrl: safeHttpsOrFallback(raw.docsUrl, `https://fontsource.org/fonts/${fontsourceId}`),
      npmPackage: `@fontsource/${fontsourceId}`,
      attribution: sanitizePlainText(raw.attribution || 'Google Fonts', 120),
      license: sanitizePlainText(raw.license || 'SIL OFL 1.1', 60),
      source: sanitizePlainText(raw.source || 'google-fonts', 40),
      verified: true,
      tags: normalizeTags(raw.tags),
      lastUpdated: normalizeDateString(raw.lastUpdated, '2026-12-12'),
    });
  }

  let fontsourceStatus: UpstreamStatus = 'fallback';
  let googleFontsStatus: UpstreamStatus = process.env.GOOGLE_FONTS_API_KEY
    ? 'fallback'
    : 'unconfigured';

  if (includeUpstream) {
    const fontsourceOutcome = await fetchUpstreamJson<
      Array<{
        id?: string;
        family?: string;
        category?: string;
        weights?: number[];
        lastModified?: string;
        license?: string;
        variable?: boolean;
      }>
    >({
      provider: 'fontsource',
      cacheKey: 'fontsource:v1:fonts',
      url: 'https://api.fontsource.org/v1/fonts',
      ttlMs: 60 * 60_000,
    });

    if (fontsourceOutcome.ok && Array.isArray(fontsourceOutcome.data)) {
      fontsourceStatus = fontsourceOutcome.status;
      for (const item of fontsourceOutcome.data.slice(0, 260)) {
        const id = sanitizeItemId(item.id);
        const family = sanitizePlainText(item.family, 100);
        if (!id || !family) continue;

        const cls = mapFontClassification(item.category);
        const weights = Array.isArray(item.weights)
          ? item.weights.map((w) => Number(w)).filter((w) => Number.isFinite(w) && w >= 100 && w <= 900)
          : [400, 700];
        const safeWeights = weights.length ? weights : [400, 700];
        const updated = normalizeDateString(item.lastModified, '2026-12-12');

        const existing = bySlug.get(id);
        if (existing) {
          existing.lastUpdated = updated;
          existing.weights = safeWeights;
          existing.npmPackage = `@fontsource/${id}`;
          continue;
        }

        const weightToken = safeWeights.slice(0, 6).join(';');
        bySlug.set(id, {
          id: `font-${id}`,
          fontsourceId: id,
          name: family,
          classification: cls,
          googleFamily: `${family.replace(/\s+/g, '+')}:wght@${weightToken}`,
          weights: safeWeights,
          fallback: defaultFontFallback(cls),
          recommendedPair: cls === 'Monospace' ? 'Inter' : 'JetBrains Mono',
          description: `Open-source ${cls.toLowerCase()} family available via Fontsource (@fontsource/${id}) and Google Fonts.`,
          url: `https://fontsource.org/fonts/${encodeURIComponent(id)}`,
          docsUrl: `https://fontsource.org/fonts/${encodeURIComponent(id)}/install`,
          npmPackage: `@fontsource/${id}`,
          attribution: 'Fontsource Registry',
          license: sanitizePlainText(item.license || 'SIL OFL 1.1', 60),
          source: 'fontsource-api',
          verified: true,
          tags: [cls.toLowerCase(), 'fontsource', ...(item.variable ? ['variable'] : [])],
          lastUpdated: updated,
        });
      }
    } else {
      fontsourceStatus = fontsourceOutcome.status;
    }

    const googleApiKey = (process.env.GOOGLE_FONTS_API_KEY || '').trim();
    if (googleApiKey) {
      const googleOutcome = await fetchUpstreamJson<{
        items?: Array<{
          family?: string;
          category?: string;
          variants?: string[];
          lastModified?: string;
        }>;
      }>({
        provider: 'google-fonts',
        cacheKey: 'google-fonts:v1:alpha',
        url: `https://www.googleapis.com/webfonts/v1/webfonts?key=${encodeURIComponent(googleApiKey)}&sort=alpha`,
        ttlMs: 60 * 60_000,
      });

      if (googleOutcome.ok && Array.isArray(googleOutcome.data?.items)) {
        googleFontsStatus = googleOutcome.status;
        for (const item of googleOutcome.data.items.slice(0, 260)) {
          const family = sanitizePlainText(item.family, 100);
          if (!family) continue;
          const slug = family.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
          const cls = mapFontClassification(item.category);
          const weights = Array.isArray(item.variants)
            ? Array.from(
                new Set(
                  item.variants
                    .map((v) => (v === 'regular' ? 400 : parseInt(v, 10)))
                    .filter((w) => Number.isFinite(w) && w >= 100 && w <= 900),
                ),
              ).sort((a, b) => a - b)
            : [400, 700];
          const safeWeights = weights.length ? weights : [400, 700];
          const updated = normalizeDateString(item.lastModified, '2026-12-12');

          const existing = bySlug.get(slug);
          if (existing) {
            existing.lastUpdated = updated;
            existing.url = `https://fonts.google.com/specimen/${encodeURIComponent(family)}`;
            continue;
          }

          bySlug.set(slug, {
            id: `font-${slug}`,
            fontsourceId: slug,
            name: family,
            classification: cls,
            googleFamily: `${family.replace(/\s+/g, '+')}:wght@${safeWeights.slice(0, 6).join(';')}`,
            weights: safeWeights,
            fallback: defaultFontFallback(cls),
            recommendedPair: cls === 'Monospace' ? 'Inter' : 'JetBrains Mono',
            description: `Web typeface indexed from the Google Fonts Developer catalog (${safeWeights.length} weights).`,
            url: `https://fonts.google.com/specimen/${encodeURIComponent(family)}`,
            docsUrl: `https://fonts.google.com/specimen/${encodeURIComponent(family)}/about`,
            attribution: 'Google Fonts',
            license: 'SIL OFL 1.1',
            source: 'google-fonts-api',
            verified: true,
            tags: [cls.toLowerCase(), 'google-fonts'],
            lastUpdated: updated,
          });
        }
      } else {
        googleFontsStatus = googleOutcome.status;
      }
    }
  }

  const cleanQuery = sanitizePlainText(query, 80).toLowerCase();
  const cleanClass = sanitizePlainText(classification, 40).toLowerCase();

  const allFonts = Array.from(bySlug.values());
  const filtered = allFonts.filter((font) => {
    if (cleanClass && cleanClass !== 'all' && font.classification.toLowerCase() !== cleanClass) {
      return false;
    }
    if (!cleanQuery) return true;
    const hay = `${font.name} ${font.classification} ${font.description} ${font.attribution} ${font.tags.join(' ')}`.toLowerCase();
    return hay.includes(cleanQuery);
  });

  const safeLimit = Math.max(1, Math.min(48, Math.floor(Number(limit) || 12)));
  const totalItems = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeLimit));
  const safePage = Math.max(1, Math.min(totalPages, Math.floor(Number(page) || 1)));
  const start = (safePage - 1) * safeLimit;

  return {
    items: filtered.slice(start, start + safeLimit),
    resources: dataset.rawFonts.resources,
    pagination: {
      page: safePage,
      pageSize: safeLimit,
      totalItems,
      totalPages,
      hasPrev: safePage > 1,
      hasNext: safePage < totalPages,
    } satisfies PaginationMeta,
    sources: {
      fontsource: fontsourceStatus,
      googleFonts: googleFontsStatus,
    },
    totalCatalogCount: allFonts.length,
  };
}

/* ==========================================================================
   The Color API Proxy (Naming & Harmonic Schemes — No Fabricated Values)
   ========================================================================== */

const ALLOWED_COLOR_MODES = new Set([
  'monochrome',
  'monochrome-dark',
  'monochrome-light',
  'analogic',
  'complement',
  'analogic-complement',
  'triad',
  'quad',
]);

export async function getColorSchemeFromApi({
  hex,
  mode = 'analogic',
  count = 5,
}: {
  hex: string;
  mode?: string;
  count?: number;
}) {
  const cleanHex = String(hex || '').replace(/^#/, '').trim().toUpperCase();
  if (!/^[0-9A-F]{6}$/.test(cleanHex)) {
    return { ok: false, error: 'Provide a valid 6-digit HEX color.' };
  }

  const cleanMode = sanitizePlainText(mode, 32).toLowerCase();
  const safeMode = ALLOWED_COLOR_MODES.has(cleanMode) ? cleanMode : 'analogic';
  const safeCount = Math.max(3, Math.min(6, Math.floor(Number(count) || 5)));

  const outcome = await fetchUpstreamJson<{
    mode?: string;
    seed?: { hex?: { value?: string }; name?: { value?: string } };
    colors?: Array<{
      hex?: { value?: string };
      name?: { value?: string };
      contrast?: { value?: string };
      rgb?: { value?: string };
      hsl?: { value?: string };
    }>;
  }>({
    provider: 'the-color-api',
    cacheKey: `colorapi:scheme:${cleanHex}:${safeMode}:${safeCount}`,
    url: `https://www.thecolorapi.com/scheme?hex=${cleanHex}&mode=${encodeURIComponent(safeMode)}&count=${safeCount}`,
    ttlMs: 60 * 60_000,
  });

  if (!outcome.ok || !Array.isArray(outcome.data?.colors)) {
    return {
      ok: true,
      available: false,
      sourceStatus: outcome.status,
      colors: [],
      sourceUrl: 'https://www.thecolorapi.com',
    };
  }

  return {
    ok: true,
    available: true,
    sourceStatus: outcome.status,
    mode: outcome.data.mode || safeMode,
    seed: {
      hex: outcome.data.seed?.hex?.value || `#${cleanHex}`,
      name: sanitizePlainText(outcome.data.seed?.name?.value || '', 80),
    },
    colors: outcome.data.colors
      .map((entry) => ({
        hex: sanitizePlainText(entry.hex?.value || '', 12).toUpperCase(),
        name: sanitizePlainText(entry.name?.value || '', 80),
        contrastHex: sanitizePlainText(entry.contrast?.value || '', 12),
        rgb: sanitizePlainText(entry.rgb?.value || '', 48),
        hsl: sanitizePlainText(entry.hsl?.value || '', 48),
      }))
      .filter((entry) => /^#[0-9A-F]{6}$/.test(entry.hex)),
    sourceUrl: 'https://www.thecolorapi.com',
  };
}

export async function getColorInfoFromApi({ hex }: { hex: string }) {
  const cleanHex = String(hex || '').replace(/^#/, '').trim().toUpperCase();
  if (!/^[0-9A-F]{6}$/.test(cleanHex)) {
    return { ok: false, error: 'Provide a valid 6-digit HEX color.' };
  }

  const outcome = await fetchUpstreamJson<{
    hex?: { value?: string };
    name?: { value?: string; closest_named_hex?: string; exact_match_name?: boolean };
    contrast?: { value?: string };
  }>({
    provider: 'the-color-api',
    cacheKey: `colorapi:id:${cleanHex}`,
    url: `https://www.thecolorapi.com/id?hex=${cleanHex}`,
    ttlMs: 60 * 60_000,
  });

  if (!outcome.ok || !outcome.data) {
    return {
      ok: true,
      available: false,
      sourceStatus: outcome.status,
      hex: `#${cleanHex}`,
      name: '',
      sourceUrl: 'https://www.thecolorapi.com',
    };
  }

  return {
    ok: true,
    available: true,
    sourceStatus: outcome.status,
    hex: outcome.data.hex?.value || `#${cleanHex}`,
    name: sanitizePlainText(outcome.data.name?.value || '', 80),
    exactMatch: Boolean(outcome.data.name?.exact_match_name),
    closestNamedHex: sanitizePlainText(outcome.data.name?.closest_named_hex || '', 12),
    contrastHex: sanitizePlainText(outcome.data.contrast?.value || '', 12),
    sourceUrl: 'https://www.thecolorapi.com',
  };
}

/* ==========================================================================
   GitHub REST API & NPM Registry Enrichment (Real Metrics Only)
   ========================================================================== */

export async function enrichOpenSourceProjects({
  ids = [],
}: {
  ids?: string[];
}) {
  const dataset = loadCuratedDatasets();
  const byId = new Map(dataset.resources.map((item) => [item.id, item]));

  const requested = ids
    .map((id) => sanitizeItemId(id))
    .filter((id) => Boolean(id && byId.has(id)))
    .slice(0, 12);

  const githubToken = (process.env.GITHUB_TOKEN || '').trim();
  const githubHeaders: Record<string, string> = githubToken
    ? { Authorization: `Bearer ${githubToken}` }
    : {};

  let githubRateLimited = false;
  let npmRateLimited = false;

  const entries = await Promise.all(
    requested.map(async (id) => {
      const resource = byId.get(id)!;
      const meta: UpstreamMetadata = {};

      if (resource.githubRepo && ALLOWED_GITHUB_REPO_RE.test(resource.githubRepo)) {
        const gh = await fetchUpstreamJson<{
          stargazers_count?: number;
          forks_count?: number;
          pushed_at?: string;
          updated_at?: string;
          license?: { spdx_id?: string };
        }>({
          provider: 'github',
          cacheKey: `github:repo:${resource.githubRepo}`,
          url: `https://api.github.com/repos/${resource.githubRepo}`,
          ttlMs: 30 * 60_000,
          headers: githubHeaders,
        });

        if (gh.ok && gh.data) {
          if (typeof gh.data.stargazers_count === 'number') {
            meta.stars = gh.data.stargazers_count;
          }
          if (typeof gh.data.forks_count === 'number') {
            meta.forks = gh.data.forks_count;
          }
          const updatedAt = normalizeDateString(gh.data.pushed_at || gh.data.updated_at, '');
          if (updatedAt) meta.repoUpdatedAt = updatedAt;
          if (gh.data.license?.spdx_id && gh.data.license.spdx_id !== 'NOASSERTION') {
            meta.repoLicense = sanitizePlainText(gh.data.license.spdx_id, 40);
          }
          meta.fetchedAt = gh.cachedAt || new Date().toISOString();
        } else if (gh.status === 'rate-limited') {
          githubRateLimited = true;
        }
      }

      if (resource.npmPackage && ALLOWED_NPM_PACKAGE_RE.test(resource.npmPackage)) {
        const npmPath = resource.npmPackage
          .split('/')
          .map((seg) => (seg.startsWith('@') ? `@${encodeURIComponent(seg.slice(1))}` : encodeURIComponent(seg)))
          .join('/');
        const npm = await fetchUpstreamJson<{
          'dist-tags'?: { latest?: string };
          time?: Record<string, string>;
        }>({
          provider: 'npm',
          cacheKey: `npm:pkg:${resource.npmPackage}`,
          url: `https://registry.npmjs.org/${npmPath}`,
          ttlMs: 30 * 60_000,
        });

        if (npm.ok && npm.data) {
          const latest = sanitizePlainText(npm.data['dist-tags']?.latest || '', 40);
          if (latest) meta.latestVersion = latest;
          const modified = normalizeDateString(npm.data.time?.modified, '');
          if (modified) meta.npmUpdatedAt = modified;
          meta.fetchedAt = meta.fetchedAt || npm.cachedAt || new Date().toISOString();
        } else if (npm.status === 'rate-limited') {
          npmRateLimited = true;
        }
      }

      return [id, meta] as const;
    }),
  );

  const items: Record<string, UpstreamMetadata> = {};
  let enrichedCount = 0;
  for (const [id, meta] of entries) {
    if (Object.keys(meta).length > 0) {
      items[id] = meta;
      enrichedCount += 1;
    }
  }

  return {
    items,
    enrichedCount,
    rateLimited: githubRateLimited || npmRateLimited,
    githubRateLimited,
    npmRateLimited,
  };
}
