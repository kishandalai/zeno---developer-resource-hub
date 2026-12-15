import { exportFavoritesJson, getFavorites } from './favorites.js';
import {
  copyText,
  escapeHtml,
  formatSvgMarkup,
  loadAllResources,
  loadIconsData,
  showToast,
  suggestSimilarTerms,
} from './resources.js';
import { toggleTheme } from './theme.js';

let modalEl = null;
let inputEl = null;
let resultsEl = null;
let clearBtn = null;
let searchIndex = [];
let indexStatus = 'idle'; // 'idle' | 'loading' | 'ready' | 'error'
let indexPromise = null;
let indexProgressState = { ratio: 0.12, stepLabel: 'Loading resource catalog & icons...' };
let activeIndex = -1;
let currentResults = [];

const CMD_ICONS = {
  action:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/></svg>',
  page:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/></svg>',
  resource:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
  theme:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="M2 12h2"/><path d="M20 12h2"/></svg>',
  bookmark:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>',
};

function getQuickCommands() {
  const currentTheme = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  const favCount = getFavorites().length;

  return [
    {
      id: 'cmd-toggle-theme',
      group: 'Quick actions',
      title: currentTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
      subtitle: 'Update appearance immediately',
      iconHtml: CMD_ICONS.theme,
      hint: 'Action',
      tags: ['theme', 'dark', 'light', 'mode', 'toggle'],
      run: (originEl) => {
        const next = toggleTheme(originEl || null);
        showToast(`Switched to ${next} theme`, { type: 'info' });
      },
    },
    {
      id: 'cmd-favorites',
      group: 'Quick actions',
      title: favCount > 0 ? `Open saved favorites (${favCount})` : 'Open saved favorites',
      subtitle: 'Manage locally bookmarked resources',
      iconHtml: CMD_ICONS.bookmark,
      hint: 'Page',
      tags: ['favorites', 'saved', 'bookmarks'],
      url: '/favorites.html',
    },
    {
      id: 'cmd-export-favorites',
      group: 'Quick actions',
      title: 'Export favorites as JSON',
      subtitle: favCount > 0 ? `Download ${favCount} saved items` : 'Save resources first to export a backup',
      iconHtml: CMD_ICONS.action,
      hint: 'Export',
      tags: ['export', 'json', 'backup', 'favorites'],
      run: () => {
        if (getFavorites().length === 0) {
          showToast('No saved favorites to export yet', { type: 'error' });
          return;
        }
        exportFavoritesJson();
        showToast('Exported zeno-favorites.json', { type: 'success' });
      },
    },
    {
      id: 'cmd-page-icons',
      group: 'Navigation',
      title: 'Icon Libraries & SVG Browser',
      subtitle: '5 libraries, 60 SVG icons',
      iconHtml: CMD_ICONS.page,
      hint: 'Icons',
      tags: ['icons', 'svg', 'lucide', 'heroicons', 'tabler', 'phosphor', 'material'],
      url: '/icons.html',
    },
    {
      id: 'cmd-page-fonts',
      group: 'Navigation',
      title: 'Fonts & Typography Previewer',
      subtitle: '15 Google Fonts and pairing tool',
      iconHtml: CMD_ICONS.page,
      hint: 'Fonts',
      tags: ['fonts', 'typography', 'google', 'pairing'],
      url: '/fonts.html',
    },
    {
      id: 'cmd-page-colors',
      group: 'Navigation',
      title: 'Colors, Gradients & WCAG Contrast',
      subtitle: 'Palette generator, gradient builder, converter',
      iconHtml: CMD_ICONS.page,
      hint: 'Colors',
      tags: ['colors', 'gradients', 'contrast', 'wcag', 'palette', 'hex', 'rgb', 'hsl'],
      url: '/colors.html',
    },
    {
      id: 'cmd-page-os',
      group: 'Navigation',
      title: 'Open Source Directory',
      subtitle: '28 curated GitHub repositories',
      iconHtml: CMD_ICONS.page,
      hint: 'Open Source',
      tags: ['open-source', 'github', 'libraries', 'frameworks'],
      url: '/open-source.html',
    },
    {
      id: 'cmd-page-privacy',
      group: 'Navigation',
      title: 'Privacy Policy',
      subtitle: 'Zero analytics, local data controls',
      iconHtml: CMD_ICONS.page,
      hint: 'Legal',
      tags: ['privacy', 'policy', 'data', 'localstorage', 'gdpr'],
      url: '/privacy.html',
    },
    {
      id: 'cmd-page-terms',
      group: 'Navigation',
      title: 'Terms & Conditions',
      subtitle: 'Free access, no hidden fees, license disclosures',
      iconHtml: CMD_ICONS.page,
      hint: 'Legal',
      tags: ['terms', 'conditions', 'legal', 'licenses', 'fees'],
      url: '/terms.html',
    },
    {
      id: 'cmd-page-cookies',
      group: 'Navigation',
      title: 'Cookie & Local Storage Policy',
      subtitle: '0 cookies, live browser storage inspector',
      iconHtml: CMD_ICONS.page,
      hint: 'Legal',
      tags: ['cookie', 'cookies', 'localstorage', 'storage', 'privacy'],
      url: '/cookies.html',
    },
  ];
}

