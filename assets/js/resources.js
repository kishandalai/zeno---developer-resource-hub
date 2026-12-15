import { isFavorite, restoreFavoriteAt, toggleFavorite } from './favorites.js';
import { emitParticles, flashCopyMorph, prefersReducedMotion } from './motion.js';

const cache = {
  icons: null,
  fonts: null,
  colors: null,
  openSource: null,
  allResources: null,
};

const inflight = {
  icons: null,
  fonts: null,
  colors: null,
  openSource: null,
  allResources: null,
};

const DISALLOWED_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function safeJsonParse(rawText) {
  return JSON.parse(String(rawText ?? ''), (key, value) => {
    if (DISALLOWED_JSON_KEYS.has(key)) {
      throw new Error(`Disallowed JSON key "${key}"`);
    }
    return value;
  });
}

export function sanitizePlainText(raw, maxLength = 200) {
  return String(raw ?? '')
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/javascript:/gi, '')
    .replace(/vbscript:/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

export function isSafeHttpsOrRelativeUrl(raw, { allowRelative = true, requireHttps = true } = {}) {
  const value = String(raw ?? '').replace(/[\u0000-\u001F\u007F-\u009F]/g, '').trim();
  if (!value) return allowRelative;
  if (value === '#') return allowRelative;
  if (allowRelative && value.startsWith('/') && !value.startsWith('//') && !value.includes('\\')) {
    return true;
  }
  try {
    const parsed = new URL(value);
    if (parsed.username || parsed.password) return false;
    const protocolOk = requireHttps
      ? parsed.protocol === 'https:'
      : parsed.protocol === 'https:' || parsed.protocol === 'http:';
    if (!protocolOk || !parsed.hostname || !parsed.hostname.includes('.')) return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\.|^10\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const TOAST_ICONS = {
  success:
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
  error:
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>',
  info:
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><line x1="12" x2="12" y1="16" y2="12"/><line x1="12" x2="12.01" y1="8" y2="8"/></svg>',
};

function inferToastType(message, options) {
  if (options.type === 'success' || options.type === 'error' || options.type === 'info') {
    return options.type;
  }
  const lower = String(message || '').toLowerCase();
  if (/(unable|error|invalid|failed|fix|maximum|no saved|cannot|empty)/.test(lower)) {
    return 'error';
  }
  if (/(copied|saved|downloaded|exported|imported|generated|restored|loaded|ready)/.test(lower)) {
    return 'success';
  }
  return 'info';
}

export function showToast(message, options = {}) {
  let region = document.getElementById('zeno-toast-region');
  if (!region) {
    region = document.createElement('div');
    region.id = 'zeno-toast-region';
    region.className = 'toast-region';
    region.setAttribute('aria-live', 'polite');
    document.body.appendChild(region);
  }

  const type = inferToastType(message, options);
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.setAttribute('role', type === 'error' ? 'alert' : 'status');

  const content = document.createElement('div');
  content.className = 'toast-content';

  const icon = document.createElement('span');
  icon.className = 'toast-icon';
  icon.innerHTML = TOAST_ICONS[type];

  const label = document.createElement('span');
  label.textContent = message;

  content.appendChild(icon);
  content.appendChild(label);
  toast.appendChild(content);

  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    toast.classList.add('is-leaving');
    window.setTimeout(() => toast.remove(), 190);
  };

  if (options.actionLabel && typeof options.onAction === 'function') {
    const actionBtn = document.createElement('button');
    actionBtn.type = 'button';
    actionBtn.className = 'toast-action-btn';
    actionBtn.textContent = options.actionLabel;
    actionBtn.addEventListener('click', () => {
      options.onAction();
      dismiss();
    });
    toast.appendChild(actionBtn);
  }

  // Cap visible toasts to 3 so rapid clicks stay clean
  while (region.children.length >= 3) {
    region.firstElementChild?.remove();
  }

  region.appendChild(toast);

  const defaultDuration = type === 'error' ? 3600 : options.actionLabel ? 4500 : 2500;
  const duration = typeof options.duration === 'number' ? options.duration : defaultDuration;
  window.setTimeout(dismiss, duration);
}

export async function copyText(text, successMessage = 'Copied to clipboard') {
  const value = String(text ?? '');
  if (!value.trim()) {
    showToast('Nothing available to copy yet.', { type: 'error' });
    return false;
  }
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(value);
    } else {
      const textarea = document.createElement('textarea');
      textarea.value = value;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
    }
    showToast(successMessage, { type: 'success' });
    return true;
  } catch {
    showToast('Unable to copy automatically. Select the text manually.', { type: 'error' });
    return false;
  }
}

export function renderSkeletonCards(count = 6) {
  return Array.from({ length: count })
    .map(
      () => `
      <div class="skeleton-card" aria-hidden="true">
        <div style="display:flex; flex-direction:column; gap:10px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:12px;">
            <div class="skeleton-bar" style="height:20px; width:56%;"></div>
            <div class="skeleton-bar" style="height:36px; width:36px; border-radius:9999px; flex-shrink:0;"></div>
          </div>
          <div class="skeleton-bar" style="height:13px; width:42%;"></div>
          <div class="skeleton-bar" style="height:14px; width:96%; margin-top:6px;"></div>
          <div class="skeleton-bar" style="height:14px; width:78%;"></div>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; padding-top:12px; border-top:1px solid var(--color-border-faint);">
          <div class="skeleton-bar" style="height:14px; width:30%;"></div>
          <div class="skeleton-bar" style="height:12px; width:22%;"></div>
        </div>
      </div>
    `,
    )
    .join('');
}

