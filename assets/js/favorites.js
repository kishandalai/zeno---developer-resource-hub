import { isSafeHttpsOrRelativeUrl, safeJsonParse, sanitizePlainText } from './resources.js';

const FAVORITES_KEY = 'zeno-favorites-v1';

let lastSyncedCount = null;

/**
 * @typedef {Object} FavoriteItem
 * @property {string} id
 * @property {string} name
 * @property {string} category
 * @property {string} description
 * @property {string} url
 * @property {string} [secondaryUrl]
 * @property {string} [secondaryLabel]
 * @property {string} [license]
 * @property {string[]} [tags]
 * @property {string[]} [colors]
 * @property {string} savedAt
 */

export function getFavorites() {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    if (!raw) return [];
    const parsed = safeJsonParse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveFavorites(list, { fromSync = false } = {}) {
  const previous = getFavorites();
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(list));
  } catch {
    // Roll back UI to persisted truth if storage write fails
    syncFavoriteUI(previous, false);
    return false;
  }
  syncFavoriteUI(list, !fromSync);
  window.dispatchEvent(new CustomEvent('zeno:favorites-changed', { detail: list }));
  if (!fromSync) {
    window.dispatchEvent(new CustomEvent('zeno:favorites-local-mutation', { detail: list }));
  }
  return true;
}

export function setFavoritesFromSync(items) {
  if (!Array.isArray(items)) return false;
  return saveFavorites(items, { fromSync: true });
}

export function isFavorite(id) {
  return getFavorites().some((item) => item.id === id);
}

export function toggleFavorite(item) {
  const list = getFavorites();
  const idx = list.findIndex((entry) => entry.id === item.id);
  if (idx >= 0) {
    const removed = list[idx];
    list.splice(idx, 1);
    const ok = saveFavorites(list);
    return { saved: !ok, removed, previousIndex: idx };
  }
  const entry = {
    id: item.id,
    name: item.name,
    category: item.category || 'Resource',
    description: item.description || '',
    url: item.url || '#',
    secondaryUrl: item.secondaryUrl || '',
    secondaryLabel: item.secondaryLabel || '',
    license: item.license || '',
    tags: Array.isArray(item.tags) ? item.tags : [],
    colors: Array.isArray(item.colors) ? item.colors : undefined,
    savedAt: new Date().toISOString(),
  };
  list.unshift(entry);
  const ok = saveFavorites(list);
  return { saved: ok, added: entry };
}

export function restoreFavoriteAt(item, index = 0) {
  const list = getFavorites().filter((entry) => entry.id !== item.id);
  const targetIdx = Math.max(0, Math.min(index, list.length));
  list.splice(targetIdx, 0, item);
  return saveFavorites(list);
}

export function restoreFavoritesList(items) {
  if (!Array.isArray(items)) return false;
  return saveFavorites(items);
}

export function removeFavorite(id) {
  const list = getFavorites();
  const idx = list.findIndex((item) => item.id === id);
  if (idx === -1) return null;
  const [removed] = list.splice(idx, 1);
  saveFavorites(list);
  return { removed, index: idx };
}

export function clearAllFavorites() {
  const previous = getFavorites();
  saveFavorites([]);
  return previous;
}

export function syncFavoriteUI(overrideList = null, animateBadge = false) {
  const list = Array.isArray(overrideList) ? overrideList : getFavorites();
  const savedIds = new Set(list.map((item) => item.id));
  const count = list.length;
  const displayCount = count > 99 ? '99+' : count > 0 ? String(count) : '';
  const shouldPop = animateBadge && lastSyncedCount !== null && lastSyncedCount !== count && count > 0;
  lastSyncedCount = count;

  document.querySelectorAll('[data-fav-count]').forEach((el) => {
    el.textContent = displayCount;
    el.setAttribute('data-count', String(count));
    if (shouldPop) {
      el.classList.remove('is-popping');
      void el.offsetWidth;
      el.classList.add('is-popping');
    }
  });

  document.querySelectorAll('[data-mobile-fav-count]').forEach((el) => {
    el.textContent = count > 0 ? String(count) : '';
  });

  document.querySelectorAll('[data-fav-id]').forEach((btn) => {
    const id = btn.getAttribute('data-fav-id');
    const saved = Boolean(id && savedIds.has(id));
    btn.classList.toggle('is-saved', saved);
    btn.setAttribute('aria-pressed', saved ? 'true' : 'false');
    btn.setAttribute('aria-label', saved ? 'Remove from favorites' : 'Save to favorites');
    btn.setAttribute('title', saved ? 'Saved in favorites' : 'Save to favorites');
  });
}

export function exportFavoritesJson() {
  const data = JSON.stringify(getFavorites(), null, 2);
  const blob = new Blob([data], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'zeno-favorites.json';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function isSafeFavoriteUrl(url) {
  return isSafeHttpsOrRelativeUrl(url, { allowRelative: true, requireHttps: true });
}

const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  '',
  'application/json',
  'text/json',
  'application/x-json',
]);