async function ensureSearchIndex(forceRetry = false) {
  if (searchIndex.length > 0 && !forceRetry) return searchIndex;
  if (indexPromise && !forceRetry) return indexPromise;

  indexStatus = 'loading';
  indexProgressState = { ratio: 0.15, stepLabel: 'Connecting to resource catalog...' };
  indexPromise = (async () => {
    try {
      const [resources, iconsData] = await Promise.all([
        loadAllResources(forceRetry, (p) => {
          indexProgressState = {
            ratio: Math.max(0.15, (p.ratio || 0.2) * 0.8),
            stepLabel: p.stepLabel || 'Loading resource catalog...',
          };
          if (modalEl?.classList.contains('is-open') && inputEl?.value.trim()) {
            renderModalResults(inputEl.value);
          }
        }),
        loadIconsData(forceRetry),
      ]);

      indexProgressState = { ratio: 0.92, stepLabel: 'Indexing SVG icons & tags...' };

      const resourceEntries = resources.map((item) => ({
        id: item.id,
        group: 'Resources',
        title: item.name,
        subtitle: item.subCategory ? `${item.category}, ${item.subCategory}` : item.category,
        description: item.description,
        tags: item.tags || [],
        category: item.category,
        iconHtml: CMD_ICONS.resource,
        hint: item.category,
        url: item.internalUrl || item.url,
      }));

      const iconEntries = (iconsData.icons || []).map((icon) => ({
        id: icon.id,
        group: 'SVG Icons',
        title: icon.name,
        subtitle: `${icon.library} icon (${icon.category})`,
        description: `Copy SVG markup or inspect ${icon.name} from ${icon.library}`,
        tags: [icon.library, icon.category, ...(icon.tags || [])],
        category: 'Icons',
        iconHtml: formatSvgMarkup(icon, 16, 'currentColor'),
        hint: 'Copy SVG',
        run: () => {
          copyText(formatSvgMarkup(icon, 24, 'currentColor'), `Copied ${icon.name} SVG markup`);
        },
        url: `/icons.html?q=${encodeURIComponent(icon.name)}`,
      }));

      searchIndex = [...resourceEntries, ...iconEntries];
      indexStatus = 'ready';
      indexProgressState = { ratio: 1, stepLabel: 'Search index ready' };
      return searchIndex;
    } catch (err) {
      indexStatus = 'error';
      throw err;
    } finally {
      indexPromise = null;
    }
  })();

  return indexPromise;
}

function warmSearchIndex() {
  if (indexStatus === 'ready' || indexPromise) return;
  ensureSearchIndex().catch(() => {
    // Silent background warmup; errors surface interactively if palette opens
  });
}

export function filterItemsByQuery(items, query) {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  const terms = q.split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    const haystack = [
      item.title || item.name || '',
      item.description || '',
      item.subtitle || '',
      item.category || '',
      item.subCategory || '',
      item.language || '',
      ...(item.tags || []),
    ]
      .join(' ')
      .toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}

function executeCommand(item, originEl = null) {
  if (!item) return;
  if (typeof item.run === 'function') {
    closeGlobalSearch();
    item.run(originEl);
    return;
  }
  if (item.url) {
    closeGlobalSearch();
    window.location.href = item.url;
  }
}

function buildZeroResultSuggestions(trimmed) {
  const candidates = [];
  searchIndex.forEach((entry) => {
    if (entry.title) candidates.push(entry.title);
    (entry.tags || []).forEach((tag) => candidates.push(tag));
  });
  getQuickCommands().forEach((cmd) => {
    (cmd.tags || []).forEach((tag) => candidates.push(tag));
  });

  const fuzzy = suggestSimilarTerms(candidates, trimmed, 4);
  const fallbacks = ['lucide', 'contrast', 'inter', 'vite', 'dark theme'].filter(
    (term) => term !== trimmed.toLowerCase() && !fuzzy.includes(term),
  );
  return [...fuzzy, ...fallbacks].slice(0, 5);
}