export function applySmoothReveal(container, selector = '.card, .icon-tile, .swipe-card-wrap') {
  if (!container || prefersReducedMotion()) return;
  const items = container.querySelectorAll(selector);
  items.forEach((el, index) => {
    const delay = Math.min(index * 20, 140);
    el.style.setProperty('--reveal-delay', `${delay}ms`);
    el.classList.add('reveal-item');
    const cleanup = () => {
      el.classList.remove('reveal-item');
      el.style.removeProperty('--reveal-delay');
    };
    el.addEventListener('animationend', cleanup, { once: true });
    window.setTimeout(cleanup, delay + 320);
  });
}

/* ==========================================================================
   Safe LocalStorage Persistence Helpers (Auto-Save & Quota Recovery)
   ========================================================================== */

export function readStoredJson(key, fallback = null) {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed = safeJsonParse(raw);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore secondary storage errors in restricted contexts
    }
    return fallback;
  }
}

export function writeStoredJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function removeStoredKey(key) {
  try {
    localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

const OFFLINE_CATALOG_PREFIX = 'zeno-catalog-cache-v3-';

const BUTTON_ERROR_ICON_SVG =
  '<svg class="btn-error-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';

const ERROR_RETRY_ICON_SVG =
  '<svg class="btn-error-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>';

export function flashButtonError(btn, errorLabel = 'Fix errors & retry', options = {}) {
  if (!(btn instanceof HTMLElement)) return;
  const { formEl = null, resetMs = 2600 } = options;

  if (btn.dataset.zenoErrorTimer) {
    window.clearTimeout(Number(btn.dataset.zenoErrorTimer));
    delete btn.dataset.zenoErrorTimer;
  }

  if (!btn.classList.contains('is-error')) {
    btn.dataset.zenoIdleHtml = btn.innerHTML;
  }

  if (btn instanceof HTMLButtonElement) {
    btn.disabled = false;
  }
  btn.classList.remove('is-loading', 'is-success');

  if (!prefersReducedMotion()) {
    btn.classList.remove('is-error');
    void btn.offsetWidth;
  }

  btn.classList.add('is-error');
  btn.innerHTML = `${BUTTON_ERROR_ICON_SVG}<span>${escapeHtml(errorLabel)}</span>`;

  const restore = () => {
    if (btn.dataset.zenoErrorTimer) {
      window.clearTimeout(Number(btn.dataset.zenoErrorTimer));
      delete btn.dataset.zenoErrorTimer;
    }
    btn.classList.remove('is-error');
    if (typeof btn.dataset.zenoIdleHtml === 'string') {
      btn.innerHTML = btn.dataset.zenoIdleHtml;
      delete btn.dataset.zenoIdleHtml;
    }
  };

  if (formEl instanceof HTMLElement) {
    formEl.addEventListener('input', restore, { once: true });
  }

  btn.dataset.zenoErrorTimer = String(window.setTimeout(restore, resetMs));
}

export function renderErrorState(container, options = {}) {
  if (!container) return;
  const {
    title = 'Unable to load data',
    message = 'Something interrupted the request. Check your connection and try again.',
    retryLabel = 'Retry loading',
    onRetry = null,
    secondaryHref = '',
    secondaryLabel = '',
  } = options;

  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
  const effectiveTitle = !isOnline ? 'You are offline' : title;
  const effectiveMessage = !isOnline
    ? 'Not cached on this device yet. Offline tools below stay usable, and this catalog refreshes on reconnect.'
    : message;

  const offlineToolsHtml = !isOnline
    ? `
      <div class="offline-tools-grid" aria-label="Available offline tools">
        <a href="/favorites.html" class="offline-tool-link">
          <strong class="body-sm-strong">Saved Favorites</strong>
          <span class="caption">View &amp; export bookmarks</span>
        </a>
        <a href="/colors.html" class="offline-tool-link">
          <strong class="body-sm-strong">Color &amp; Contrast Lab</strong>
          <span class="caption">WCAG, HEX/RGB/HSL &amp; gradients</span>
        </a>
        <a href="/about.html#submit" class="offline-tool-link">
          <strong class="body-sm-strong">Submission Drafts</strong>
          <span class="caption">Auto-saved locally</span>
        </a>
      </div>
    `
    : '';

  container.innerHTML = `
    <div class="error-recovery-card reveal-item ${!isOnline ? 'is-offline' : ''}" role="alert" style="grid-column: 1 / -1;">
      <div class="error-recovery-head">
        <div class="error-recovery-icon" aria-hidden="true">
          ${
            !isOnline
              ? '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="2" x2="22" y1="2" y2="22"/><path d="M8.5 16.5a5 5 0 0 1 7 0"/><path d="M2 8.82a15 15 0 0 1 4.17-2.65"/><path d="M10.66 5c4.01-.36 8.14.9 11.34 3.76"/><path d="M16.85 11.25a10 10 0 0 1 2.22 1.68"/><path d="M5 13a10 10 0 0 1 5.24-2.76"/><line x1="12" x2="12.01" y1="20" y2="20"/></svg>'
              : '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>'
          }
        </div>
        <div class="error-recovery-body">
          <h3 class="heading-card">${escapeHtml(effectiveTitle)}</h3>
          <p class="body-sm">${escapeHtml(effectiveMessage)}</p>
        </div>
        <div class="error-recovery-actions">
          ${typeof onRetry === 'function' ? `<button type="button" class="btn btn-error btn-sm" data-error-retry>${ERROR_RETRY_ICON_SVG}<span>${escapeHtml(retryLabel)}</span></button>` : ''}
          ${secondaryHref && secondaryLabel ? `<a href="${escapeHtml(secondaryHref)}" class="btn btn-tertiary btn-sm">${escapeHtml(secondaryLabel)}</a>` : ''}
        </div>
      </div>
      ${offlineToolsHtml}
    </div>
  `;

  if (typeof onRetry === 'function') {
    const retryBtn = container.querySelector('[data-error-retry]');
    const triggerRetry = () => {
      if (retryBtn instanceof HTMLButtonElement) {
        retryBtn.disabled = true;
        retryBtn.innerHTML = '<span>Reconnecting...</span>';
      }
      onRetry();
    };
    retryBtn?.addEventListener('click', triggerRetry);
    if (!isOnline) {
      const handleOnline = () => {
        if (!document.body.contains(container)) return;
        triggerRetry();
      };
      window.addEventListener('online', handleOnline, { once: true });
    }
  }
}

export function clearDataCache(key = null) {
  if (key && key in cache) {
    cache[key] = null;
    inflight[key] = null;
    if (key !== 'allResources') {
      cache.allResources = null;
      inflight.allResources = null;
    }
    return;
  }
  cache.icons = null;
  cache.fonts = null;
  cache.colors = null;
  cache.openSource = null;
  cache.allResources = null;
  inflight.icons = null;
  inflight.fonts = null;
  inflight.colors = null;
  inflight.openSource = null;
  inflight.allResources = null;
}

function readOfflineSnapshot(key) {
  const saved = readStoredJson(`${OFFLINE_CATALOG_PREFIX}${key}`, null);
  if (!saved || typeof saved !== 'object' || !saved.data) return null;
  return {
    data: saved.data,
    savedAt: typeof saved.savedAt === 'number' ? saved.savedAt : Date.now(),
  };
}

function writeOfflineSnapshot(key, data) {
  writeStoredJson(`${OFFLINE_CATALOG_PREFIX}${key}`, {
    savedAt: Date.now(),
    data,
  });
}

function formatSnapshotAge(savedAt) {
  if (!savedAt) return 'earlier';
  const diffMin = Math.max(0, Math.round((Date.now() - savedAt) / 60000));
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  return new Date(savedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function showOfflineSnapshotNotice(container, savedAt, onRefresh = null) {
  if (!container || !container.parentElement) return;
  const host = container.parentElement;
  let notice = host.querySelector('[data-offline-snapshot-notice]');
  if (!notice) {
    notice = document.createElement('div');
    notice.setAttribute('data-offline-snapshot-notice', 'true');
    notice.className = 'offline-snapshot-notice reveal-item';
    notice.setAttribute('role', 'status');
    host.insertBefore(notice, container);
  }
  const ageText = formatSnapshotAge(savedAt);
  notice.innerHTML = `
    <div class="offline-snapshot-copy">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h.01"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/><path d="M5 12.859a10 10 0 0 1 5.17-2.69"/><path d="M19 12.859a10 10 0 0 0-2.007-1.523"/><path d="M2 8.82a15 15 0 0 1 4.177-2.643"/><path d="M22 8.82a15 15 0 0 0-11.288-3.764"/></svg>
      <span>Showing saved offline catalog (${escapeHtml(ageText)}).</span>
    </div>
    <button type="button" class="inline-retry-link" data-snapshot-refresh>Refresh</button>
  `;
  const btn = notice.querySelector('[data-snapshot-refresh]');
  if (btn && typeof onRefresh === 'function') {
    btn.addEventListener('click', () => {
      notice?.remove();
      onRefresh();
    });
  }
}

export function clearOfflineSnapshotNotice(container) {
  container?.parentElement?.querySelector('[data-offline-snapshot-notice]')?.remove();
}

export function createLoadingProgressBanner(container, options = {}) {
  const {
    label = 'Loading resource catalog',
    totalSteps = 1,
    cacheKey = '',
    onUseCache = null,
  } = options;
  if (!container || !container.parentElement) {
    return { update() {}, finish() {} };
  }

  const host = container.parentElement;
  host.querySelector('[data-loading-progress-banner]')?.remove();

  const banner = document.createElement('div');
  banner.setAttribute('data-loading-progress-banner', 'true');
  banner.className = 'loading-progress-banner';
  banner.setAttribute('role', 'status');
  banner.setAttribute('aria-live', 'polite');

  const snapshot = cacheKey ? readOfflineSnapshot(cacheKey) : null;
  banner.innerHTML = `
    <div class="loading-progress-head">
      <div class="loading-progress-text-wrap">
        <span class="loading-progress-dot" aria-hidden="true"></span>
        <span class="body-sm-strong" data-progress-label>${escapeHtml(label)}...</span>
      </div>
      <div class="loading-progress-meta">
        <span class="caption tabular-nums" data-progress-pct>${totalSteps > 1 ? `0 / ${totalSteps}` : 'Connecting'}</span>
        ${
          snapshot && typeof onUseCache === 'function'
            ? '<button type="button" class="inline-retry-link" data-use-cached hidden>Load cached copy</button>'
            : ''
        }
      </div>
    </div>
    <div class="loading-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="8">
      <div class="loading-progress-fill" data-progress-fill style="transform: scaleX(0.08);"></div>
    </div>
    <p class="caption loading-progress-slow" data-slow-hint hidden>Taking longer than usual — slower connection detected. Still fetching…</p>
  `;

  host.insertBefore(banner, container);

  const labelEl = banner.querySelector('[data-progress-label]');
  const pctEl = banner.querySelector('[data-progress-pct]');
  const fillEl = banner.querySelector('[data-progress-fill]');
  const trackEl = banner.querySelector('.loading-progress-track');
  const slowEl = banner.querySelector('[data-slow-hint]');
  const useCachedBtn = banner.querySelector('[data-use-cached]');

  if (useCachedBtn && snapshot && typeof onUseCache === 'function') {
    useCachedBtn.addEventListener('click', () => {
      onUseCache(snapshot);
    });
  }

  let finished = false;
  const slowTimer = window.setTimeout(() => {
    if (finished) return;
    banner.classList.add('is-slow');
    if (slowEl) slowEl.hidden = false;
    if (useCachedBtn) useCachedBtn.hidden = false;
  }, 1300);

  return {
    update({ ratio = null, stepLabel = '', detail = '' } = {}) {
      if (finished) return;
      if (stepLabel && labelEl) labelEl.textContent = stepLabel;
      if (detail && pctEl) {
        pctEl.textContent = detail;
      } else if (typeof ratio === 'number' && Number.isFinite(ratio) && pctEl) {
        pctEl.textContent = `${Math.min(100, Math.max(1, Math.round(ratio * 100)))}%`;
      }
      if (typeof ratio === 'number' && Number.isFinite(ratio) && fillEl && trackEl) {
        const clamped = Math.max(0.08, Math.min(1, ratio));
        fillEl.style.transform = `scaleX(${clamped.toFixed(3)})`;
        trackEl.setAttribute('aria-valuenow', String(Math.round(clamped * 100)));
      }
    },
    finish() {
      if (finished) return;
      finished = true;
      window.clearTimeout(slowTimer);
      if (fillEl) fillEl.style.transform = 'scaleX(1)';
      banner.classList.add('is-done');
      window.setTimeout(() => banner.remove(), 220);
    },
  };
}

let networkMonitorInitialized = false;

export function initNetworkStatusMonitor() {
  if (networkMonitorInitialized || typeof window === 'undefined') return;
  networkMonitorInitialized = true;

  let bannerEl = null;
  let hideTimer = 0;

  const ensureBanner = () => {
    if (bannerEl && document.body.contains(bannerEl)) return bannerEl;
    bannerEl = document.createElement('div');
    bannerEl.id = 'zeno-network-banner';
    bannerEl.className = 'network-status-banner';
    bannerEl.setAttribute('role', 'status');
    bannerEl.setAttribute('aria-live', 'polite');
    bannerEl.hidden = true;
    document.body.appendChild(bannerEl);
    return bannerEl;
  };

  const showOfflineBanner = () => {
    if (hideTimer) window.clearTimeout(hideTimer);
    document.documentElement.dataset.network = 'offline';
    const el = ensureBanner();
    el.hidden = false;
    el.classList.remove('is-online');
    el.classList.add('is-offline', 'is-visible');
    el.innerHTML = `
      <div class="network-banner-inner">
        <span class="network-banner-copy">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="2" x2="22" y1="2" y2="22"/><path d="M8.5 16.5a5 5 0 0 1 7 0"/><path d="M2 8.82a15 15 0 0 1 4.17-2.65"/><path d="M16.85 11.25a10 10 0 0 1 2.22 1.68"/><path d="M5 13a10 10 0 0 1 5.24-2.76"/><line x1="12" x2="12.01" y1="20" y2="20"/></svg>
          <span><strong>Offline mode</strong> — Cached resources, favorites, and color tools still work.</span>
        </span>
        <div class="network-banner-actions">
          <a href="/favorites.html" class="network-banner-link">Saved</a>
          <button type="button" class="network-banner-dismiss" aria-label="Dismiss offline notice">Dismiss</button>
        </div>
      </div>
    `;
    el.querySelector('.network-banner-dismiss')?.addEventListener('click', () => {
      el.classList.remove('is-visible');
      window.setTimeout(() => {
        el.hidden = true;
      }, 220);
    });
  };

  const showReconnectedBanner = () => {
    if (hideTimer) window.clearTimeout(hideTimer);
    document.documentElement.dataset.network = 'online';
    const el = ensureBanner();
    el.hidden = false;
    el.classList.remove('is-offline');
    el.classList.add('is-online', 'is-visible');
    el.innerHTML = `
      <div class="network-banner-inner">
        <span class="network-banner-copy">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>
          <span><strong>Back online</strong> — Connection restored.</span>
        </span>
      </div>
    `;
    hideTimer = window.setTimeout(() => {
      el.classList.remove('is-visible');
      window.setTimeout(() => {
        el.hidden = true;
      }, 220);
    }, 2600);
  };

  document.documentElement.dataset.network = navigator.onLine !== false ? 'online' : 'offline';
  if (navigator.onLine === false) {
    showOfflineBanner();
  }

  window.addEventListener('offline', () => {
    showOfflineBanner();
  });

  window.addEventListener('online', () => {
    showReconnectedBanner();
    window.dispatchEvent(new CustomEvent('zeno:network-restored'));
  });
}

function editDistance(a, b) {
  const s = a.toLowerCase();
  const t = b.toLowerCase();
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;
  const prev = Array.from({ length: t.length + 1 }, (_, i) => i);
  const curr = new Array(t.length + 1);
  for (let i = 1; i <= s.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= t.length; j += 1) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= t.length; j += 1) prev[j] = curr[j];
  }
  return prev[t.length];
}

export function suggestSimilarTerms(candidates, query, limit = 4) {
  const q = String(query || '').trim().toLowerCase();
  const unique = Array.from(
    new Set(
      (candidates || [])
        .map((c) => String(c || '').trim())
        .filter((c) => c.length >= 2 && c.toLowerCase() !== q),
    ),
  );
  if (!q) return unique.slice(0, limit);

  const scored = unique
    .map((term) => {
      const lower = term.toLowerCase();
      let score = 999;
      if (lower.startsWith(q)) score = 0;
      else if (lower.includes(q) || q.includes(lower)) score = 1;
      else {
        const dist = editDistance(q, lower);
        const maxLen = Math.max(q.length, lower.length);
        if (dist <= Math.max(2, Math.floor(maxLen * 0.45))) {
          score = 2 + dist;
        }
      }
      return { term, score };
    })
    .filter((entry) => entry.score < 999)
    .sort((a, b) => a.score - b.score || a.term.localeCompare(b.term));

  return scored.slice(0, limit).map((e) => e.term);
}

export function getSafeErrorMessage(err, fallback = 'Something went wrong. Please try again.') {
  if (!(err instanceof Error)) return fallback;
  const msg = String(err.message || '').trim();
  if (!msg || msg.length > 180) return fallback;
  if (
    /(?:\/api\/|\/catalog\/|\/data\/|http\s*\d{3}|typeerror|syntaxerror|referenceerror|failed to fetch|load failed|networkerror|unexpected token|json|sql|sqlite|stack|enoent|econn)/i.test(
      msg,
    )
  ) {
    return fallback;
  }
  return msg;
}

async function fetchJson(path, { retries = 1, timeoutMs = 8000, onProgress = null } = {}) {
  let lastError = null;
  const cleanBasePath = String(path || '').split('?')[0];
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const requestUrl = attempt > 0 && cleanBasePath && cleanBasePath !== path ? cleanBasePath : path;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const res = await fetch(requestUrl, controller ? { signal: controller.signal } : undefined);
      if (timer) window.clearTimeout(timer);
      if (!res.ok) {
        if (res.status === 429) {
          throw new Error('Too many requests right now. Please wait a moment and try again.');
        }
        throw new Error('Unable to load the catalog right now. Please try again.');
      }
      const contentType = String(res.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html')) {
        throw new Error('Unable to load the catalog right now. Please try again.');
      }
      const total = Number(res.headers.get('content-length') || 0);
      if (typeof onProgress === 'function' && res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const chunks = [];
        let loaded = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            loaded += value.byteLength;
            onProgress({
              loaded,
              total,
              ratio: total > 0 ? Math.min(0.98, loaded / total) : null,
            });
          }
        }
        const merged = new Uint8Array(loaded);
        let offset = 0;
        for (const chunk of chunks) {
          merged.set(chunk, offset);
          offset += chunk.byteLength;
        }
        const text = new TextDecoder().decode(merged).trim();
        if (!text || text.startsWith('<')) {
          throw new Error('Unable to load the catalog right now. Please try again.');
        }
        onProgress({ loaded, total: total || loaded, ratio: 1 });
        return safeJsonParse(text);
      }
      const rawText = (await res.text()).trim();
      if (!rawText || rawText.startsWith('<')) {
        throw new Error('Unable to load the catalog right now. Please try again.');
      }
      const json = safeJsonParse(rawText);
      if (typeof onProgress === 'function') {
        onProgress({ loaded: 1, total: 1, ratio: 1 });
      }
      return json;
    } catch (err) {
      if (timer) window.clearTimeout(timer);
      lastError =
        err instanceof DOMException && err.name === 'AbortError'
          ? new Error('The request timed out. Check your connection and try again.')
          : new Error(getSafeErrorMessage(err, 'Unable to load the catalog right now. Please try again.'));
      if (attempt < retries && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        await new Promise((resolve) => window.setTimeout(resolve, 350 * (attempt + 1)));
      }
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Unable to load the catalog right now. Please try again.');
}