const BINARY_MAGIC_SIGNATURES = [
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

export async function validateUploadFileBeforeRead(file) {
  if (!file) {
    return { ok: false, error: 'No file selected.' };
  }
  const cleanName = sanitizePlainText(file.name || '', 180);
  if (!cleanName.toLowerCase().endsWith('.json')) {
    return { ok: false, error: 'Only .json backup files are allowed.' };
  }
  const mime = String(file.type || '').split(';')[0].trim().toLowerCase();
  if (!ALLOWED_UPLOAD_MIME_TYPES.has(mime)) {
    return { ok: false, error: 'Unsupported file type. Select a JSON file (application/json).' };
  }
  if (file.size <= 0) {
    return { ok: false, error: 'The selected JSON file is empty.' };
  }
  if (file.size > 512 * 1024) {
    return { ok: false, error: 'File exceeds the 512 KB limit for favorites import.' };
  }

  const buffer = new Uint8Array(await file.arrayBuffer());
  for (const sig of BINARY_MAGIC_SIGNATURES) {
    if (sig.bytes.every((b, idx) => buffer[idx] === b)) {
      return { ok: false, error: `Rejected unexpected ${sig.label} binary file.` };
    }
  }
  if (buffer.includes(0x00)) {
    return { ok: false, error: 'Rejected binary content (NUL bytes detected).' };
  }

  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/, '').trim();
  } catch {
    return { ok: false, error: 'File must contain valid UTF-8 JSON text.' };
  }

  if (/^<(?:!doctype|html|svg|script|xml)/i.test(text) || !text.startsWith('[')) {
    return { ok: false, error: 'Expected a JSON array of saved Zeno resources.' };
  }

  return { ok: true, buffer, text };
}

export function importFavoritesJson(rawText) {
  let parsed;
  try {
    parsed = safeJsonParse(String(rawText || '').replace(/^\uFEFF/, '').trim());
  } catch {
    return { ok: false, importedCount: 0, skippedCount: 0, error: 'The selected file contains invalid or unsafe JSON.' };
  }

  if (!Array.isArray(parsed)) {
    return { ok: false, importedCount: 0, skippedCount: 0, error: 'Expected a JSON array of saved Zeno resources.' };
  }

  if (parsed.length > 200) {
    return { ok: false, importedCount: 0, skippedCount: 0, error: 'Import limit is 200 items per file.' };
  }

  const existing = getFavorites();
  const seenIds = new Set(existing.map((item) => item.id));
  const validToAdd = [];
  let skippedCount = 0;

  for (const raw of parsed.slice(0, 200)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      skippedCount += 1;
      continue;
    }
    const id = String(raw.id || '').trim();
    const name = sanitizePlainText(raw.name, 120);
    const url = String(raw.url || '#').trim().slice(0, 500);
    if (!/^[a-zA-Z0-9._:-]{1,120}$/.test(id) || !name || !isSafeFavoriteUrl(url) || seenIds.has(id)) {
      skippedCount += 1;
      continue;
    }
    seenIds.add(id);
    const secUrlRaw = String(raw.secondaryUrl || '').trim().slice(0, 500);
    validToAdd.push({
      id,
      name,
      category: sanitizePlainText(raw.category || 'Resource', 60) || 'Resource',
      description: sanitizePlainText(raw.description || '', 400),
      url,
      secondaryUrl: isSafeHttpsOrRelativeUrl(secUrlRaw, { allowRelative: false, requireHttps: true }) ? secUrlRaw : '',
      secondaryLabel: sanitizePlainText(raw.secondaryLabel || '', 40),
      license: sanitizePlainText(raw.license || '', 60),
      tags: Array.isArray(raw.tags)
        ? raw.tags.map((t) => sanitizePlainText(t, 40).toLowerCase()).filter(Boolean).slice(0, 8)
        : [],
      colors: Array.isArray(raw.colors)
        ? raw.colors.filter((c) => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c)).slice(0, 8)
        : undefined,
      savedAt:
        typeof raw.savedAt === 'string' && raw.savedAt && !Number.isNaN(Date.parse(raw.savedAt))
          ? new Date(raw.savedAt).toISOString()
          : new Date().toISOString(),
    });
  }

  if (validToAdd.length === 0) {
    return {
      ok: false,
      importedCount: 0,
      skippedCount,
      error:
        skippedCount > 0
          ? 'No new valid resources found (entries were already saved or malformed).'
          : 'The JSON file contains an empty list.',
    };
  }

  const nextList = [...validToAdd, ...existing].slice(0, 200);
  const saved = saveFavorites(nextList);
  if (!saved) {
    return {
      ok: false,
      importedCount: 0,
      skippedCount,
      error: 'Browser storage is full or unavailable. Try removing older saved items first.',
    };
  }

  return { ok: true, importedCount: validToAdd.length, skippedCount, error: '' };
}