function renderGroupedList(items, trimmed) {
  if (!resultsEl) return;
  currentResults = items;
  activeIndex = items.length > 0 ? 0 : -1;

  if (items.length === 0) {
    if (trimmed && indexStatus === 'loading') {
      const pct = Math.round((indexProgressState.ratio || 0.2) * 100);
      resultsEl.innerHTML = `
        <div class="loading-progress-banner" role="status" aria-live="polite" style="margin: var(--space-sm);">
          <div class="loading-progress-head">
            <div class="loading-progress-text-wrap">
              <span class="loading-progress-dot" aria-hidden="true"></span>
              <span class="body-sm-strong">${escapeHtml(indexProgressState.stepLabel)}</span>
            </div>
            <span class="caption tabular-nums">${pct}%</span>
          </div>
          <div class="loading-progress-track">
            <div class="loading-progress-fill" style="transform: scaleX(${Math.max(0.1, indexProgressState.ratio || 0.2).toFixed(2)});"></div>
          </div>
        </div>
      `;
      return;
    }

    const suggestions = buildZeroResultSuggestions(trimmed);
    const hasFuzzy = suggestions.length > 0;
    resultsEl.innerHTML = `
      <div class="empty-state empty-state-rich" style="padding: var(--space-xl); margin: var(--space-xs);">
        <h3 class="body-sm-strong">No commands or resources matched "${escapeHtml(trimmed)}"</h3>
        <p class="body-sm">${
          hasFuzzy
            ? 'Try a close match or browse below:'
            : 'Try another keyword or browse a category:'
        }</p>
        <div class="empty-suggestions-row" role="group" aria-label="Suggested searches">
          ${suggestions
            .map(
              (term) =>
                `<button type="button" class="suggestion-chip-btn" data-cmd-suggest="${escapeHtml(term)}">${escapeHtml(term)}</button>`,
            )
            .join('')}
        </div>
        <div class="empty-actions-row">
          <button type="button" class="btn btn-secondary btn-sm" data-cmd-clear-inline>Clear query</button>
          <a href="/explore.html" class="btn btn-tertiary btn-sm">Explore directory</a>
        </div>
      </div>
    `;
    return;
  }

  let html = '';
  let lastGroup = '';

  if (trimmed) {
    html += `
      <div style="display:flex; justify-content:space-between; align-items:center; padding: 4px var(--space-md);">
        <span class="caption tabular-nums">${items.length} ${items.length === 1 ? 'match' : 'matches'}</span>
        <a href="/explore.html?q=${encodeURIComponent(trimmed)}" class="caption" style="text-decoration:underline; color:var(--color-ink);">Open full search in Explore</a>
      </div>
    `;
  }

  items.forEach((item, i) => {
    if (item.group && item.group !== lastGroup) {
      html += `<p class="cmd-group-label">${escapeHtml(item.group)}</p>`;
      lastGroup = item.group;
    }
    html += `
      <button type="button" class="search-result-item ${i === activeIndex ? 'is-selected' : ''}" data-search-idx="${i}">
        <span class="cmd-item-left">
          <span class="cmd-icon-box" aria-hidden="true">${item.iconHtml || CMD_ICONS.resource}</span>
          <span style="min-width:0; display:flex; flex-direction:column;">
            <span class="body-sm-strong" style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(item.title)}</span>
            <span class="caption" style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(item.subtitle || '')}</span>
          </span>
        </span>
        <span class="caption" style="flex-shrink:0;">${escapeHtml(item.hint || 'Open')}</span>
      </button>
    `;
  });

  resultsEl.innerHTML = html;
}

function renderModalResults(query) {
  if (!resultsEl) return;
  const trimmed = query.trim();

  if (clearBtn) {
    clearBtn.hidden = trimmed.length === 0;
  }

  const quickCommands = getQuickCommands();
  if (!trimmed) {
    renderGroupedList(quickCommands, '');
    return;
  }

  const matchedCommands = filterItemsByQuery(quickCommands, trimmed).slice(0, 4);
  const matchedResources = filterItemsByQuery(
    searchIndex.filter((i) => i.group === 'Resources'),
    trimmed,
  ).slice(0, 6);
  const matchedIcons = filterItemsByQuery(
    searchIndex.filter((i) => i.group === 'SVG Icons'),
    trimmed,
  ).slice(0, 5);

  renderGroupedList([...matchedCommands, ...matchedResources, ...matchedIcons], trimmed);
  if (trimmed && indexStatus === 'loading' && [...matchedCommands, ...matchedResources, ...matchedIcons].length > 0) {
    const note = document.createElement('div');
    note.className = 'cmd-inline-notice';
    note.setAttribute('role', 'status');
    note.innerHTML = '<span>Loading full resource &amp; icon index…</span>';
    resultsEl.appendChild(note);
  }
}