async function loadCachedResource(key, path, forceRefresh = false, onProgress = null) {
  if (forceRefresh) {
    cache[key] = null;
    inflight[key] = null;
  }
  if (cache[key]) {
    if (typeof onProgress === 'function') onProgress({ loaded: 1, total: 1, ratio: 1 });
    return cache[key];
  }
  if (!inflight[key]) {
    inflight[key] = fetchJson(path, { onProgress })
      .then((data) => {
        cache[key] = data;
        writeOfflineSnapshot(key, data);
        return data;
      })
      .catch((err) => {
        const snapshot = readOfflineSnapshot(key);
        if (snapshot && snapshot.data && typeof snapshot.data === 'object') {
          const fallbackCopy = {
            ...snapshot.data,
            __zenoOfflineFallback: true,
            __zenoSavedAt: snapshot.savedAt,
          };
          cache[key] = fallbackCopy;
          return fallbackCopy;
        }
        throw err;
      })
      .finally(() => {
        inflight[key] = null;
      });
  }
  return inflight[key];
}

export function loadIconsData(forceRefresh = false, onProgress = null) {
  return loadCachedResource('icons', '/data/icons.json?v=3', forceRefresh, onProgress);
}

export function loadFontsData(forceRefresh = false, onProgress = null) {
  return loadCachedResource('fonts', '/data/fonts.json?v=3', forceRefresh, onProgress);
}