function updateActiveSelection() {
  if (!resultsEl) return;
  resultsEl.querySelectorAll('[data-search-idx]').forEach((el) => {
    const idx = Number(el.getAttribute('data-search-idx'));
    el.classList.toggle('is-selected', idx === activeIndex);
    if (idx === activeIndex) {
      el.scrollIntoView({ block: 'nearest' });
    }
  });
}

export async function openGlobalSearch(initialQuery = '') {
  if (!modalEl) createSearchModal();
  modalEl.classList.add('is-open');
  modalEl.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';

  if (inputEl) {
    inputEl.value = initialQuery;
    inputEl.focus();
  }

  // Render quick actions immediately (zero perceived latency)
  renderModalResults(initialQuery);

  try {
    await ensureSearchIndex();
    if (modalEl?.classList.contains('is-open') && inputEl && inputEl.value.trim()) {
      renderModalResults(inputEl.value);
    }
  } catch {
    if (resultsEl) {
      if (inputEl && inputEl.value.trim()) {
        renderModalResults(inputEl.value);
      }
      const notice = document.createElement('div');
      notice.className = 'cmd-inline-notice';
      notice.innerHTML =
        '<span>Resource index unavailable. Quick actions still work.</span><button type="button" class="btn btn-error-soft" data-cmd-retry>Retry load</button>';
      const retryBtn = notice.querySelector('[data-cmd-retry]');
      retryBtn?.addEventListener('click', async () => {
        if (retryBtn instanceof HTMLButtonElement) {
          retryBtn.disabled = true;
          retryBtn.textContent = 'Retrying...';
        }
        try {
          await ensureSearchIndex(true);
          notice.remove();
          renderModalResults(inputEl ? inputEl.value : '');
          showToast('Search index ready', { type: 'success' });
        } catch {
          if (retryBtn instanceof HTMLButtonElement) {
            retryBtn.disabled = false;
            retryBtn.textContent = 'Retry load';
          }
          showToast('Still unable to reach resource catalog', { type: 'error' });
        }
      });
      resultsEl.prepend(notice);
    }
  }
}

export function closeGlobalSearch() {
  if (!modalEl) return;
  modalEl.classList.remove('is-open');
  modalEl.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
}