export function loadColorsData(forceRefresh = false, onProgress = null) {
  return loadCachedResource('colors', '/data/colors.json?v=3', forceRefresh, onProgress);
}

export function loadOpenSourceData(forceRefresh = false, onProgress = null) {
  return loadCachedResource('openSource', '/data/open-source.json?v=3', forceRefresh, onProgress);
}

export async function loadAllResources(forceRefresh = false, onStageProgress = null) {
  if (forceRefresh) {
    clearDataCache();
  }
  if (cache.allResources) {
    if (typeof onStageProgress === 'function') {
      onStageProgress({ completed: 4, total: 4, ratio: 1, stepLabel: 'Catalog ready' });
    }
    return cache.allResources;
  }
  if (inflight.allResources) {
    return inflight.allResources;
  }

  inflight.allResources = (async () => {
    let completed = 0;
    const total = 4;
    const trackStage = (label, loader) =>
      loader().then((res) => {
        completed += 1;
        if (typeof onStageProgress === 'function') {
          onStageProgress({
            completed,
            total,
            ratio: completed / total,
            stepLabel: `Loaded ${label} (${completed} of ${total})`,
          });
        }
        return res;
      });

    const [iconsData, fontsData, colorsData, osData] = await Promise.all([
      trackStage('icon libraries', () => loadIconsData()),
      trackStage('typography', () => loadFontsData()),
      trackStage('color palettes', () => loadColorsData()),
      trackStage('open source', () => loadOpenSourceData()),
    ]);

    const normalized = [];
    const usedOfflineFallback = Boolean(
      iconsData.__zenoOfflineFallback ||
        fontsData.__zenoOfflineFallback ||
        colorsData.__zenoOfflineFallback ||
        osData.__zenoOfflineFallback,
    );
    const offlineSavedAt =
      iconsData.__zenoSavedAt || fontsData.__zenoSavedAt || colorsData.__zenoSavedAt || osData.__zenoSavedAt || null;

    (iconsData.libraries || []).forEach((lib) => {
      normalized.push({
        id: lib.id,
        name: lib.name,
        category: 'Icons',
        subCategory: 'Icon Library',
        description: lib.description,
        url: lib.url,
        secondaryUrl: lib.repoUrl,
        secondaryLabel: 'GitHub',
        license: lib.license,
        tags: lib.tags || [],
        featured: Boolean(lib.featured),
        addedDate: lib.addedDate || '2026-03-01',
        internalUrl: `/icons.html?library=${encodeURIComponent(lib.slug)}`,
      });
    });

    (fontsData.resources || []).forEach((res) => {
      normalized.push({
        id: res.id,
        name: res.name,
        category: 'Fonts & Typography',
        subCategory: res.subCategory || 'Typography',
        description: res.description,
        url: res.url,
        license: res.license,
        tags: res.tags || [],
        featured: Boolean(res.featured),
        addedDate: res.addedDate || '2026-03-01',
        internalUrl: '/fonts.html',
      });
    });

    (fontsData.googleFonts || []).slice(0, 8).forEach((font) => {
      normalized.push({
        id: font.id,
        name: font.name,
        category: 'Fonts & Typography',
        subCategory: font.classification,
        description: font.description,
        url: font.url,
        license: font.license,
        tags: [...(font.tags || []), font.classification.toLowerCase()],
        featured: Boolean(font.featured),
        addedDate: font.addedDate || '2026-03-01',
        internalUrl: `/fonts.html?font=${encodeURIComponent(font.name)}`,
      });
    });

    (colorsData.resources || []).forEach((res) => {
      normalized.push({
        id: res.id,
        name: res.name,
        category: 'Colors & Gradients',
        subCategory: res.subCategory || 'Color Tool',
        description: res.description,
        url: res.url,
        license: res.license,
        tags: res.tags || [],
        featured: Boolean(res.featured),
        addedDate: res.addedDate || '2026-03-01',
        internalUrl: '/colors.html',
      });
    });

    (osData.projects || []).forEach((proj) => {
      normalized.push({
        id: proj.id,
        name: proj.name,
        category: 'Open Source',
        subCategory: proj.category,
        language: proj.language,
        description: proj.description,
        url: proj.repoUrl,
        secondaryUrl: proj.docsUrl,
        secondaryLabel: 'Docs',
        license: proj.license,
        tags: [...(proj.tags || []), proj.language.toLowerCase()],
        featured: Boolean(proj.featured),
        addedDate: proj.addedDate || '2026-03-01',
        internalUrl: '/open-source.html',
      });
    });

    if (usedOfflineFallback) {
      Object.defineProperty(normalized, '__zenoOfflineFallback', { value: true, enumerable: false });
      Object.defineProperty(normalized, '__zenoSavedAt', { value: offlineSavedAt, enumerable: false });
    }

    cache.allResources = normalized;
    return normalized;
  })().finally(() => {
    inflight.allResources = null;
  });

  return inflight.allResources;
}

const BOOKMARK_ICON =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>';

const CHEVRON_ICON =
  '<svg class="expand-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

const COPY_MORPH_SVG =
  '<span class="copy-morph-icon" aria-hidden="true"><svg class="icon-copy" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg><svg class="icon-check" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg></span>';

export function renderResourceCardHtml(item, surfaceClass = 'card-white') {
  const saved = isFavorite(item.id);
  const safeUrl = isSafeHttpsOrRelativeUrl(item.url, { allowRelative: true, requireHttps: true }) ? item.url : '#';
  const safeSecondaryUrl = isSafeHttpsOrRelativeUrl(item.secondaryUrl, { allowRelative: false, requireHttps: true })
    ? item.secondaryUrl
    : '';
  const metaParts = [item.category];
  if (item.language) {
    metaParts.push(item.language);
  } else if (item.subCategory && item.subCategory !== item.category) {
    metaParts.push(item.subCategory);
  }

  const tagsLine = (item.tags || []).slice(0, 5).map((t) => escapeHtml(t)).join(', ');
  const primaryLabel = item.category === 'Open Source' ? 'Repository' : 'Visit site';
  const hasDetails = Boolean(tagsLine || item.license || safeSecondaryUrl || item.addedDate);

  return `
    <article class="card ${surfaceClass} card-interactive resource-card" data-resource-id="${escapeHtml(item.id)}" data-spotlight>
      <div class="field-group" style="gap: var(--space-sm);">
        <div class="resource-card-top">
          <div style="min-width:0;">
            <h3 class="heading-card">${escapeHtml(item.name)}</h3>
            <div class="resource-meta-line" style="margin-top: 4px;">
              ${metaParts.map((part) => `<span>${escapeHtml(part)}</span>`).join('')}
            </div>
          </div>
          <button
            type="button"
            class="fav-toggle-btn ${saved ? 'is-saved' : ''}"
            data-fav-id="${escapeHtml(item.id)}"
            aria-pressed="${saved ? 'true' : 'false'}"
            aria-label="${saved ? 'Remove from favorites' : 'Save to favorites'}"
            title="${saved ? 'Saved in favorites' : 'Save to favorites'}"
          >
            ${BOOKMARK_ICON}
          </button>
        </div>
        <p class="body-sm">${escapeHtml(item.description)}</p>
      </div>

      ${
        hasDetails
          ? `<div class="resource-card-expand" aria-hidden="true">
              <div class="resource-card-expand-inner">
                <div class="resource-expand-meta">
                  ${item.license ? `<div class="resource-expand-row"><span class="caption">License</span><span class="body-sm-strong">${escapeHtml(item.license)}</span></div>` : ''}
                  ${item.subCategory && item.subCategory !== item.category ? `<div class="resource-expand-row"><span class="caption">Type</span><span class="body-sm">${escapeHtml(item.subCategory)}</span></div>` : ''}
                  ${item.addedDate ? `<div class="resource-expand-row"><span class="caption">Added</span><span class="caption tabular-nums">${escapeHtml(item.addedDate)}</span></div>` : ''}
                  ${tagsLine ? `<div class="resource-expand-row"><span class="caption">Tags</span><span class="caption">${tagsLine}</span></div>` : ''}
                </div>
                <div class="resource-expand-actions">
                  ${
                    safeSecondaryUrl
                      ? `<a href="${escapeHtml(safeSecondaryUrl)}" target="_blank" rel="noopener noreferrer" class="text-link">
                          <span>${escapeHtml(item.secondaryLabel || 'Docs')}</span>
                        </a>`
                      : ''
                  }
                  <button type="button" class="expanding-pill-btn copy-morph-btn" data-copy-resource-url="${escapeHtml(safeUrl)}" aria-label="Copy ${escapeHtml(item.name)} URL">
                    ${COPY_MORPH_SVG}
                    <span class="expanding-pill-label" data-copy-label>Copy URL</span>
                  </button>
                </div>
              </div>
            </div>`
          : ''
      }

      <div class="resource-card-actions">
        <div class="resource-links">
          <a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" class="text-link">
            <span>${primaryLabel}</span>
          </a>
        </div>
        ${
          hasDetails
            ? `<button type="button" class="card-expand-toggle" data-expand-card aria-expanded="false">
                <span data-expand-label>Details</span>
                ${CHEVRON_ICON}
              </button>`
            : item.addedDate
              ? `<span class="caption tabular-nums">${escapeHtml(item.addedDate)}</span>`
              : ''
        }
      </div>
    </article>
  `;
}