function createSearchModal() {
  modalEl = document.createElement('div');
  modalEl.className = 'modal-backdrop';
  modalEl.id = 'zeno-search-modal';
  modalEl.setAttribute('aria-hidden', 'true');
  modalEl.setAttribute('role', 'dialog');
  modalEl.setAttribute('aria-modal', 'true');
  modalEl.setAttribute('aria-label', 'Command palette and resource search');

  modalEl.innerHTML = `
    <div class="modal-card">
      <div class="modal-header">
        <div style="display:flex; align-items:center; gap:var(--space-sm); flex:1;">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
          <input
            type="search"
            id="zeno-global-search-input"
            class="input"
            style="border:0; box-shadow:none; padding:8px 4px; min-height:40px;"
            placeholder="Type a command or search icons, fonts, colors, repos..."
            autocomplete="off"
          />
        </div>
        <button type="button" id="zeno-global-search-clear" class="btn btn-ghost btn-sm" hidden>Clear</button>
        <button type="button" id="zeno-global-search-close" class="icon-btn" aria-label="Close command palette">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
        </button>
      </div>
      <div class="modal-body" id="zeno-global-search-results"></div>
      <div class="cmd-footer">
        <div class="cmd-footer-keys">
          <span class="cmd-key-item"><span class="kbd-hint">↑↓</span> Navigate</span>
          <span class="cmd-key-item"><span class="kbd-hint">↵</span> Run or open</span>
          <span class="cmd-key-item"><span class="kbd-hint">Esc</span> Close</span>
        </div>
        <span>Command Palette</span>
      </div>
    </div>
  `;

  document.body.appendChild(modalEl);

  inputEl = modalEl.querySelector('#zeno-global-search-input');
  resultsEl = modalEl.querySelector('#zeno-global-search-results');
  clearBtn = modalEl.querySelector('#zeno-global-search-clear');
  const closeBtn = modalEl.querySelector('#zeno-global-search-close');

  modalEl.addEventListener('click', (event) => {
    if (event.target === modalEl) closeGlobalSearch();
  });

  closeBtn.addEventListener('click', closeGlobalSearch);

  clearBtn.addEventListener('click', () => {
    inputEl.value = '';
    renderModalResults('');
    inputEl.focus();
  });

  resultsEl.addEventListener('click', (event) => {
    const suggestBtn = event.target instanceof Element ? event.target.closest('[data-cmd-suggest]') : null;
    if (suggestBtn && inputEl) {
      const nextQ = suggestBtn.getAttribute('data-cmd-suggest') || '';
      inputEl.value = nextQ;
      renderModalResults(nextQ);
      inputEl.focus();
      return;
    }

    const clearInlineBtn = event.target instanceof Element ? event.target.closest('[data-cmd-clear-inline]') : null;
    if (clearInlineBtn && inputEl) {
      inputEl.value = '';
      renderModalResults('');
      inputEl.focus();
      return;
    }

    const itemBtn = event.target instanceof Element ? event.target.closest('[data-search-idx]') : null;
    if (!itemBtn) return;
    const idx = Number(itemBtn.getAttribute('data-search-idx'));
    executeCommand(currentResults[idx], itemBtn);
  });

  resultsEl.addEventListener('mousemove', (event) => {
    const itemBtn = event.target instanceof Element ? event.target.closest('[data-search-idx]') : null;
    if (!itemBtn) return;
    const idx = Number(itemBtn.getAttribute('data-search-idx'));
    if (idx !== activeIndex) {
      activeIndex = idx;
      resultsEl.querySelectorAll('[data-search-idx]').forEach((el) => {
        el.classList.toggle('is-selected', Number(el.getAttribute('data-search-idx')) === activeIndex);
      });
    }
  });

  inputEl.addEventListener('input', () => {
    renderModalResults(inputEl.value);
  });

  inputEl.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (currentResults.length > 0) {
        activeIndex = (activeIndex + 1) % currentResults.length;
        updateActiveSelection();
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (currentResults.length > 0) {
        activeIndex = (activeIndex - 1 + currentResults.length) % currentResults.length;
        updateActiveSelection();
      }
    } else if (event.key === 'Enter') {
      if (activeIndex >= 0 && currentResults[activeIndex]) {
        event.preventDefault();
        executeCommand(currentResults[activeIndex]);
      } else if (inputEl.value.trim()) {
        event.preventDefault();
        closeGlobalSearch();
        window.location.href = `/explore.html?q=${encodeURIComponent(inputEl.value.trim())}`;
      }
    } else if (event.key === 'Escape') {
      closeGlobalSearch();
    }
  });
}

function mountFloatingCommandMenuTrigger(isMac) {
  if (document.getElementById('zeno-command-trigger')) return null;

  const shortcut = isMac ? '⌘K' : 'Ctrl K';
  const btn = document.createElement('button');
  btn.id = 'zeno-command-trigger';
  btn.type = 'button';
  btn.className = 'command-menu-fab';
  btn.setAttribute('data-open-search', '');
  btn.setAttribute('aria-label', `Open command menu (${shortcut})`);
  btn.setAttribute('title', `Command menu (${shortcut})`);
  btn.innerHTML = `
    <span class="command-menu-fab-icon" aria-hidden="true">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
        <path d="M15 6v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3" />
      </svg>
    </span>
    <span class="command-menu-fab-label">Command</span>
    <span class="kbd-hint" aria-hidden="true">${shortcut}</span>
  `;

  document.body.appendChild(btn);
  return btn;
}

export function initGlobalSearch() {

  document.addEventListener('pointerenter', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('[data-open-search], #hero-search-input')) {
      warmSearchIndex();
    }
  }, true);

  document.addEventListener('focusin', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('[data-open-search], #hero-search-input')) {
      warmSearchIndex();
    }
  });

  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(() => warmSearchIndex(), { timeout: 3500 });
  } else {
    window.setTimeout(warmSearchIndex, 2800);
  }

  document.addEventListener('click', (event) => {
    const trigger = event.target instanceof Element ? event.target.closest('[data-open-search]') : null;
    if (trigger) {
      openGlobalSearch('');
    }
  });

  document.addEventListener('keydown', (event) => {
    const isInput =
      document.activeElement &&
      ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);

    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (modalEl && modalEl.classList.contains('is-open')) {
        closeGlobalSearch();
      } else {
        openGlobalSearch('');
      }
    } else if (event.key === '/' && !isInput && !(modalEl && modalEl.classList.contains('is-open'))) {
      event.preventDefault();
      openGlobalSearch('');
    } else if (event.key === 'Escape' && modalEl && modalEl.classList.contains('is-open')) {
      closeGlobalSearch();
    }
  });
}