export function bindFavoriteClicks(container, itemsById) {
  if (!container || container.dataset.favBound === 'true') return;
  container.dataset.favBound = 'true';

  container.addEventListener('click', (event) => {
    const targetEl = event.target instanceof Element ? event.target : null;
    if (!targetEl) return;

    const expandBtn = targetEl.closest('[data-expand-card]');
    if (expandBtn) {
      const card = expandBtn.closest('.resource-card');
      const panel = card?.querySelector('.resource-card-expand');
      if (card && panel) {
        const expanded = card.classList.toggle('is-expanded');
        expandBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        panel.setAttribute('aria-hidden', expanded ? 'false' : 'true');
        const label = expandBtn.querySelector('[data-expand-label]');
        if (label) label.textContent = expanded ? 'Less' : 'Details';
      }
      return;
    }

    const copyUrlBtn = targetEl.closest('[data-copy-resource-url]');
    if (copyUrlBtn) {
      const url = copyUrlBtn.getAttribute('data-copy-resource-url');
      if (url) {
        copyText(url, 'Copied resource URL');
        flashCopyMorph(copyUrlBtn, 'Copied');
      }
      return;
    }

    const btn = targetEl.closest('[data-fav-id]');
    if (!btn) return;
    const id = btn.getAttribute('data-fav-id');
    const item = itemsById.get(id);
    if (!item) return;

    // Immediate optimistic button feedback
    btn.classList.remove('is-popping');
    void btn.offsetWidth;
    btn.classList.add('is-popping');

    const result = toggleFavorite(item);
    if (result.saved) {
      emitParticles(btn, { count: 8 });
      showToast(`Saved "${item.name}" to favorites`);
    } else if (result.removed) {
      showToast(`Removed "${item.name}" from favorites`, {
        actionLabel: 'Undo',
        onAction: () => {
          restoreFavoriteAt(result.removed, result.previousIndex);
          showToast(`Restored "${item.name}"`);
        },
      });
    }
  });
}

export function formatSvgMarkup(icon, size = 24, color = 'currentColor') {
  const numericSize = Number(size);
  const safeSize = Number.isFinite(numericSize) ? Math.max(12, Math.min(128, Math.round(numericSize))) : 24;
  const rawColor = String(color || '').trim();
  const safeColor =
    rawColor === 'currentColor' || /^#[0-9a-fA-F]{3,8}$/.test(rawColor) ? rawColor : 'currentColor';
  const rawStroke = Number(icon?.strokeWidth || 2);
  const safeStroke = Number.isFinite(rawStroke) ? Math.max(0.5, Math.min(4, rawStroke)) : 2;
  const rawViewBox = String(icon?.viewBox || '0 0 24 24').trim();
  const safeViewBox = /^-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+\d+(?:\.\d+)?\s+\d+(?:\.\d+)?$/.test(rawViewBox)
    ? rawViewBox
    : '0 0 24 24';

  const modeAttrs =
    icon?.mode === 'fill'
      ? `fill="${escapeHtml(safeColor)}"`
      : `fill="none" stroke="${escapeHtml(safeColor)}" stroke-width="${safeStroke}" stroke-linecap="round" stroke-linejoin="round"`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${safeSize}" height="${safeSize}" viewBox="${escapeHtml(safeViewBox)}" ${modeAttrs}>${String(icon?.markup || '')}</svg>`;
}

export function syncCanonicalMeta() {
  const currentUrl = window.location.origin + window.location.pathname;
  let canonical = document.querySelector('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.setAttribute('rel', 'canonical');
    document.head.appendChild(canonical);
  }
  canonical.setAttribute('href', currentUrl);

  let ogUrl = document.querySelector('meta[property="og:url"]');
  if (!ogUrl) {
    ogUrl = document.createElement('meta');
    ogUrl.setAttribute('property', 'og:url');
    document.head.appendChild(ogUrl);
  }
  ogUrl.setAttribute('content', currentUrl);
}

function secureRandomInt(min, maxInclusive) {
  const span = maxInclusive - min + 1;
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return min + (arr[0] % span);
  }
  return min + Math.floor(Math.random() * span);
}

export function generateLocalCaptchaChallenge() {
  const op = secureRandomInt(0, 1) === 0 ? '+' : '-';
  const a = op === '+' ? secureRandomInt(3, 15) : secureRandomInt(9, 19);
  const b = op === '+' ? secureRandomInt(2, 9) : secureRandomInt(1, 8);
  const expected = op === '+' ? a + b : a - b;
  return {
    prompt: `${a} ${op} ${b}`,
    expected,
    issuedAt: Date.now(),
    isLocal: true,
  };
}

export function renderCaptchaSvgMarkup(prompt) {
  const cleanPrompt = sanitizePlainText(`${prompt} = ?`, 24);
  const chars = Array.from(cleanPrompt);
  const line1Y1 = secureRandomInt(8, 36);
  const line1Y2 = secureRandomInt(8, 36);
  const line2Y1 = secureRandomInt(10, 38);
  const line2Y2 = secureRandomInt(10, 38);
  const charSpans = chars
    .map((ch, idx) => {
      const x = 14 + idx * 18 + secureRandomInt(-2, 2);
      const y = 28 + secureRandomInt(-3, 3);
      const rot = secureRandomInt(-11, 11);
      return `<text x="${x}" y="${y}" transform="rotate(${rot} ${x} ${y})" font-family="var(--font-mono)" font-size="18" font-weight="700" fill="var(--color-ink)">${escapeHtml(ch)}</text>`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 44" width="180" height="44" role="img" aria-label="Math verification challenge">
    <line x1="6" y1="${line1Y1}" x2="174" y2="${line1Y2}" stroke="var(--color-primary)" stroke-width="1.6" stroke-opacity="0.55" />
    <line x1="10" y1="${line2Y1}" x2="170" y2="${line2Y2}" stroke="var(--color-border-subtle)" stroke-width="1.4" stroke-dasharray="4 3" />
    ${charSpans}
  </svg>`;
}
