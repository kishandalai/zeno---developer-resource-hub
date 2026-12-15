import {
  clearAllFavorites,
  exportFavoritesJson,
  getFavorites,
  importFavoritesJson,
  removeFavorite,
  restoreFavoriteAt,
  restoreFavoritesList,
  syncFavoriteUI,
  validateUploadFileBeforeRead,
} from './favorites.js';
import {
  deleteMySubmission,
  fetchFreshCaptchaChallenge,
  fetchMySubmissions,
  getAuthState,
  getInitialCaptchaSeed,
  importFavoritesUpload,
  submitResourceToServer,
  subscribeAuth,
} from './auth-client.js';
import {
  animateNumber,
  emitParticles,
  flashCopyMorph,
  initBackToTopButton,
  initElasticPageOverscroll,
  initMagneticButtons,
  initMouseSpotlight,
  initScrollProgressBar,
  initSlidingTabs,
  initWordRotators,
  syncSlidingTabBar,
} from './motion.js';
import {
  applySmoothReveal,
  bindFavoriteClicks,
  clearOfflineSnapshotNotice,
  copyText,
  createLoadingProgressBanner,
  escapeHtml,
  flashButtonError,
  generateLocalCaptchaChallenge,
  getSafeErrorMessage,
  initNetworkStatusMonitor,
  isSafeHttpsOrRelativeUrl,
  loadAllResources,
  loadColorsData,
  loadFontsData,
  loadIconsData,
  loadOpenSourceData,
  readStoredJson,
  removeStoredKey,
  renderCaptchaSvgMarkup,
  renderErrorState,
  renderResourceCardHtml,
  renderSkeletonCards,
  showOfflineSnapshotNotice,
  showToast,
  suggestSimilarTerms,
  syncCanonicalMeta,
  writeStoredJson,
} from './resources.js';
import { initExploreMegaMenu } from './nav-menu.js';
import { initAuthUI } from './auth-ui.js';
import { filterItemsByQuery, initGlobalSearch } from './search.js';
import { initTheme } from './theme.js';

function getReadableTextColor(bgHex) {
  const cleaned = String(bgHex || '').trim().replace(/^#/, '');
  const full = /^[0-9a-fA-F]{3}$/.test(cleaned)
    ? cleaned
        .split('')
        .map((c) => c + c)
        .join('')
    : /^[0-9a-fA-F]{6}$/.test(cleaned)
      ? cleaned
      : '';
  if (!full) return '#0E0F0C';
  const num = parseInt(full, 16);
  const linearize = (ch) => {
    const s = ch / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const lum =
    0.2126 * linearize((num >> 16) & 255) +
    0.7152 * linearize((num >> 8) & 255) +
    0.0722 * linearize(num & 255);
  return lum > 0.179 ? '#0E0F0C' : '#FFFFFF';
}

function normalizeRoutePage(rawPath) {
  const cleaned = String(rawPath || '')
    .split('#')[0]
    .split('?')[0]
    .replace(/\/+$/, '');
  const segment = !cleaned || cleaned === '/' ? 'index' : cleaned.split('/').pop() || 'index';
  const base = segment.replace(/\.html$/i, '').toLowerCase();
  return base || 'index';
}

function initNavigation() {
  const pageName = normalizeRoutePage(window.location.pathname);

  const exploreChildPages = new Set(['icons', 'fonts', 'colors', 'open-source']);

  document.querySelectorAll('.nav-link, .mobile-nav-link').forEach((link) => {
    const href = link.getAttribute('href') || '';
    const targetPage = normalizeRoutePage(href);
    const isExactMatch = targetPage === pageName;
    const isDesktopExploreParent =
      link.classList.contains('nav-link') &&
      targetPage === 'explore' &&
      exploreChildPages.has(pageName);

    if (isExactMatch || isDesktopExploreParent) {
      link.classList.add('is-active');
      if (isExactMatch) {
        link.setAttribute('aria-current', 'page');
      }
    }
  });

  const menuToggle = document.getElementById('mobile-menu-toggle');
  const mobileDrawer = document.getElementById('mobile-nav-drawer');
  if (menuToggle && mobileDrawer) {
    menuToggle.addEventListener('click', () => {
      const open = mobileDrawer.classList.toggle('is-open');
      menuToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && mobileDrawer.classList.contains('is-open')) {
        mobileDrawer.classList.remove('is-open');
        menuToggle.setAttribute('aria-expanded', 'false');
        menuToggle.focus();
      }
    });
  }
}

/* ==========================================================================
   Shared Helpers for Advanced Multi-Facet Filtering
   ========================================================================== */

function getTopTags(items, limit = 14) {
  const counts = new Map();
  items.forEach((item) => {
    (item.tags || []).forEach((tag) => {
      const clean = String(tag).trim().toLowerCase();
      if (!clean) return;
      counts.set(clean, (counts.get(clean) || 0) + 1);
    });
  });
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([tag, count]) => ({ tag, count }));
}

function getUniqueLicenses(items) {
  const set = new Set();
  items.forEach((item) => {
    const lic = String(item.license || '').trim();
    if (lic) set.add(lic);
  });
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

function getUniqueLanguages(items) {
  const set = new Set();
  items.forEach((item) => {
    const lang = String(item.language || '').trim();
    if (lang) set.add(lang);
  });
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

function matchesLanguage(itemLang, targetLang) {
  if (!targetLang || targetLang === 'all') return true;
  if (!itemLang) return false;
  const item = String(itemLang).trim().toLowerCase();
  const target = String(targetLang).trim().toLowerCase();
  if (item === target) return true;
  const tokens = item.split(/[\/,\s]+/).map((t) => t.trim().toLowerCase());
  if (tokens.includes(target)) return true;
  if (target === 'c++') return item === 'c++' || tokens.includes('c++');
  if (target === 'c') return item === 'c' || tokens.includes('c');
  return false;
}

function renderActiveFilterChips(container, chips, onClearAll) {
  if (!container) return;
  if (!chips.length) {
    container.classList.remove('has-chips');
    setTimeout(() => {
      if (!container.classList.contains('has-chips')) {
        container.hidden = true;
        container.innerHTML = '';
      }
    }, 240);
    return;
  }

  container.hidden = false;
  container.innerHTML = `
    <div class="active-filters-list">
      ${chips
        .map(
          (chip, idx) => `
          <button type="button" class="active-filter-chip" data-remove-chip="${idx}" aria-label="Remove ${escapeHtml(chip.label)} filter">
            <span>${escapeHtml(chip.label)}</span>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
          </button>
        `,
        )
        .join('')}
      <button type="button" class="inline-retry-link" data-clear-all-filters>Clear all</button>
    </div>
  `;

  requestAnimationFrame(() => {
    container.classList.add('has-chips');
  });

  container.querySelectorAll('[data-remove-chip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-remove-chip'));
      if (chips[idx] && typeof chips[idx].onRemove === 'function') {
        chips[idx].onRemove();
      }
    });
  });

  container.querySelector('[data-clear-all-filters]')?.addEventListener('click', onClearAll);
}

/* ==========================================================================
   Homepage Hydration & Quick Workbench Widget
   ========================================================================== */

const RECENT_BOOKMARK_SVG =
  '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>';

const RECENT_CHEVRON_SVG =
  '<svg class="recent-row-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

const RECENT_COPY_SVG =
  '<span class="copy-morph-icon" aria-hidden="true"><svg class="icon-copy" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg><svg class="icon-check" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg></span>';

function formatRecentDate(dateStr) {
  if (!dateStr) return 'Recent';
  const match = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(dateStr);
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  if (monthIndex < 0 || monthIndex > 11) return String(dateStr);
  return `${months[monthIndex]} ${year}`;
}

function renderRecentSkeletonRows(count = 4) {
  return Array.from({ length: count })
    .map(() => '<div class="recent-row-skeleton" aria-hidden="true"></div>')
    .join('');
}

function renderRecentFeedRowHtml(item, index) {
  const isOpen = index === 0;
  const panelId = `recent-panel-${index}`;
  const dateLabel = formatRecentDate(item.addedDate);
  const primaryLabel = item.category === 'Open Source' ? 'Repository' : 'Visit site';
  const tagsLine = (item.tags || []).slice(0, 4).map((tag) => escapeHtml(tag)).join(', ');
  const detailType = item.language || (item.subCategory && item.subCategory !== item.category ? item.subCategory : '');

  return `
    <article class="recent-row ${isOpen ? 'is-open' : ''}" data-recent-row>
      <h3 class="recent-row-heading">
        <button
          type="button"
          class="recent-row-trigger"
          data-recent-toggle
          aria-expanded="${isOpen ? 'true' : 'false'}"
          aria-controls="${panelId}"
        >
          <span class="recent-row-date tabular-nums">${escapeHtml(dateLabel)}</span>
          <span class="recent-row-title">${escapeHtml(item.name)}</span>
          <span class="recent-row-category">${escapeHtml(item.category)}</span>
          ${RECENT_CHEVRON_SVG}
        </button>
      </h3>
      <div class="recent-row-panel" id="${panelId}" aria-hidden="${isOpen ? 'false' : 'true'}">
        <div class="recent-row-panel-inner">
          <div class="recent-row-body">
            <p class="body-sm recent-row-desc">${escapeHtml(item.description)}</p>
            <div class="recent-row-meta">
              ${item.license ? `<span class="recent-meta-item"><span class="recent-meta-label">License</span> ${escapeHtml(item.license)}</span>` : ''}
              ${detailType ? `<span class="recent-meta-item"><span class="recent-meta-label">Focus</span> ${escapeHtml(detailType)}</span>` : ''}
              ${tagsLine ? `<span class="recent-meta-item"><span class="recent-meta-label">Tags</span> ${tagsLine}</span>` : ''}
            </div>
            <div class="recent-row-actions">
              <div class="recent-row-links">
                <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer" class="text-link">
                  ${primaryLabel}
                </a>
                ${
                  item.secondaryUrl
                    ? `<a href="${escapeHtml(item.secondaryUrl)}" target="_blank" rel="noopener noreferrer" class="text-link recent-secondary-link">
                        ${escapeHtml(item.secondaryLabel || 'Docs')}
                      </a>`
                    : ''
                }
              </div>
              <div class="recent-row-controls">
                <button
                  type="button"
                  class="expanding-pill-btn copy-morph-btn"
                  data-copy-resource-url="${escapeHtml(item.url)}"
                  aria-label="Copy ${escapeHtml(item.name)} URL"
                >
                  ${RECENT_COPY_SVG}
                  <span class="expanding-pill-label" data-copy-label>Copy URL</span>
                </button>
                <button
                  type="button"
                  class="fav-toggle-btn recent-row-fav"
                  data-fav-id="${escapeHtml(item.id)}"
                  aria-pressed="false"
                  aria-label="Save ${escapeHtml(item.name)} to favorites"
                  title="Save to favorites"
                >
                  ${RECENT_BOOKMARK_SVG}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </article>
  `;
}

function bindRecentAccordion(container) {
  if (!container || container.dataset.accordionBound === 'true') return;
  container.dataset.accordionBound = 'true';

  container.addEventListener('click', (event) => {
    const targetEl = event.target instanceof Element ? event.target : null;
    if (!targetEl) return;

    const trigger = targetEl.closest('[data-recent-toggle]');
    if (!trigger) return;

    const row = trigger.closest('[data-recent-row]');
    if (!row) return;

    const willOpen = !row.classList.contains('is-open');

    container.querySelectorAll('[data-recent-row].is-open').forEach((openRow) => {
      if (openRow === row) return;
      openRow.classList.remove('is-open');
      openRow.querySelector('[data-recent-toggle]')?.setAttribute('aria-expanded', 'false');
      openRow.querySelector('.recent-row-panel')?.setAttribute('aria-hidden', 'true');
    });

    row.classList.toggle('is-open', willOpen);
    trigger.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    row.querySelector('.recent-row-panel')?.setAttribute('aria-hidden', willOpen ? 'false' : 'true');
  });
}

function observeRecentRowsReveal(container) {
  if (!container) return;
  const rows = Array.from(container.querySelectorAll('[data-recent-row]'));
  if (!rows.length) return;

  if (container._revealObserver) {
    container._revealObserver.disconnect();
    container._revealObserver = null;
  }

  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (prefersReduced || typeof IntersectionObserver === 'undefined') {
    rows.forEach((row) => {
      row.classList.remove('is-reveal-pending');
      row.classList.add('is-revealed');
    });
    return;
  }

  rows.forEach((row, idx) => {
    row.style.setProperty('--row-delay', `${idx * 75}ms`);
    row.classList.remove('is-revealed');
    row.classList.add('is-reveal-pending');
  });

  const triggerCascade = () => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        rows.forEach((row) => {
          row.classList.add('is-revealed');
          row.classList.remove('is-reveal-pending');
        });
      });
    });
  };

  const observer = new IntersectionObserver(
    (entries) => {
      const visible = entries.some((entry) => entry.isIntersecting);
      if (!visible) return;
      observer.disconnect();
      container._revealObserver = null;
      triggerCascade();
    },
    {
      threshold: 0.08,
      rootMargin: '0px 0px -40px 0px',
    },
  );

  container._revealObserver = observer;
  observer.observe(container);
}

async function loadHomeDirectorySections(forceRefresh = false) {
  const featuredGrid = document.getElementById('home-featured-grid');
  const recentList = document.getElementById('home-recent-list');

  if (featuredGrid) clearOfflineSnapshotNotice(featuredGrid);
  if (forceRefresh) {
    if (featuredGrid) featuredGrid.innerHTML = renderSkeletonCards(3);
    if (recentList) recentList.innerHTML = renderRecentSkeletonRows(4);
  }

  const progressBanner = createLoadingProgressBanner(featuredGrid, {
    label: 'Loading curated directory',
    totalSteps: 4,
  });

  try {
    const all = await loadAllResources(forceRefresh, (info) => {
      progressBanner.update({
        ratio: info.ratio,
        stepLabel: info.stepLabel,
        detail: `${info.completed} / ${info.total}`,
      });
    });
    const [iconsData, fontsData, colorsData, osData] = await Promise.all([
      loadIconsData(false),
      loadFontsData(false),
      loadColorsData(false),
      loadOpenSourceData(false),
    ]);
    progressBanner.finish();

    const setAnimCount = (id, value) => {
      const el = document.getElementById(id);
      if (el) animateNumber(el, value, { duration: 540, from: 0 });
    };
    setAnimCount('count-icons-libs', iconsData.libraries.length);
    setAnimCount('count-icons-svgs', iconsData.icons.length);
    setAnimCount('count-fonts-families', fontsData.googleFonts.length);
    setAnimCount('count-fonts-guides', fontsData.resources.length);
    setAnimCount('count-colors-tools', 4);
    setAnimCount('count-colors-palettes', colorsData.palettes.length);
    setAnimCount('count-os-repos', osData.projects.length);

    const itemsById = new Map(all.map((item) => [item.id, item]));

    if (featuredGrid) {
      const featured = all.filter((item) => item.featured).slice(0, 6);
      featuredGrid.innerHTML = featured.map((item) => renderResourceCardHtml(item, 'card-white')).join('');
      applySmoothReveal(featuredGrid);
      bindFavoriteClicks(featuredGrid, itemsById);
      if (all.__zenoOfflineFallback) {
        showOfflineSnapshotNotice(featuredGrid, all.__zenoSavedAt, () => loadHomeDirectorySections(true));
        window.addEventListener('zeno:network-restored', () => loadHomeDirectorySections(true), { once: true });
      }
    }

    if (recentList) {
      const recent = [...all]
        .sort((a, b) => String(b.addedDate).localeCompare(String(a.addedDate)))
        .slice(0, 6);
      recentList.innerHTML = recent.map((item, idx) => renderRecentFeedRowHtml(item, idx)).join('');
      observeRecentRowsReveal(recentList);
      bindRecentAccordion(recentList);
      bindFavoriteClicks(recentList, itemsById);
    }

    syncFavoriteUI();
  } catch (err) {
    progressBanner.finish();
    const safeMsg = getSafeErrorMessage(err, 'Unable to reach the Zeno resource catalog.');
    renderErrorState(featuredGrid, {
      title: 'Unable to load curated resources',
      message: safeMsg,
      onRetry: () => loadHomeDirectorySections(true),
    });
    if (recentList) {
      renderErrorState(recentList, {
        title: 'Unable to load recent additions',
        message: safeMsg,
        onRetry: () => loadHomeDirectorySections(true),
      });
    }
  }
}

async function initHomePage() {
  initWordRotators();

  window.requestAnimationFrame(() => {
    import('./hero-dots.js')
      .then(({ initHeroDots }) => initHeroDots())
      .catch(() => {});
  });

  const heroForm = document.getElementById('hero-search-form');
  const heroInput = document.getElementById('hero-search-input');
  if (heroForm && heroInput) {
    heroForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const q = heroInput.value.trim();
      window.location.href = q ? `/explore.html?q=${encodeURIComponent(q)}` : '/explore.html';
    });
  }

  await loadHomeDirectorySections(false);
}

/* ==========================================================================
   Explore Page (Unified Multi-Facet Cross-Category Directory)
   ========================================================================== */

async function initExplorePage(forceRefresh = false) {
  const grid = document.getElementById('explore-grid');
  if (!grid) return;

  const searchInput = document.getElementById('explore-search-input');
  const clearSearchBtn = document.getElementById('explore-clear-search');
  const licenseSelect = document.getElementById('explore-license-select');
  const sortSelect = document.getElementById('explore-sort-select');
  const featuredToggle = document.getElementById('explore-featured-toggle');
  const filtersToggle = document.getElementById('explore-filters-toggle');
  const filtersPanel = document.getElementById('explore-filters-panel');
  const filtersBadge = document.getElementById('explore-filters-badge');
  const tagListEl = document.getElementById('explore-tag-filters');
  const tagSummaryHint = document.getElementById('explore-tag-summary-hint');
  const activeFiltersEl = document.getElementById('explore-active-filters');
  const countEl = document.getElementById('explore-results-count');

  const params = new URLSearchParams(window.location.search);
  const initialTags = (params.get('tags') || '')
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  const state = {
    all: [],
    query: params.get('q') || '',
    category: params.get('category') || 'all',
    license: params.get('license') || 'all',
    featuredOnly: params.get('featured') === '1',
    tags: new Set(initialTags),
    sort: params.get('sort') || 'featured',
  };

  if (searchInput) searchInput.value = state.query;
  if (sortSelect && ['featured', 'recent', 'name', 'name-desc'].includes(state.sort)) {
    sortSelect.value = state.sort;
  }
  if (featuredToggle) {
    featuredToggle.classList.toggle('is-active', state.featuredOnly);
    featuredToggle.setAttribute('aria-pressed', state.featuredOnly ? 'true' : 'false');
  }

  function syncUrl() {
    const next = new URLSearchParams();
    if (state.query.trim()) next.set('q', state.query.trim());
    if (state.category !== 'all') next.set('category', state.category);
    if (state.license !== 'all') next.set('license', state.license);
    if (state.featuredOnly) next.set('featured', '1');
    if (state.tags.size > 0) next.set('tags', Array.from(state.tags).join(','));
    if (state.sort !== 'featured') next.set('sort', state.sort);
    const qs = next.toString();
    const target = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, '', target);
  }

  function resetAllFilters() {
    state.query = '';
    state.category = 'all';
    state.license = 'all';
    state.featuredOnly = false;
    state.tags.clear();
    state.sort = 'featured';
    if (searchInput) searchInput.value = '';
    if (licenseSelect) licenseSelect.value = 'all';
    if (sortSelect) sortSelect.value = 'featured';
    if (featuredToggle) {
      featuredToggle.classList.remove('is-active');
      featuredToggle.setAttribute('aria-pressed', 'false');
    }
    syncTabs();
    syncTagButtons();
    render();
  }

  function setFiltersPanelOpen(open) {
    if (!filtersPanel || !filtersToggle) return;
    filtersPanel.classList.toggle('is-open', open);
    filtersToggle.classList.toggle('is-open', open);
    filtersToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      filtersPanel.hidden = false;
    } else {
      setTimeout(() => {
        if (!filtersPanel.classList.contains('is-open')) {
          filtersPanel.hidden = true;
        }
      }, 290);
    }
  }

  function syncFiltersBadge() {
    if (!filtersBadge) return;
    const secondaryCount =
      (state.license !== 'all' ? 1 : 0) + (state.featuredOnly ? 1 : 0) + state.tags.size;
    filtersBadge.textContent = String(secondaryCount);
    filtersBadge.setAttribute('data-count', String(secondaryCount));
  }

  function syncTabs() {
    document.querySelectorAll('[data-explore-cat]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-explore-cat') === state.category);
    });
    const bar = document.querySelector('[data-explore-cat]')?.closest('[data-sliding-tabs]');
    if (bar) syncSlidingTabBar(bar);
  }

  function syncTagButtons() {
    if (!tagListEl) return;
    tagListEl.querySelectorAll('[data-explore-tag]').forEach((btn) => {
      const tag = btn.getAttribute('data-explore-tag');
      const active = Boolean(tag && state.tags.has(tag));
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    if (tagSummaryHint) {
      tagSummaryHint.textContent =
        state.tags.size > 0 ? `${state.tags.size} selected` : 'Select multiple tags to narrow results';
    }
  }

  function render(animate = true) {
    syncUrl();

    let list = state.all;
    if (state.category !== 'all') {
      list = list.filter((item) => item.category === state.category);
    }
    if (state.license !== 'all') {
      list = list.filter((item) => item.license === state.license);
    }
    if (state.featuredOnly) {
      list = list.filter((item) => item.featured);
    }
    if (state.tags.size > 0) {
      const requiredTags = Array.from(state.tags);
      list = list.filter((item) => {
        const itemTags = new Set((item.tags || []).map((t) => String(t).toLowerCase()));
        return requiredTags.every((t) => itemTags.has(t));
      });
    }
    if (state.query.trim()) {
      list = filterItemsByQuery(list, state.query);
    }

    list = [...list].sort((a, b) => {
      if (state.sort === 'recent') return String(b.addedDate).localeCompare(String(a.addedDate));
      if (state.sort === 'name') return a.name.localeCompare(b.name);
      if (state.sort === 'name-desc') return b.name.localeCompare(a.name);
      return Number(b.featured) - Number(a.featured) || String(b.addedDate).localeCompare(String(a.addedDate));
    });

    if (clearSearchBtn) clearSearchBtn.hidden = state.query.trim().length === 0;
    syncFiltersBadge();
    if (countEl) {
      countEl.textContent = `Showing ${list.length} of ${state.all.length} resources`;
    }

    // Active filter chips
    const chips = [];
    if (state.query.trim()) {
      chips.push({
        label: `Search: "${state.query.trim()}"`,
        onRemove: () => {
          state.query = '';
          if (searchInput) searchInput.value = '';
          render();
        },
      });
    }
    if (state.category !== 'all') {
      chips.push({
        label: `Category: ${state.category}`,
        onRemove: () => {
          state.category = 'all';
          syncTabs();
          render();
        },
      });
    }
    if (state.license !== 'all') {
      chips.push({
        label: `License: ${state.license}`,
        onRemove: () => {
          state.license = 'all';
          if (licenseSelect) licenseSelect.value = 'all';
          render();
        },
      });
    }
    if (state.featuredOnly) {
      chips.push({
        label: 'Featured only',
        onRemove: () => {
          state.featuredOnly = false;
          if (featuredToggle) {
            featuredToggle.classList.remove('is-active');
            featuredToggle.setAttribute('aria-pressed', 'false');
          }
          render();
        },
      });
    }
    Array.from(state.tags).forEach((tag) => {
      chips.push({
        label: `#${tag}`,
        onRemove: () => {
          state.tags.delete(tag);
          syncTagButtons();
          render();
        },
      });
    });

    renderActiveFilterChips(activeFiltersEl, chips, resetAllFilters);

    if (list.length === 0) {
      const filterMatch = (item, { ignoreCat = false, ignoreLicense = false, ignoreFeatured = false, ignoreTags = false } = {}) => {
        if (!ignoreCat && state.category !== 'all' && item.category !== state.category) return false;
        if (!ignoreLicense && state.license !== 'all' && item.license !== state.license) return false;
        if (!ignoreFeatured && state.featuredOnly && !item.featured) return false;
        if (!ignoreTags && state.tags.size > 0) {
          const itemTags = new Set((item.tags || []).map((t) => String(t).toLowerCase()));
          for (const t of state.tags) {
            if (!itemTags.has(t)) return false;
          }
        }
        return true;
      };

      const countWithQueryRelax = (opts) => {
        const subset = state.all.filter((item) => filterMatch(item, opts));
        return state.query.trim() ? filterItemsByQuery(subset, state.query).length : subset.length;
      };

      const anyCatCount = state.category !== 'all' ? countWithQueryRelax({ ignoreCat: true }) : 0;
      const anyLicCount = state.license !== 'all' ? countWithQueryRelax({ ignoreLicense: true }) : 0;
      const anyFeaturedCount = state.featuredOnly ? countWithQueryRelax({ ignoreFeatured: true }) : 0;
      const anyTagsCount = state.tags.size > 0 ? countWithQueryRelax({ ignoreTags: true }) : 0;

      const candidateTerms = [
        ...state.all.map((i) => i.name),
        ...state.all.flatMap((i) => i.tags || []),
        'lucide',
        'inter',
        'tailwind',
        'contrast',
        'vite',
      ];
      let suggestedTerms = state.query.trim() ? suggestSimilarTerms(candidateTerms, state.query, 4) : [];
      if (!suggestedTerms.length) {
        suggestedTerms = ['lucide', 'inter', 'tailwind', 'contrast'].filter(
          (term) => term !== state.query.trim().toLowerCase(),
        );
      }

      const relaxButtons = [];
      if (anyCatCount > 0) {
        relaxButtons.push(
          `<button type="button" class="btn btn-secondary btn-sm" data-explore-relax="category">Search all categories (${anyCatCount})</button>`,
        );
      }
      if (anyLicCount > 0) {
        relaxButtons.push(
          `<button type="button" class="btn btn-secondary btn-sm" data-explore-relax="license">Any license (${anyLicCount})</button>`,
        );
      }
      if (anyFeaturedCount > 0) {
        relaxButtons.push(
          `<button type="button" class="btn btn-secondary btn-sm" data-explore-relax="featured">Include non-featured (${anyFeaturedCount})</button>`,
        );
      }
      if (anyTagsCount > 0) {
        relaxButtons.push(
          `<button type="button" class="btn btn-secondary btn-sm" data-explore-relax="tags">Drop tag filters (${anyTagsCount})</button>`,
        );
      }

      grid.innerHTML = `
        <div class="empty-state empty-state-rich reveal-item" style="grid-column: 1 / -1;">
          <h3 class="heading-card">No matching resources found</h3>
          <p class="body-sm">${
            state.query.trim()
              ? `Nothing matched "${escapeHtml(state.query.trim())}" here. Try a related topic or relax a filter:`
              : 'No entries matched your filters. Relax one below:'
          }</p>
          <div class="empty-suggestions-row">
            ${suggestedTerms
              .map(
                (term) =>
                  `<button type="button" class="suggestion-chip-btn" data-explore-suggest="${escapeHtml(term)}">${escapeHtml(term)}</button>`,
              )
              .join('')}
          </div>
          <div class="empty-actions-row">
            ${relaxButtons.join('')}
            <button type="button" class="btn btn-primary btn-sm" id="explore-reset-btn">Clear all filters</button>
          </div>
        </div>
      `;
      grid.querySelector('#explore-reset-btn')?.addEventListener('click', resetAllFilters);
      grid.querySelectorAll('[data-explore-suggest]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const term = btn.getAttribute('data-explore-suggest') || '';
          state.query = term;
          state.category = 'all';
          if (searchInput) searchInput.value = term;
          syncTabs();
          render(true);
        });
      });
      grid.querySelectorAll('[data-explore-relax]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const kind = btn.getAttribute('data-explore-relax');
          if (kind === 'category') {
            state.category = 'all';
            syncTabs();
          } else if (kind === 'license') {
            state.license = 'all';
            if (licenseSelect) licenseSelect.value = 'all';
          } else if (kind === 'featured') {
            state.featuredOnly = false;
            if (featuredToggle) {
              featuredToggle.classList.remove('is-active');
              featuredToggle.setAttribute('aria-pressed', 'false');
            }
          } else if (kind === 'tags') {
            state.tags.clear();
            syncTagButtons();
          }
          render(true);
        });
      });
      return;
    }

    grid.innerHTML = list.map((item) => renderResourceCardHtml(item, 'card-white')).join('');
    if (animate) applySmoothReveal(grid);
    syncFavoriteUI();
  }

  clearOfflineSnapshotNotice(grid);
  const progressBanner = createLoadingProgressBanner(grid, {
    label: 'Loading resource catalog',
    totalSteps: 4,
  });

  try {
    grid.innerHTML = renderSkeletonCards(6);
    state.all = await loadAllResources(forceRefresh, (info) => {
      progressBanner.update({
        ratio: info.ratio,
        stepLabel: info.stepLabel,
        detail: `${info.completed} / ${info.total}`,
      });
    });
    progressBanner.finish();

    if (state.all.__zenoOfflineFallback) {
      showOfflineSnapshotNotice(grid, state.all.__zenoSavedAt, () => initExplorePage(true));
      window.addEventListener('zeno:network-restored', () => initExplorePage(true), { once: true });
    }

    const itemsById = new Map(state.all.map((i) => [i.id, i]));
    bindFavoriteClicks(grid, itemsById);

    // Populate License dropdown dynamically
    if (licenseSelect) {
      const licenses = getUniqueLicenses(state.all);
      licenseSelect.innerHTML =
        '<option value="all">License: All</option>' +
        licenses.map((lic) => `<option value="${escapeHtml(lic)}">${escapeHtml(lic)}</option>`).join('');
      if (licenses.includes(state.license)) {
        licenseSelect.value = state.license;
      } else {
        state.license = 'all';
      }
      if (licenseSelect.dataset.bound !== 'true') {
        licenseSelect.dataset.bound = 'true';
        licenseSelect.addEventListener('change', () => {
          state.license = licenseSelect.value;
          render();
        });
      }
    }

    // Populate multi-select topic tag chips
    if (tagListEl) {
      const topTags = getTopTags(state.all, 14);
      tagListEl.innerHTML = topTags
        .map(
          ({ tag }) => `
          <button type="button" class="filter-tab filter-tab-compact ${state.tags.has(tag) ? 'is-active' : ''}" data-explore-tag="${escapeHtml(tag)}" aria-pressed="${state.tags.has(tag) ? 'true' : 'false'}">
            ${escapeHtml(tag)}
          </button>
        `,
        )
        .join('');

      if (state.license !== 'all' || state.featuredOnly || state.tags.size > 0) {
        setFiltersPanelOpen(true);
      }

      if (tagListEl.dataset.bound !== 'true') {
        tagListEl.dataset.bound = 'true';
        tagListEl.addEventListener('click', (event) => {
          const btn = event.target instanceof Element ? event.target.closest('[data-explore-tag]') : null;
          if (!btn) return;
          const tag = btn.getAttribute('data-explore-tag');
          if (!tag) return;
          if (state.tags.has(tag)) state.tags.delete(tag);
          else state.tags.add(tag);
          syncTagButtons();
          render();
        });
      }
    }

    document.querySelectorAll('[data-explore-cat]').forEach((btn) => {
      if (btn.dataset.bound === 'true') return;
      btn.dataset.bound = 'true';
      btn.addEventListener('click', () => {
        state.category = btn.getAttribute('data-explore-cat') || 'all';
        syncTabs();
        render();
      });
    });

    if (filtersToggle && filtersPanel && filtersToggle.dataset.bound !== 'true') {
      filtersToggle.dataset.bound = 'true';
      filtersToggle.addEventListener('click', () => {
        setFiltersPanelOpen(filtersPanel.hidden);
      });
    }

    if (featuredToggle && featuredToggle.dataset.bound !== 'true') {
      featuredToggle.dataset.bound = 'true';
      featuredToggle.addEventListener('click', () => {
        state.featuredOnly = !state.featuredOnly;
        featuredToggle.classList.toggle('is-active', state.featuredOnly);
        featuredToggle.setAttribute('aria-pressed', state.featuredOnly ? 'true' : 'false');
        render();
      });
    }

    if (searchInput && searchInput.dataset.bound !== 'true') {
      searchInput.dataset.bound = 'true';
      searchInput.addEventListener('input', () => {
        state.query = searchInput.value;
        render(false);
      });
    }

    if (clearSearchBtn && clearSearchBtn.dataset.bound !== 'true') {
      clearSearchBtn.dataset.bound = 'true';
      clearSearchBtn.addEventListener('click', () => {
        state.query = '';
        if (searchInput) {
          searchInput.value = '';
          searchInput.focus();
        }
        render();
      });
    }

    if (sortSelect && sortSelect.dataset.bound !== 'true') {
      sortSelect.dataset.bound = 'true';
      sortSelect.addEventListener('change', () => {
        state.sort = sortSelect.value;
        render();
      });
    }

    syncTabs();
    syncTagButtons();
    render();
  } catch (err) {
    progressBanner.finish();
    renderErrorState(grid, {
      title: 'Unable to load resource directory',
      message: getSafeErrorMessage(err, 'Unable to load directory data.'),
      onRetry: () => initExplorePage(true),
      secondaryHref: '/index.html',
      secondaryLabel: 'Back to Home',
    });
  }
}

/* ==========================================================================
   Open Source Directory Page (Multi-Facet Filtering + URL Sync)
   ========================================================================== */

async function initOpenSourcePage(forceRefresh = false) {
  const grid = document.getElementById('os-grid');
  if (!grid) return;

  const searchInput = document.getElementById('os-search-input');
  const langSelect = document.getElementById('os-lang-select');
  const licenseSelect = document.getElementById('os-license-select');
  const sortSelect = document.getElementById('os-sort-select');
  const filtersToggle = document.getElementById('os-filters-toggle');
  const filtersPanel = document.getElementById('os-filters-panel');
  const filtersBadge = document.getElementById('os-filters-badge');
  const tagListEl = document.getElementById('os-tag-filters');
  const tagSummaryHint = document.getElementById('os-tag-summary-hint');
  const activeFiltersEl = document.getElementById('os-active-filters');
  const countEl = document.getElementById('os-results-count');

  const params = new URLSearchParams(window.location.search);
  const initialTags = (params.get('tags') || '')
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  const state = {
    projects: [],
    query: params.get('q') || '',
    category: params.get('category') || 'all',
    language: params.get('lang') || 'all',
    license: params.get('license') || 'all',
    tags: new Set(initialTags),
    sort: params.get('sort') || 'featured',
  };

  if (searchInput) searchInput.value = state.query;
  if (langSelect) langSelect.value = state.language;
  if (sortSelect && ['featured', 'recent', 'name', 'name-desc'].includes(state.sort)) {
    sortSelect.value = state.sort;
  }

  function syncUrl() {
    const next = new URLSearchParams();
    if (state.query.trim()) next.set('q', state.query.trim());
    if (state.category !== 'all') next.set('category', state.category);
    if (state.language !== 'all') next.set('lang', state.language);
    if (state.license !== 'all') next.set('license', state.license);
    if (state.tags.size > 0) next.set('tags', Array.from(state.tags).join(','));
    if (state.sort !== 'featured') next.set('sort', state.sort);
    const qs = next.toString();
    const target = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, '', target);
  }

  function resetAllFilters() {
    state.query = '';
    state.category = 'all';
    state.language = 'all';
    state.license = 'all';
    state.tags.clear();
    state.sort = 'featured';
    if (searchInput) searchInput.value = '';
    if (langSelect) langSelect.value = 'all';
    if (licenseSelect) licenseSelect.value = 'all';
    if (sortSelect) sortSelect.value = 'featured';
    syncTabs();
    syncLangTabs();
    syncTagButtons();
    render();
  }

  function setFiltersPanelOpen(open) {
    if (!filtersPanel || !filtersToggle) return;
    filtersPanel.classList.toggle('is-open', open);
    filtersToggle.classList.toggle('is-open', open);
    filtersToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      filtersPanel.hidden = false;
    } else {
      setTimeout(() => {
        if (!filtersPanel.classList.contains('is-open')) {
          filtersPanel.hidden = true;
        }
      }, 290);
    }
  }

  function syncFiltersBadge() {
    if (!filtersBadge) return;
    const secondaryCount =
      (state.language !== 'all' ? 1 : 0) + (state.license !== 'all' ? 1 : 0) + state.tags.size;
    filtersBadge.textContent = String(secondaryCount);
    filtersBadge.setAttribute('data-count', String(secondaryCount));
  }

  function syncLangDisclosure() {
    const isGithub = state.category === 'GitHub projects';
    const disclosure = document.getElementById('os-lang-disclosure');
    if (!disclosure) return;

    const wasOpen = disclosure.classList.contains('is-open');
    disclosure.classList.toggle('is-open', isGithub);
    disclosure.setAttribute('aria-hidden', isGithub ? 'false' : 'true');

    if (isGithub) {
      const bar = document.getElementById('os-lang-bar');
      if (bar) {
        requestAnimationFrame(() => syncSlidingTabBar(bar, true));
        setTimeout(() => syncSlidingTabBar(bar, true), 100);
        setTimeout(() => syncSlidingTabBar(bar, true), 300);
      }
    } else if (wasOpen && state.language !== 'all') {
      state.language = 'all';
      if (langSelect) langSelect.value = 'all';
      syncLangTabs();
    }
  }

  function syncTabs() {
    document.querySelectorAll('[data-os-cat]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-os-cat') === state.category);
    });
    const bar = document.querySelector('[data-os-cat]')?.closest('[data-sliding-tabs]');
    if (bar) syncSlidingTabBar(bar);
    syncLangDisclosure();
  }

  function syncLangTabs() {
    document.querySelectorAll('[data-os-lang]').forEach((btn) => {
      const lang = btn.getAttribute('data-os-lang');
      const active = lang === state.language || (lang === 'all' && state.language === 'all');
      btn.classList.toggle('is-active', active);
    });
    const bar = document.getElementById('os-lang-bar') || document.querySelector('[data-os-lang]')?.closest('[data-sliding-tabs]');
    if (bar) syncSlidingTabBar(bar);
  }

  function syncTagButtons() {
    if (!tagListEl) return;
    tagListEl.querySelectorAll('[data-os-tag]').forEach((btn) => {
      const tag = btn.getAttribute('data-os-tag');
      const active = Boolean(tag && state.tags.has(tag));
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    if (tagSummaryHint) {
      tagSummaryHint.textContent = state.tags.size > 0 ? `${state.tags.size} selected` : 'Combine multiple tags';
    }
  }

  function render(animate = true) {
    syncUrl();

    let list = state.projects.filter((p) => {
      if (state.category !== 'all' && p.category !== state.category) return false;
      if (state.language !== 'all' && !matchesLanguage(p.language, state.language)) return false;
      if (state.license !== 'all' && p.license !== state.license) return false;
      if (state.tags.size > 0) {
        const pTags = new Set((p.tags || []).map((t) => String(t).toLowerCase()));
        for (const reqTag of state.tags) {
          if (!pTags.has(reqTag)) return false;
        }
      }
      return true;
    });

    if (state.query.trim()) {
      list = filterItemsByQuery(list, state.query);
    }

    list = [...list].sort((a, b) => {
      if (state.sort === 'recent') return String(b.addedDate).localeCompare(String(a.addedDate));
      if (state.sort === 'name') return a.name.localeCompare(b.name);
      if (state.sort === 'name-desc') return b.name.localeCompare(a.name);
      return Number(b.featured) - Number(a.featured) || a.name.localeCompare(b.name);
    });

    syncFiltersBadge();
    if (countEl) {
      countEl.textContent = `Showing ${list.length} of ${state.projects.length} open-source projects`;
    }

    const chips = [];
    if (state.query.trim()) {
      chips.push({
        label: `Search: "${state.query.trim()}"`,
        onRemove: () => {
          state.query = '';
          if (searchInput) searchInput.value = '';
          render();
        },
      });
    }
    if (state.category !== 'all') {
      chips.push({
        label: `Category: ${state.category}`,
        onRemove: () => {
          state.category = 'all';
          syncTabs();
          render();
        },
      });
    }
    if (state.language !== 'all') {
      chips.push({
        label: `Language: ${state.language}`,
        onRemove: () => {
          state.language = 'all';
          if (langSelect) langSelect.value = 'all';
          syncLangTabs();
          render();
        },
      });
    }
    if (state.license !== 'all') {
      chips.push({
        label: `License: ${state.license}`,
        onRemove: () => {
          state.license = 'all';
          if (licenseSelect) licenseSelect.value = 'all';
          render();
        },
      });
    }
    Array.from(state.tags).forEach((tag) => {
      chips.push({
        label: `#${tag}`,
        onRemove: () => {
          state.tags.delete(tag);
          syncTagButtons();
          render();
        },
      });
    });

    renderActiveFilterChips(activeFiltersEl, chips, resetAllFilters);

    if (list.length === 0) {
      const matchProj = (p, { ignoreCat = false, ignoreLang = false, ignoreLicense = false, ignoreTags = false } = {}) => {
        if (!ignoreCat && state.category !== 'all' && p.category !== state.category) return false;
        if (!ignoreLang && state.language !== 'all' && !matchesLanguage(p.language, state.language)) return false;
        if (!ignoreLicense && state.license !== 'all' && p.license !== state.license) return false;
        if (!ignoreTags && state.tags.size > 0) {
          const pTags = new Set((p.tags || []).map((t) => String(t).toLowerCase()));
          for (const reqTag of state.tags) {
            if (!pTags.has(reqTag)) return false;
          }
        }
        return true;
      };

      const countRelaxed = (opts) => {
        const subset = state.projects.filter((p) => matchProj(p, opts));
        return state.query.trim() ? filterItemsByQuery(subset, state.query).length : subset.length;
      };

      const anyLangCount = state.language !== 'all' ? countRelaxed({ ignoreLang: true }) : 0;
      const anyCatCount = state.category !== 'all' ? countRelaxed({ ignoreCat: true }) : 0;
      const anyLicCount = state.license !== 'all' ? countRelaxed({ ignoreLicense: true }) : 0;
      const anyTagsCount = state.tags.size > 0 ? countRelaxed({ ignoreTags: true }) : 0;

      const termPool = [
        ...state.projects.map((p) => p.name),
        ...state.projects.flatMap((p) => p.tags || []),
        'typescript',
        'vite',
        'cli',
        'ui',
      ];
      let suggestedTerms = state.query.trim() ? suggestSimilarTerms(termPool, state.query, 4) : [];
      if (!suggestedTerms.length) {
        suggestedTerms = ['typescript', 'vite', 'ui', 'cli'].filter(
          (term) => term !== state.query.trim().toLowerCase(),
        );
      }

      const relaxButtons = [];
      if (anyLangCount > 0) {
        relaxButtons.push(
          `<button type="button" class="btn btn-secondary btn-sm" data-os-relax="language">Any language (${anyLangCount})</button>`,
        );
      }
      if (anyCatCount > 0) {
        relaxButtons.push(
          `<button type="button" class="btn btn-secondary btn-sm" data-os-relax="category">Any category (${anyCatCount})</button>`,
        );
      }
      if (anyLicCount > 0) {
        relaxButtons.push(
          `<button type="button" class="btn btn-secondary btn-sm" data-os-relax="license">Any license (${anyLicCount})</button>`,
        );
      }
      if (anyTagsCount > 0) {
        relaxButtons.push(
          `<button type="button" class="btn btn-secondary btn-sm" data-os-relax="tags">Drop tags (${anyTagsCount})</button>`,
        );
      }

      grid.innerHTML = `
        <div class="empty-state empty-state-rich reveal-item" style="grid-column: 1 / -1;">
          <h3 class="heading-card">No matching open-source projects</h3>
          <p class="body-sm">${
            state.query.trim()
              ? `Nothing matched "${escapeHtml(state.query.trim())}" here. Try a related project or relax a filter:`
              : 'No repositories matched your filters. Relax one below:'
          }</p>
          <div class="empty-suggestions-row">
            ${suggestedTerms
              .map(
                (term) =>
                  `<button type="button" class="suggestion-chip-btn" data-os-suggest="${escapeHtml(term)}">${escapeHtml(term)}</button>`,
              )
              .join('')}
          </div>
          <div class="empty-actions-row">
            ${relaxButtons.join('')}
            <button type="button" class="btn btn-primary btn-sm" id="os-reset-btn">Reset filters</button>
          </div>
        </div>
      `;
      grid.querySelector('#os-reset-btn')?.addEventListener('click', resetAllFilters);
      grid.querySelectorAll('[data-os-suggest]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const term = btn.getAttribute('data-os-suggest') || '';
          state.query = term;
          state.category = 'all';
          if (searchInput) searchInput.value = term;
          syncTabs();
          render(true);
        });
      });
      grid.querySelectorAll('[data-os-relax]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const kind = btn.getAttribute('data-os-relax');
          if (kind === 'language') {
            state.language = 'all';
            if (langSelect) langSelect.value = 'all';
            syncLangTabs();
          } else if (kind === 'category') {
            state.category = 'all';
            syncTabs();
          } else if (kind === 'license') {
            state.license = 'all';
            if (licenseSelect) licenseSelect.value = 'all';
          } else if (kind === 'tags') {
            state.tags.clear();
            syncTagButtons();
          }
          render(true);
        });
      });
      return;
    }

    grid.innerHTML = list
      .map((proj) =>
        renderResourceCardHtml(
          {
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
            tags: proj.tags,
            addedDate: proj.addedDate,
          },
          'card-white',
        ),
      )
      .join('');
    if (animate) applySmoothReveal(grid);
    syncFavoriteUI();
  }

  let data = null;
  let hydratedFromSnapshot = false;
  clearOfflineSnapshotNotice(grid);
  const progressBanner = createLoadingProgressBanner(grid, {
    label: 'Loading open-source catalog',
    cacheKey: 'openSource',
    onUseCache: (snapshot) => {
      if (!snapshot?.data || hydratedFromSnapshot) return;
      hydratedFromSnapshot = true;
      data = {
        ...snapshot.data,
        __zenoOfflineFallback: true,
        __zenoSavedAt: snapshot.savedAt,
      };
      state.projects = data.projects || [];
      progressBanner.finish();
      showOfflineSnapshotNotice(grid, snapshot.savedAt, () => initOpenSourcePage(true));
      render(true);
    },
  });

  try {
    grid.innerHTML = renderSkeletonCards(6);
    const liveData = await loadOpenSourceData(forceRefresh, ({ ratio, loaded, total }) => {
      progressBanner.update({
        ratio: typeof ratio === 'number' ? ratio : 0.55,
        detail: total > 0 ? `${Math.round((ratio || 0) * 100)}%` : `${Math.max(1, Math.round(loaded / 1024))} KB`,
      });
    });
    if (!hydratedFromSnapshot || !liveData.__zenoOfflineFallback) {
      data = liveData;
    }
    progressBanner.finish();
    if (!data.__zenoOfflineFallback) {
      clearOfflineSnapshotNotice(grid);
    } else {
      showOfflineSnapshotNotice(grid, data.__zenoSavedAt, () => initOpenSourcePage(true));
      window.addEventListener('zeno:network-restored', () => initOpenSourcePage(true), { once: true });
    }
    state.projects = data.projects || [];

    const itemsById = new Map();
    state.projects.forEach((proj) => {
      itemsById.set(proj.id, {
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
        tags: proj.tags,
      });
    });

    bindFavoriteClicks(grid, itemsById);

    if (licenseSelect) {
      const licenses = getUniqueLicenses(state.projects);
      licenseSelect.innerHTML =
        '<option value="all">License: All</option>' +
        licenses.map((lic) => `<option value="${escapeHtml(lic)}">${escapeHtml(lic)}</option>`).join('');
      if (licenses.includes(state.license)) {
        licenseSelect.value = state.license;
      } else {
        state.license = 'all';
      }
      if (licenseSelect.dataset.bound !== 'true') {
        licenseSelect.dataset.bound = 'true';
        licenseSelect.addEventListener('change', () => {
          state.license = licenseSelect.value;
          render();
        });
      }
    }

    if (tagListEl) {
      const topTags = getTopTags(state.projects, 12);
      tagListEl.innerHTML = topTags
        .map(
          ({ tag }) => `
          <button type="button" class="filter-tab filter-tab-compact ${state.tags.has(tag) ? 'is-active' : ''}" data-os-tag="${escapeHtml(tag)}" aria-pressed="${state.tags.has(tag) ? 'true' : 'false'}">
            ${escapeHtml(tag)}
          </button>
        `,
        )
        .join('');

      if (state.language !== 'all' || state.license !== 'all' || state.tags.size > 0) {
        setFiltersPanelOpen(true);
      }

      if (tagListEl.dataset.bound !== 'true') {
        tagListEl.dataset.bound = 'true';
        tagListEl.addEventListener('click', (event) => {
          const btn = event.target instanceof Element ? event.target.closest('[data-os-tag]') : null;
          if (!btn) return;
          const tag = btn.getAttribute('data-os-tag');
          if (!tag) return;
          if (state.tags.has(tag)) state.tags.delete(tag);
          else state.tags.add(tag);
          syncTagButtons();
          render();
        });
      }
    }

    if (filtersToggle && filtersPanel && filtersToggle.dataset.bound !== 'true') {
      filtersToggle.dataset.bound = 'true';
      filtersToggle.addEventListener('click', () => {
        setFiltersPanelOpen(filtersPanel.hidden);
      });
    }

    if (langSelect) {
      const languages = getUniqueLanguages(state.projects);
      langSelect.innerHTML =
        '<option value="all">Language: All</option>' +
        languages.map((lang) => `<option value="${escapeHtml(lang)}">${escapeHtml(lang)}</option>`).join('');
      if (languages.some((l) => l.toLowerCase() === state.language.toLowerCase())) {
        const found = languages.find((l) => l.toLowerCase() === state.language.toLowerCase());
        state.language = found;
        langSelect.value = found;
      } else {
        state.language = 'all';
        langSelect.value = 'all';
      }
      if (langSelect.dataset.bound !== 'true') {
        langSelect.dataset.bound = 'true';
        langSelect.addEventListener('change', () => {
          state.language = langSelect.value;
          syncLangTabs();
          render();
        });
      }
    }

    document.querySelectorAll('[data-os-cat]').forEach((btn) => {
      if (btn.dataset.bound === 'true') return;
      btn.dataset.bound = 'true';
      btn.addEventListener('click', () => {
        state.category = btn.getAttribute('data-os-cat') || 'all';
        syncTabs();
        render();
      });
    });

    document.querySelectorAll('[data-os-lang]').forEach((btn) => {
      if (btn.dataset.bound === 'true') return;
      btn.dataset.bound = 'true';
      btn.addEventListener('click', () => {
        state.language = btn.getAttribute('data-os-lang') || 'all';
        if (langSelect) langSelect.value = state.language;
        syncLangTabs();
        render();
      });
    });

    if (searchInput && searchInput.dataset.bound !== 'true') {
      searchInput.dataset.bound = 'true';
      searchInput.addEventListener('input', () => {
        state.query = searchInput.value;
        render(false);
      });
    }

    if (sortSelect && sortSelect.dataset.bound !== 'true') {
      sortSelect.dataset.bound = 'true';
      sortSelect.addEventListener('change', () => {
        state.sort = sortSelect.value;
        render();
      });
    }

    syncTabs();
    syncLangTabs();
    syncTagButtons();
    render();
  } catch (err) {
    progressBanner.finish();
    renderErrorState(grid, {
      title: 'Unable to load open-source directory',
      message: getSafeErrorMessage(err, 'Unable to load projects.'),
      onRetry: () => initOpenSourcePage(true),
      secondaryHref: '/explore.html',
      secondaryLabel: 'Explore all resources',
    });
  }
}

/* ==========================================================================
   Favorites Page (LocalStorage Persistence, Search, Validated Import & Swipe)
   ========================================================================== */

function initFavoritesPage() {
  const grid = document.getElementById('favorites-grid');
  if (!grid) return;

  const countEl = document.getElementById('favorites-count-summary');
  const importBtn = document.getElementById('favorites-import-btn');
  const importInput = document.getElementById('favorites-import-input');
  const importFeedback = document.getElementById('favorites-import-feedback');
  const exportBtn = document.getElementById('favorites-export-btn');
  const clearBtn = document.getElementById('favorites-clear-btn');
  const searchInput = document.getElementById('favorites-search-input');
  const confirmBar = document.getElementById('favorites-clear-confirm');
  const confirmYes = document.getElementById('favorites-clear-yes');
  const confirmNo = document.getElementById('favorites-clear-no');

  let activeCat = 'all';
  let searchQuery = '';

  function showImportFeedback(message, isError = false) {
    if (!importFeedback) return;
    importFeedback.hidden = false;
    importFeedback.setAttribute('role', isError ? 'alert' : 'status');
    importFeedback.className = `form-alert ${isError ? 'is-error' : 'is-success'}`;
    const iconSvg = isError
      ? '<svg class="form-alert-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>'
      : '<svg class="form-alert-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
    importFeedback.innerHTML = `${iconSvg}<span>${escapeHtml(message)}</span>`;
  }

  function performOptimisticRemove(id, wrapEl = null) {
    const runDelete = () => {
      const result = removeFavorite(id);
      if (!result) return;
      render(false);
      showToast(`Removed "${result.removed.name}"`, {
        actionLabel: 'Undo',
        onAction: () => {
          restoreFavoriteAt(result.removed, result.index);
          render(true);
          showToast(`Restored "${result.removed.name}"`);
        },
      });
    };

    if (wrapEl) {
      wrapEl.classList.add('is-removing');
      window.setTimeout(runDelete, 190);
    } else {
      runDelete();
    }
  }

  function bindSwipeGestures() {
    grid.querySelectorAll('.swipe-card-wrap').forEach((wrap) => {
      const surface = wrap.querySelector('.swipe-card-surface');
      const id = wrap.getAttribute('data-swipe-id');
      if (!surface || !id) return;

      let startX = 0;
      let startY = 0;
      let currentX = 0;
      let tracking = false;
      let horizontalLocked = false;

      surface.addEventListener(
        'touchstart',
        (e) => {
          if (e.touches.length !== 1) return;
          startX = e.touches[0].clientX;
          startY = e.touches[0].clientY;
          currentX = 0;
          tracking = true;
          horizontalLocked = false;
        },
        { passive: true },
      );

      surface.addEventListener(
        'touchmove',
        (e) => {
          if (!tracking || e.touches.length !== 1) return;
          const dx = e.touches[0].clientX - startX;
          const dy = e.touches[0].clientY - startY;

          if (!horizontalLocked) {
            if (Math.abs(dy) > Math.abs(dx) + 6) {
              tracking = false;
              return;
            }
            if (dx < -10 && Math.abs(dx) > Math.abs(dy) + 6) {
              horizontalLocked = true;
              surface.classList.add('is-dragging');
            }
          }

          if (horizontalLocked) {
            currentX = Math.max(-160, Math.min(0, dx));
            surface.style.transform = `translate3d(${currentX}px, 0, 0)`;
          }
        },
        { passive: true },
      );

      const finishSwipe = () => {
        if (!tracking) return;
        tracking = false;
        surface.classList.remove('is-dragging');
        if (horizontalLocked && currentX <= -96) {
          surface.style.transform = 'translate3d(-100%, 0, 0)';
          performOptimisticRemove(id, wrap);
        } else {
          surface.style.transform = 'translate3d(0, 0, 0)';
        }
      };

      surface.addEventListener('touchend', finishSwipe, { passive: true });
      surface.addEventListener('touchcancel', finishSwipe, { passive: true });
    });
  }

  function render(animate = true) {
    const allFavs = getFavorites();
    let filtered = activeCat === 'all' ? allFavs : allFavs.filter((f) => f.category === activeCat);
    if (searchQuery.trim()) {
      filtered = filterItemsByQuery(filtered, searchQuery);
    }

    if (countEl) {
      countEl.textContent = `${allFavs.length} saved ${allFavs.length === 1 ? 'resource' : 'resources'} stored locally in this browser`;
    }

    if (exportBtn) exportBtn.disabled = allFavs.length === 0;
    if (clearBtn) clearBtn.disabled = allFavs.length === 0;

    if (allFavs.length === 0) {
      grid.innerHTML = `
        <div class="empty-state reveal-item" style="grid-column: 1 / -1;">
          <h3 class="display-xs">No saved resources yet</h3>
          <p class="body-md" style="max-width: 48ch;">
            Bookmark icon libraries, Google Fonts, color palettes, or open-source repositories anywhere on Zeno. They are saved automatically in your browser.
          </p>
          <div style="display:flex; flex-wrap:wrap; gap:var(--space-sm); justify-content:center; margin-top:var(--space-sm);">
            <a href="/explore.html" class="btn btn-primary">Explore resources</a>
            <a href="/colors.html" class="btn btn-tertiary">Open color tools</a>
          </div>
        </div>
      `;
      return;
    }

    if (filtered.length === 0) {
      const anyCatMatches =
        activeCat !== 'all' && searchQuery.trim()
          ? filterItemsByQuery(allFavs, searchQuery).length
          : allFavs.length;
      const savedPool = [...allFavs.map((f) => f.name), ...allFavs.flatMap((f) => f.tags || [])];
      const closestSaved = searchQuery.trim()
        ? suggestSimilarTerms(savedPool, searchQuery, 4)
        : allFavs.slice(0, 4).map((f) => f.name);

      grid.innerHTML = `
        <div class="empty-state empty-state-rich reveal-item" style="grid-column: 1 / -1;">
          <h3 class="heading-card">No matching saved resources</h3>
          <p class="body-sm">${
            activeCat !== 'all' && anyCatMatches > 0
              ? `Found ${anyCatMatches} saved ${anyCatMatches === 1 ? 'item' : 'items'} in other categories.`
              : 'Try one of your saved titles below or explore the full Zeno catalog:'
          }</p>
          ${
            closestSaved.length
              ? `<div class="empty-suggestions-row">
                  ${closestSaved
                    .map(
                      (term) =>
                        `<button type="button" class="suggestion-chip-btn" data-fav-suggest="${escapeHtml(term)}">${escapeHtml(term)}</button>`,
                    )
                    .join('')}
                </div>`
              : ''
          }
          <div class="empty-actions-row">
            ${
              activeCat !== 'all' && anyCatMatches > 0
                ? `<button type="button" class="btn btn-primary btn-sm" id="fav-all-cats-btn">Search all saved (${anyCatMatches})</button>`
                : ''
            }
            <button type="button" class="btn btn-secondary btn-sm" id="fav-show-all-btn">Show all saved items (${allFavs.length})</button>
            <a href="/explore.html" class="btn btn-tertiary btn-sm">Explore directory</a>
          </div>
        </div>
      `;
      grid.querySelector('#fav-all-cats-btn')?.addEventListener('click', () => {
        activeCat = 'all';
        syncTabs();
        render(true);
      });
      grid.querySelector('#fav-show-all-btn')?.addEventListener('click', () => {
        activeCat = 'all';
        searchQuery = '';
        if (searchInput) searchInput.value = '';
        syncTabs();
        render(true);
      });
      grid.querySelectorAll('[data-fav-suggest]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const term = btn.getAttribute('data-fav-suggest') || '';
          activeCat = 'all';
          searchQuery = term;
          if (searchInput) searchInput.value = term;
          syncTabs();
          render(true);
        });
      });
      return;
    }

    grid.innerHTML = filtered
      .map((item) => {
        const safeUrl = isSafeHttpsOrRelativeUrl(item.url, { allowRelative: true, requireHttps: true }) ? item.url : '#';
        const isExternal = /^https:\/\//i.test(safeUrl);
        const paletteStrip =
          item.colors && item.colors.length
            ? `<div class="mini-palette-strip" style="height:44px;">
                ${item.colors
                  .map(
                    (hex) =>
                      `<button type="button" class="mini-palette-swatch" data-copy-hex="${escapeHtml(hex)}" style="background:${escapeHtml(hex)}; color:${getReadableTextColor(hex)};" title="Copy ${escapeHtml(hex)}"></button>`,
                  )
                  .join('')}
              </div>`
            : '';

        return `
          <div class="swipe-card-wrap" data-swipe-id="${escapeHtml(item.id)}">
            <div class="swipe-delete-bg" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
              <span>Remove</span>
            </div>
            <article class="card card-white resource-card swipe-card-surface">
              <div class="field-group" style="gap: var(--space-sm);">
                <h3 class="heading-card">${escapeHtml(item.name)}</h3>
                <div class="resource-meta-line">
                  <span>${escapeHtml(item.category)}</span>
                  ${item.license ? `<span>${escapeHtml(item.license)}</span>` : ''}
                </div>
                <p class="body-sm">${escapeHtml(item.description)}</p>
                ${paletteStrip}
              </div>
              <div class="resource-card-actions">
                <a href="${escapeHtml(safeUrl)}" ${isExternal ? 'target="_blank" rel="noopener noreferrer"' : ''} class="text-link">
                  ${isExternal ? 'Open website' : 'Open tool'}
                </a>
                <button type="button" class="btn btn-ghost btn-sm" data-remove-fav="${escapeHtml(item.id)}" style="color: var(--color-negative);">
                  Remove
                </button>
              </div>
            </article>
          </div>
        `;
      })
      .join('');

    if (animate) {
      applySmoothReveal(grid, '.swipe-card-wrap');
    }
    bindSwipeGestures();
  }

  function syncTabs() {
    document.querySelectorAll('[data-fav-cat]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-fav-cat') === activeCat);
    });
    const bar = document.querySelector('[data-fav-cat]')?.closest('[data-sliding-tabs]');
    if (bar) syncSlidingTabBar(bar);
  }

  grid.addEventListener('click', (event) => {
    const copyEl = event.target instanceof Element ? event.target.closest('[data-copy-hex]') : null;
    if (copyEl) {
      const hex = copyEl.getAttribute('data-copy-hex');
      if (hex) copyText(hex, `Copied ${hex}`);
      return;
    }
    const removeBtn = event.target instanceof Element ? event.target.closest('[data-remove-fav]') : null;
    if (removeBtn) {
      const id = removeBtn.getAttribute('data-remove-fav');
      const wrap = removeBtn.closest('.swipe-card-wrap');
      if (id) {
        performOptimisticRemove(id, wrap);
      }
    }
  });

  document.querySelectorAll('[data-fav-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeCat = btn.getAttribute('data-fav-cat') || 'all';
      syncTabs();
      render(true);
    });
  });

  searchInput?.addEventListener('input', () => {
    searchQuery = searchInput.value;
    render(false);
  });

  importBtn?.addEventListener('click', () => {
    importInput?.click();
  });

  importInput?.addEventListener('change', async () => {
    const file = importInput.files?.[0];
    importInput.value = '';
    if (!file) return;

    try {
      const checked = await validateUploadFileBeforeRead(file);
      if (!checked.ok) {
        showImportFeedback(checked.error, true);
        flashButtonError(importBtn, 'Import failed — try again', { resetMs: 2800 });
        return;
      }

      const authState = getAuthState();
      if (authState.status === 'authenticated' && authState.serverConfigured) {
        const uploadRes = await importFavoritesUpload(file);
        if (!uploadRes.ok) {
          showImportFeedback(uploadRes.error || 'Unable to verify and import the uploaded JSON file.', true);
          flashButtonError(importBtn, 'Import failed — try again', { resetMs: 2800 });
          return;
        }
        showImportFeedback(`Verified & imported ${uploadRes.importedCount} ${uploadRes.importedCount === 1 ? 'resource' : 'resources'} to your cloud library.`, false);
        render(true);
        showToast(`Imported ${uploadRes.importedCount} saved ${uploadRes.importedCount === 1 ? 'item' : 'items'}`);
        return;
      }

      const result = importFavoritesJson(checked.text);
      if (!result.ok) {
        showImportFeedback(result.error, true);
        flashButtonError(importBtn, 'Import failed — try again', { resetMs: 2800 });
        return;
      }
      const skipNote = result.skippedCount > 0 ? ` (${result.skippedCount} duplicate or skipped)` : '';
      showImportFeedback(`Imported ${result.importedCount} ${result.importedCount === 1 ? 'resource' : 'resources'}${skipNote}.`, false);
      render(true);
      showToast(`Imported ${result.importedCount} saved ${result.importedCount === 1 ? 'item' : 'items'}`);
    } catch {
      showImportFeedback('Unable to read the selected file. Please try again.', true);
      flashButtonError(importBtn, 'Import failed — try again', { resetMs: 2800 });
    }
  });

  exportBtn?.addEventListener('click', () => {
    if (getFavorites().length === 0) {
      showToast('No saved favorites to export yet', { type: 'error' });
      return;
    }
    exportFavoritesJson();
    showToast('Exported zeno-favorites.json', { type: 'success' });
  });

  const hideConfirm = () => {
    if (confirmBar) {
      confirmBar.classList.remove('is-open');
      setTimeout(() => {
        if (!confirmBar.classList.contains('is-open')) confirmBar.hidden = true;
      }, 290);
    }
  };

  clearBtn?.addEventListener('click', () => {
    if (confirmBar) {
      confirmBar.hidden = false;
      requestAnimationFrame(() => confirmBar.classList.add('is-open'));
    }
  });

  confirmNo?.addEventListener('click', hideConfirm);

  confirmYes?.addEventListener('click', () => {
    const backup = clearAllFavorites();
    hideConfirm();
    render(true);
    showToast('Cleared all saved favorites', {
      actionLabel: 'Undo',
      onAction: () => {
        restoreFavoritesList(backup);
        render(true);
        showToast('Restored saved favorites');
      },
    });
  });

  window.addEventListener('zeno:favorites-changed', () => render(false));
  render(true);
}

/* ==========================================================================
   About Page — Auto-Saved Resource Submission Form with Smart Validation
   ========================================================================== */

const SUBMIT_DRAFT_KEY = 'zeno-submit-draft-v1';

function initAboutPage() {
  const form = document.getElementById('submit-resource-form');
  if (!form) return;

  const nameInput = document.getElementById('sub-name');
  const categorySelect = document.getElementById('sub-category');
  const licenseInput = document.getElementById('sub-license');
  const urlInput = document.getElementById('sub-url');
  const tagsInput = document.getElementById('sub-tags');
  const descInput = document.getElementById('sub-desc');
  const descCount = document.getElementById('sub-desc-count');
  const draftStatus = document.getElementById('submit-draft-status');
  const clearDraftBtn = document.getElementById('submit-clear-draft-btn');
  const outputWrap = document.getElementById('submission-output-wrap');
  const outputCode = document.getElementById('submission-json-code');
  const copyBtn = document.getElementById('copy-submission-btn');
  const errorBanner = document.getElementById('submission-error-banner');
  const successBanner = document.getElementById('submission-success-banner');
  const copyTemplateBtn = document.getElementById('copy-correction-template-btn');
  const progressBar = document.getElementById('submit-progress-bar');
  const progressFill = document.getElementById('submit-progress-fill');
  const progressLabel = document.getElementById('submit-progress-label');
  const submitBtn = document.getElementById('submit-resource-btn') || form.querySelector('button[type="submit"]');
  const successTitleEl = document.getElementById('submission-success-title');
  const successTextEl = document.getElementById('submission-success-text');
  const checkBadgeEl = document.getElementById('submission-check-badge');
  const submitAnotherBtn = document.getElementById('submit-another-btn');
  const jumpMySubsBtn = document.getElementById('jump-my-submissions-btn');
  const hpInput = document.getElementById('sub-website');
  const captchaSvgEl = document.getElementById('submit-captcha-svg');
  const captchaAnswerInput = document.getElementById('sub-captcha-answer');
  const captchaRefreshBtn = document.getElementById('submit-captcha-refresh');
  const mySubsWrap = document.getElementById('my-submissions-wrap');
  const mySubsList = document.getElementById('my-submissions-list');
  const mySubsCount = document.getElementById('my-submissions-count');

  let captchaChallenge = getInitialCaptchaSeed() || generateLocalCaptchaChallenge();

  function renderAboutCaptcha() {
    if (captchaSvgEl && captchaChallenge?.prompt) {
      captchaSvgEl.innerHTML = renderCaptchaSvgMarkup(captchaChallenge.prompt);
    }
    if (captchaAnswerInput) {
      captchaAnswerInput.value = '';
      setFieldState(captchaAnswerInput, 'sub-captcha-feedback', 'idle', '');
    }
  }

  async function refreshAboutCaptcha() {
    const authState = getAuthState();
    if (authState.status === 'authenticated' && authState.serverConfigured) {
      try {
        captchaChallenge = await fetchFreshCaptchaChallenge();
      } catch {
        captchaChallenge = generateLocalCaptchaChallenge();
      }
    } else {
      captchaChallenge = generateLocalCaptchaChallenge();
    }
    renderAboutCaptcha();
  }

  renderAboutCaptcha();
  captchaRefreshBtn?.addEventListener('click', refreshAboutCaptcha);

  async function refreshMySubmissionsList() {
    if (!mySubsWrap || !mySubsList) return;
    const authState = getAuthState();
    if (authState.status !== 'authenticated' || !authState.serverConfigured) {
      mySubsWrap.hidden = true;
      return;
    }
    const res = await fetchMySubmissions();
    if (!res.ok) {
      mySubsWrap.hidden = true;
      return;
    }
    if (!res.items.length) {
      mySubsWrap.hidden = true;
      return;
    }
    mySubsWrap.hidden = false;
    if (mySubsCount) {
      mySubsCount.textContent = `${res.items.length} ${res.items.length === 1 ? 'entry' : 'entries'}`;
    }
    mySubsList.innerHTML = res.items
      .map((item) => {
        const badgeClass =
          item.status === 'approved' ? 'is-approved' : item.status === 'rejected' ? 'is-rejected' : '';
        return `
          <div class="submission-row">
            <div class="submission-row-main">
              <div class="submission-row-top">
                <strong class="body-sm-strong">${escapeHtml(item.name)}</strong>
                <span class="submission-status-badge ${badgeClass}">${escapeHtml(item.status)}</span>
              </div>
              <span class="caption">${escapeHtml(item.category)} · ${escapeHtml(item.url)}</span>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-delete-my-submission="${escapeHtml(item.id)}" style="color: var(--color-negative);">
              Remove
            </button>
          </div>
        `;
      })
      .join('');
  }

  mySubsList?.addEventListener('click', async (event) => {
    const btn = event.target instanceof Element ? event.target.closest('[data-delete-my-submission]') : null;
    if (!(btn instanceof HTMLButtonElement)) return;
    const id = btn.getAttribute('data-delete-my-submission');
    if (!id) return;
    btn.disabled = true;
    const res = await deleteMySubmission(id);
    if (!res.ok) {
      btn.disabled = false;
      flashButtonError(btn, 'Retry remove', { resetMs: 2200 });
      showToast(res.error || 'Unable to remove submission.', { type: 'error' });
      return;
    }
    showToast('Submission removed', { type: 'success' });
    refreshMySubmissionsList();
  });

  subscribeAuth((authState) => {
    const isCloudReady = authState.status === 'authenticated' && authState.serverConfigured;
    if (submitBtn) {
      submitBtn.textContent = isCloudReady ? 'Submit resource for review' : 'Generate submission JSON';
    }
    if (isCloudReady) {
      if (!captchaChallenge || captchaChallenge.isLocal) {
        refreshAboutCaptcha();
      }
      refreshMySubmissionsList();
    } else if (mySubsWrap) {
      mySubsWrap.hidden = true;
    }
  });

  let existingCatalog = [];
  loadAllResources()
    .then((items) => {
      existingCatalog = items;
    })
    .catch(() => {
      // Non-blocking: duplicate check skips silently if offline
    });

  function setFieldState(input, feedbackId, state, message = '') {
    if (!input) return;
    const fb = document.getElementById(feedbackId);
    input.classList.toggle('is-invalid', state === 'error');
    input.classList.toggle('is-valid', state === 'valid');
    if (state === 'error') {
      input.setAttribute('aria-invalid', 'true');
    } else {
      input.removeAttribute('aria-invalid');
    }
    if (fb) {
      fb.textContent = message;
      fb.className = `field-feedback status-line-reserve ${state === 'error' ? 'is-error' : state === 'warn' ? 'is-warn' : state === 'valid' ? 'is-valid' : ''}`;
    }
  }

  function normalizeCandidateUrl(raw) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(trimmed)) {
      return `https://${trimmed}`;
    }
    return trimmed;
  }

  function validateName(showEmptyError = false) {
    const val = nameInput ? nameInput.value.trim() : '';
    if (!val) {
      setFieldState(nameInput, 'sub-name-feedback', showEmptyError ? 'error' : 'idle', showEmptyError ? 'Resource name is required.' : '');
      return !showEmptyError;
    }
    if (val.length < 2) {
      setFieldState(nameInput, 'sub-name-feedback', 'error', 'Enter at least 2 characters.');
      return false;
    }
    const dup = existingCatalog.find((item) => item.name.toLowerCase() === val.toLowerCase());
    if (dup) {
      setFieldState(nameInput, 'sub-name-feedback', 'warn', `"${dup.name}" is already listed in ${dup.category}.`);
      return true;
    }
    setFieldState(nameInput, 'sub-name-feedback', 'valid', '');
    return true;
  }

  function validateUrl(showEmptyError = false, autoNormalize = false) {
    const raw = urlInput ? urlInput.value.trim() : '';
    if (!raw) {
      setFieldState(urlInput, 'sub-url-feedback', showEmptyError ? 'error' : 'idle', showEmptyError ? 'An official website or GitHub URL is required.' : '');
      return !showEmptyError;
    }
    const normalized = normalizeCandidateUrl(raw);
    if (autoNormalize && urlInput && normalized !== raw) {
      urlInput.value = normalized;
    }
    if (!isSafeHttpsOrRelativeUrl(normalized, { allowRelative: false, requireHttps: true })) {
      setFieldState(urlInput, 'sub-url-feedback', 'error', 'Enter a valid public https:// URL (e.g. https://github.com/org/repo).');
      return false;
    }
    const parsed = new URL(normalized);
    const cleanTarget = `${parsed.hostname}${parsed.pathname}`.replace(/\/$/, '').toLowerCase();
    const dup = existingCatalog.find((item) => {
      try {
        const u = new URL(item.url);
        return `${u.hostname}${u.pathname}`.replace(/\/$/, '').toLowerCase() === cleanTarget;
      } catch {
        return false;
      }
    });
    if (dup) {
      setFieldState(urlInput, 'sub-url-feedback', 'warn', `This URL matches existing listing "${dup.name}".`);
      return true;
    }
    setFieldState(urlInput, 'sub-url-feedback', 'valid', '');
    return true;
  }

  function validateLicense() {
    const val = licenseInput ? licenseInput.value.trim() : '';
    if (!val) {
      setFieldState(licenseInput, 'sub-license-feedback', 'idle', '');
      return true;
    }
    if (val.length < 2 || !/^[A-Za-z0-9.\s+/_-]+$/.test(val)) {
      setFieldState(licenseInput, 'sub-license-feedback', 'error', 'Use standard SPDX license text (e.g. MIT, Apache-2.0).');
      return false;
    }
    setFieldState(licenseInput, 'sub-license-feedback', 'valid', '');
    return true;
  }

  function validateTags() {
    const raw = tagsInput ? tagsInput.value.trim() : '';
    if (!raw) {
      setFieldState(tagsInput, 'sub-tags-feedback', 'idle', '');
      return true;
    }
    const list = raw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    if (list.length > 6) {
      setFieldState(tagsInput, 'sub-tags-feedback', 'warn', 'Only the first 6 tags will be included.');
      return true;
    }
    setFieldState(tagsInput, 'sub-tags-feedback', 'valid', '');
    return true;
  }

  function validateDescription(showEmptyError = false) {
    const val = descInput ? descInput.value.trim() : '';
    if (descCount) descCount.textContent = `${val.length} / 240`;
    if (!val) {
      setFieldState(descInput, 'sub-desc-feedback', showEmptyError ? 'error' : 'idle', showEmptyError ? 'Please provide a short description.' : '');
      return !showEmptyError;
    }
    if (val.length < 20) {
      setFieldState(descInput, 'sub-desc-feedback', 'error', `Add ${20 - val.length} more characters so developers understand what this does.`);
      return false;
    }
    setFieldState(descInput, 'sub-desc-feedback', 'valid', '');
    return true;
  }

  function isNameReady() {
    return (nameInput?.value.trim().length || 0) >= 2;
  }

  function isUrlReady() {
    const normalized = normalizeCandidateUrl(urlInput?.value || '');
    return Boolean(normalized && isSafeHttpsOrRelativeUrl(normalized, { allowRelative: false, requireHttps: true }));
  }

  function isDescReady() {
    return (descInput?.value.trim().length || 0) >= 20;
  }

  function updateFormProgress() {
    const completed = (isNameReady() ? 1 : 0) + (isUrlReady() ? 1 : 0) + (isDescReady() ? 1 : 0);
    const ratio = completed / 3;
    if (progressBar) progressBar.setAttribute('aria-valuenow', String(completed));
    if (progressFill) {
      progressFill.style.transform = `scaleX(${ratio.toFixed(4)})`;
      progressFill.classList.toggle('is-complete', completed === 3);
    }
    if (progressLabel) {
      progressLabel.textContent =
        completed === 3 ? 'Ready to submit' : `${completed} of 3 required fields`;
    }
  }

  let draftTimer = null;
  function updateDraftBar(hasData, timestampLabel = '') {
    if (clearDraftBtn) clearDraftBtn.hidden = !hasData;
    if (draftStatus) {
      draftStatus.textContent = hasData
        ? timestampLabel || 'Draft saved locally'
        : 'Draft auto-saves locally as you type';
    }
  }

  function scheduleDraftSave() {
    if (draftTimer) window.clearTimeout(draftTimer);
    draftTimer = window.setTimeout(() => {
      const payload = {
        name: nameInput?.value || '',
        category: categorySelect?.value || 'Icons',
        license: licenseInput?.value || '',
        url: urlInput?.value || '',
        tags: tagsInput?.value || '',
        description: descInput?.value || '',
      };
      const hasAny = Boolean(payload.name.trim() || payload.license.trim() || payload.url.trim() || payload.tags.trim() || payload.description.trim());
      if (hasAny) {
        const ok = writeStoredJson(SUBMIT_DRAFT_KEY, payload);
        if (ok) {
          const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          updateDraftBar(true, `Draft auto-saved at ${timeStr}`);
        }
      } else {
        removeStoredKey(SUBMIT_DRAFT_KEY);
        updateDraftBar(false);
      }
    }, 250);
  }

  // Restore saved draft if present
  const savedDraft = readStoredJson(SUBMIT_DRAFT_KEY, null);
  if (savedDraft && typeof savedDraft === 'object') {
    if (nameInput && typeof savedDraft.name === 'string') nameInput.value = savedDraft.name;
    if (categorySelect && typeof savedDraft.category === 'string') categorySelect.value = savedDraft.category;
    if (licenseInput && typeof savedDraft.license === 'string') licenseInput.value = savedDraft.license;
    if (urlInput && typeof savedDraft.url === 'string') urlInput.value = savedDraft.url;
    if (tagsInput && typeof savedDraft.tags === 'string') tagsInput.value = savedDraft.tags;
    if (descInput && typeof savedDraft.description === 'string') descInput.value = savedDraft.description;
    if (descCount && descInput) descCount.textContent = `${descInput.value.trim().length} / 240`;
    updateDraftBar(true, 'Restored saved draft from this browser');
  }
  updateFormProgress();

  const touched = new Set();
  nameInput?.addEventListener('blur', () => {
    touched.add('name');
    validateName(true);
    updateFormProgress();
  });
  nameInput?.addEventListener('input', () => {
    if (touched.has('name')) validateName(true);
    updateFormProgress();
    scheduleDraftSave();
  });

  urlInput?.addEventListener('blur', () => {
    touched.add('url');
    validateUrl(true, true);
    updateFormProgress();
    scheduleDraftSave();
  });
  urlInput?.addEventListener('input', () => {
    if (touched.has('url')) validateUrl(true, false);
    updateFormProgress();
    scheduleDraftSave();
  });

  descInput?.addEventListener('blur', () => {
    touched.add('desc');
    validateDescription(true);
    updateFormProgress();
  });
  descInput?.addEventListener('input', () => {
    if (descCount) descCount.textContent = `${descInput.value.trim().length} / 240`;
    if (touched.has('desc')) validateDescription(true);
    updateFormProgress();
    scheduleDraftSave();
  });

  licenseInput?.addEventListener('blur', validateLicense);
  licenseInput?.addEventListener('input', () => {
    if (licenseInput.classList.contains('is-invalid')) validateLicense();
    scheduleDraftSave();
  });

  tagsInput?.addEventListener('blur', validateTags);
  tagsInput?.addEventListener('input', () => {
    validateTags();
    scheduleDraftSave();
  });

  categorySelect?.addEventListener('change', scheduleDraftSave);

  captchaAnswerInput?.addEventListener('input', () => {
    const raw = captchaAnswerInput.value.trim();
    if (/^\d{1,3}$/.test(raw)) {
      setFieldState(captchaAnswerInput, 'sub-captcha-feedback', 'idle', '');
    }
  });
  captchaAnswerInput?.addEventListener('blur', () => {
    const raw = captchaAnswerInput.value.trim();
    if (raw && !/^\d{1,3}$/.test(raw)) {
      setFieldState(captchaAnswerInput, 'sub-captcha-feedback', 'error', 'Enter numbers only.');
    }
  });

  function resetAboutSubmissionForm(showToastNotice = false) {
    form.reset();
    removeStoredKey(SUBMIT_DRAFT_KEY);
    touched.clear();
    setFieldState(nameInput, 'sub-name-feedback', 'idle', '');
    setFieldState(licenseInput, 'sub-license-feedback', 'idle', '');
    setFieldState(tagsInput, 'sub-tags-feedback', 'idle', '');
    setFieldState(urlInput, 'sub-url-feedback', 'idle', '');
    setFieldState(descInput, 'sub-desc-feedback', 'idle', '');
    setFieldState(captchaAnswerInput, 'sub-captcha-feedback', 'idle', '');
    if (descCount) descCount.textContent = '0 / 240';
    if (outputWrap) outputWrap.hidden = true;
    if (errorBanner) errorBanner.hidden = true;
    if (successBanner) successBanner.hidden = true;
    updateDraftBar(false);
    updateFormProgress();
    refreshAboutCaptcha();
    if (showToastNotice) {
      showToast('Cleared submission draft', { type: 'info' });
    }
  }

  clearDraftBtn?.addEventListener('click', () => {
    resetAboutSubmissionForm(true);
  });

  submitAnotherBtn?.addEventListener('click', () => {
    resetAboutSubmissionForm(false);
    nameInput?.focus();
  });

  jumpMySubsBtn?.addEventListener('click', () => {
    mySubsWrap?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });

  function revealCelebrationOutput({ title, message, jsonText, showMySubsLink }) {
    if (errorBanner) errorBanner.hidden = true;
    if (successTitleEl) successTitleEl.textContent = title;
    if (successTextEl) successTextEl.textContent = message;
    if (outputCode) outputCode.textContent = jsonText;
    if (jumpMySubsBtn) jumpMySubsBtn.hidden = !showMySubsLink;
    if (outputWrap) {
      outputWrap.hidden = false;
      outputWrap.classList.remove('is-celebrating');
      void outputWrap.offsetWidth;
      outputWrap.classList.add('is-celebrating');
    }
    if (successBanner) successBanner.hidden = false;
    if (checkBadgeEl) {
      emitParticles(checkBadgeEl, { count: 14 });
    }
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    touched.add('name');
    touched.add('url');
    touched.add('desc');

    const okName = validateName(true);
    const okLicense = validateLicense();
    const okTags = validateTags();
    const okUrl = validateUrl(true, true);
    const okDesc = validateDescription(true);
    const answerRaw = String(captchaAnswerInput?.value || '').trim();
    const okCaptchaFormat = /^\d{1,3}$/.test(answerRaw);

    if (!okCaptchaFormat) {
      setFieldState(captchaAnswerInput, 'sub-captcha-feedback', 'error', 'Enter the numeric verification answer.');
    }

    if (!okName || !okLicense || !okTags || !okUrl || !okDesc || !okCaptchaFormat) {
      const missing = [];
      if (!okName) missing.push('Resource name');
      if (!okLicense) missing.push('License');
      if (!okTags) missing.push('Tags');
      if (!okUrl) missing.push('Official URL');
      if (!okDesc) missing.push('Description');
      if (!okCaptchaFormat) missing.push('Human verification');
      if (errorBanner) {
        errorBanner.hidden = false;
        const msgEl = errorBanner.querySelector('[data-alert-message]');
        if (msgEl) {
          msgEl.textContent = `Please check the highlighted ${missing.length === 1 ? 'field' : 'fields'}: ${missing.join(', ')}.`;
        }
      }
      if (successBanner) successBanner.hidden = true;
      const firstInvalid = !okName
        ? nameInput
        : !okLicense
          ? licenseInput
          : !okUrl
            ? urlInput
            : !okDesc
              ? descInput
              : captchaAnswerInput;
      firstInvalid?.focus();
      flashButtonError(submitBtn, 'Fix highlighted fields', { formEl: form });
      showToast('Please fix the highlighted fields', { type: 'error' });
      return;
    }

    const parsedTags = String(tagsInput?.value || '')
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 6);

    const payload = {
      name: String(nameInput?.value || '').trim(),
      category: String(categorySelect?.value || '').trim(),
      url: String(urlInput?.value || '').trim(),
      license: String(licenseInput?.value || '').trim() || 'Verify before merge',
      tags: parsedTags,
      description: String(descInput?.value || '').trim(),
      submittedAt: new Date().toISOString().slice(0, 10),
    };

    const hpValue = hpInput?.value?.trim() || '';
    const authState = getAuthState();
    const isCloudReady = authState.status === 'authenticated' && authState.serverConfigured && captchaChallenge?.token;

    if (isCloudReady) {
      const prevBtnLabel = submitBtn ? submitBtn.textContent : 'Submit resource for review';
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Verifying & saving submission...';
      }
      const cloudRes = await submitResourceToServer({
        ...payload,
        captchaToken: captchaChallenge.token,
        captchaAnswer: answerRaw,
        website: hpValue,
      });
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = prevBtnLabel || 'Submit resource for review';
      }

      if (!cloudRes.ok) {
        if (errorBanner) {
          errorBanner.hidden = false;
          const msgEl = errorBanner.querySelector('[data-alert-message]');
          if (msgEl) msgEl.textContent = cloudRes.error || 'Submission rejected.';
        }
        setFieldState(captchaAnswerInput, 'sub-captcha-feedback', 'error', cloudRes.error || 'Verification failed.');
        await refreshAboutCaptcha();
        flashButtonError(submitBtn, 'Submission rejected — retry', { formEl: form });
        showToast(cloudRes.error || 'Submission rejected', { type: 'error' });
        return;
      }

      revealCelebrationOutput({
        title: 'Submitted for moderation review',
        message: `"${payload.name}" is queued for review. Copy the formatted JSON below or check your submission history.`,
        jsonText: JSON.stringify(cloudRes.item || payload, null, 2),
        showMySubsLink: true,
      });
      removeStoredKey(SUBMIT_DRAFT_KEY);
      updateDraftBar(false);
      updateFormProgress();
      await refreshAboutCaptcha();
      refreshMySubmissionsList();
      showToast('Resource submitted for review', { type: 'success' });
      return;
    }

    if (
      hpValue ||
      (captchaChallenge?.issuedAt && Date.now() - captchaChallenge.issuedAt < 900) ||
      (typeof captchaChallenge?.expected === 'number' && Number(answerRaw) !== captchaChallenge.expected)
    ) {
      if (errorBanner) {
        errorBanner.hidden = false;
        const msgEl = errorBanner.querySelector('[data-alert-message]');
        if (msgEl) msgEl.textContent = 'Incorrect human verification answer. Solve the updated challenge.';
      }
      setFieldState(captchaAnswerInput, 'sub-captcha-feedback', 'error', 'Incorrect answer. Try the new challenge.');
      await refreshAboutCaptcha();
      captchaAnswerInput?.focus();
      flashButtonError(submitBtn, 'Verification failed — retry', { formEl: form });
      showToast('Human verification failed', { type: 'error' });
      return;
    }

    revealCelebrationOutput({
      title: 'Submission JSON ready',
      message: `Entry for "${payload.name}" is formatted cleanly. Copy it below for a pull request or submit another entry.`,
      jsonText: JSON.stringify(payload, null, 2),
      showMySubsLink: false,
    });
    removeStoredKey(SUBMIT_DRAFT_KEY);
    updateDraftBar(false);
    updateFormProgress();
    await refreshAboutCaptcha();
    showToast('Generated formatted submission JSON', { type: 'success' });
  });

  copyBtn?.addEventListener('click', () => {
    if (!outputCode || !outputCode.textContent?.trim()) {
      showToast('Generate a resource entry first before copying', { type: 'error' });
      return;
    }
    copyText(outputCode.textContent, 'Copied resource JSON to clipboard');
    flashCopyMorph(copyBtn, 'Copied JSON');
  });

  copyTemplateBtn?.addEventListener('click', () => {
    const template = [
      'Resource correction report — Zeno',
      'Page URL: ' + window.location.origin + '/explore.html',
      'Resource name: ',
      'Issue type: Broken link / License change / Outdated metadata',
      'Corrected URL or details: ',
    ].join('\n');
    copyText(template, 'Copied correction report template');
  });
}

/* ==========================================================================
   Custom 404 Page — Smart Path Diagnostics & Route Suggestion
   ========================================================================== */

function initNotFoundPage() {
  const pathEl = document.getElementById('notfound-path-display');
  const suggestionEl = document.getElementById('notfound-suggestion');
  const searchForm = document.getElementById('notfound-search-form');
  const searchInput = document.getElementById('notfound-search-input');

  const rawPath = window.location.pathname || '/';
  if (pathEl) {
    pathEl.textContent = rawPath;
  }

  const lower = rawPath.toLowerCase();
  const routeHints = [
    { match: /icon|svg|lucide|hero|tabler|phosphor|material/, label: 'Icon libraries & SVG browser', href: '/icons.html' },
    { match: /font|type|typo|google|inter|manrope/, label: 'Fonts & typography previewer', href: '/fonts.html' },
    { match: /color|colour|palette|gradient|wcag|contrast|hex|rgb|hsl/, label: 'Colors, gradients & WCAG tools', href: '/colors.html' },
    { match: /open|oss|repo|github|lib|framework/, label: 'Open source directory', href: '/open-source.html' },
    { match: /fav|save|bookmark/, label: 'Saved favorites', href: '/favorites.html' },
    { match: /submit|contact|about/, label: 'About & submit a resource', href: '/about.html' },
    { match: /privacy|legal/, label: 'Privacy policy', href: '/privacy.html' },
    { match: /explore|search|dir|all/, label: 'Explore all resources', href: '/explore.html' },
  ];

  const matched = routeHints.find((rule) => rule.match.test(lower));
  if (suggestionEl && matched) {
    suggestionEl.hidden = false;
    suggestionEl.innerHTML = `
      <span class="body-sm">Looking for <strong>${escapeHtml(matched.label)}</strong>?</span>
      <a href="${escapeHtml(matched.href)}" class="text-link">Open ${escapeHtml(matched.label)}</a>
    `;
  }

  if (searchForm && searchInput) {
    searchForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const q = searchInput.value.trim();
      window.location.href = q ? `/explore.html?q=${encodeURIComponent(q)}` : '/explore.html';
    });
  }
}

/* ==========================================================================
   Privacy & Cookie Policy — Live LocalStorage Inspector & Data Controls
   ========================================================================== */

const COOKIE_CONSENT_KEY = 'zeno-cookie-consent-v1';

const ZENO_STORAGE_MANIFEST = [
  {
    key: COOKIE_CONSENT_KEY,
    category: 'Consent',
    purpose: 'Stores your essential cookie and local storage banner choice.',
    isPreference: false,
  },
  {
    key: 'zeno-theme',
    category: 'Preference',
    purpose: 'Stores your selected light or dark color theme.',
    isPreference: false,
  },
  {
    key: 'zeno-favorites-v1',
    category: 'Bookmarks',
    purpose: 'Stores resources you explicitly save to Favorites.',
    isPreference: false,
  },
  {
    key: 'zeno-icons-prefs-v1',
    category: 'Tool preference',
    purpose: 'Remembers SVG icon size, stroke width, and preview color.',
    isPreference: true,
  },
  {
    key: 'zeno-fonts-prefs-v1',
    category: 'Tool preference',
    purpose: 'Remembers font previewer sample text, size, and pairing.',
    isPreference: true,
  },
  {
    key: 'zeno-colors-prefs-v1',
    category: 'Tool preference',
    purpose: 'Remembers color tool inputs, gradient stops, and saved palettes.',
    isPreference: true,
  },
  {
    key: 'zeno-submit-draft-v1',
    category: 'Local draft',
    purpose: 'Auto-saves unsent resource submission fields on the About page.',
    isPreference: true,
  },
];

let sessionCookieConsent = null;
let cookieBannerHideTimer = 0;

function readCookieConsent() {
  const saved = readStoredJson(COOKIE_CONSENT_KEY, null);
  if (saved && (saved.choice === 'accepted' || saved.choice === 'essential')) {
    sessionCookieConsent = saved;
    return saved;
  }
  return sessionCookieConsent;
}

function applyAnalyticsConsent(choice) {
  const granted = choice === 'accepted';
  if (typeof window.gtag === 'function') {
    window.gtag('consent', 'update', {
      analytics_storage: granted ? 'granted' : 'denied',
      ad_storage: 'denied',
      personalization_storage: 'denied',
    });
  }
  if (!granted) return;

  const gaMeta = document.querySelector('meta[name="zeno-ga-id"]');
  const gaId = (gaMeta?.getAttribute('content') || '').trim();
  if (!gaId || gaId === 'G-ZENOANALYTICS0' || document.getElementById('zeno-ga-script')) {
    return;
  }

  const script = document.createElement('script');
  script.id = 'zeno-ga-script';
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`;
  document.head.appendChild(script);
  if (typeof window.gtag === 'function') {
    window.gtag('js', new Date());
    window.gtag('config', gaId);
  }
}

function writeCookieConsent(choice) {
  const payload = {
    choice: choice === 'accepted' ? 'accepted' : 'essential',
    updatedAt: new Date().toISOString(),
  };
  sessionCookieConsent = payload;
  writeStoredJson(COOKIE_CONSENT_KEY, payload);
  applyAnalyticsConsent(payload.choice);
  window.dispatchEvent(new CustomEvent('zeno:cookie-consent-updated', { detail: payload }));
  return payload;
}

function syncCookieBannerSelection(banner) {
  if (!banner) return;
  const saved = readCookieConsent();
  banner.querySelectorAll('[data-cookie-choice]').forEach((btn) => {
    const choice = btn.getAttribute('data-cookie-choice');
    const isSelected = Boolean(saved && saved.choice === choice);
    btn.classList.toggle('is-selected', isSelected);
    btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
  });
}

function dismissCookieConsentBanner() {
  const banner = document.getElementById('zeno-cookie-banner');
  if (!banner) return;
  if (cookieBannerHideTimer) {
    window.clearTimeout(cookieBannerHideTimer);
    cookieBannerHideTimer = 0;
  }
  banner.classList.remove('is-visible');
  document.body.classList.remove('has-cookie-banner');
  cookieBannerHideTimer = window.setTimeout(() => {
    cookieBannerHideTimer = 0;
    if (!banner.classList.contains('is-visible')) {
      banner.hidden = true;
    }
  }, 240);
}

function openCookieConsentBanner() {
  if (cookieBannerHideTimer) {
    window.clearTimeout(cookieBannerHideTimer);
    cookieBannerHideTimer = 0;
  }

  let banner = document.getElementById('zeno-cookie-banner');
  if (!banner) {
    banner = document.createElement('aside');
    banner.id = 'zeno-cookie-banner';
    banner.className = 'cookie-banner';
    banner.setAttribute('role', 'region');
    banner.setAttribute('aria-label', 'Cookie and local storage preferences');
    banner.innerHTML = `
      <div class="cookie-banner-copy">
        <span class="cookie-banner-icon" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a10 10 0 1 0 10 10 4 4 0 0 1-5-5 4 4 0 0 1-5-5"/><path d="M8.5 8.5v.01"/><path d="M16 15.5v.01"/><path d="M12 12v.01"/><path d="M11 17v.01"/><path d="M7 14v.01"/></svg>
        </span>
        <div class="cookie-banner-text-wrap">
          <strong class="cookie-banner-title">Privacy &amp; Local Preferences</strong>
          <p class="cookie-banner-text">
            No tracking cookies. Essential auth and browser storage only.
            <a href="/cookies.html" class="cookie-banner-link">Cookie policy</a>
          </p>
        </div>
      </div>
      <div class="cookie-banner-actions">
        <button type="button" class="btn btn-secondary btn-sm cookie-banner-btn" data-cookie-choice="essential" aria-pressed="false">Essential only</button>
        <button type="button" class="btn btn-primary btn-sm cookie-banner-btn" data-cookie-choice="accepted" aria-pressed="false">Accept all</button>
        <button type="button" class="cookie-banner-close" data-cookie-dismiss aria-label="Close cookie notice" title="Close">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
    `;
    document.body.appendChild(banner);

    banner.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;

      const dismissBtn = target.closest('[data-cookie-dismiss]');
      if (dismissBtn) {
        if (!readCookieConsent()) {
          writeCookieConsent('essential');
        }
        dismissCookieConsentBanner();
        return;
      }

      const choiceBtn = target.closest('[data-cookie-choice]');
      if (!choiceBtn) return;
      const choice = choiceBtn.getAttribute('data-cookie-choice');
      writeCookieConsent(choice);
      syncCookieBannerSelection(banner);
      dismissCookieConsentBanner();
      showToast(choice === 'accepted' ? 'Saved preference: Accept all' : 'Saved preference: Essential only', {
        type: 'success',
      });
    });

    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const activeBanner = document.getElementById('zeno-cookie-banner');
      if (!activeBanner || activeBanner.hidden || !activeBanner.classList.contains('is-visible')) return;
      if (document.querySelector('[aria-modal="true"]:not([hidden]), .modal.is-open, .search-modal.is-open, .auth-modal.is-open')) {
        return;
      }
      if (!readCookieConsent()) {
        writeCookieConsent('essential');
      }
      dismissCookieConsentBanner();
    });
  }

  syncCookieBannerSelection(banner);
  banner.hidden = false;
  document.body.classList.add('has-cookie-banner');
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      if (!banner.hidden) {
        banner.classList.add('is-visible');
      }
    });
  });
}

function initCookieConsentBanner() {
  if (document.body.getAttribute('data-page') === 'sso-callback') {
    return;
  }

  document.addEventListener('click', (event) => {
    const prefTrigger = event.target instanceof Element ? event.target.closest('[data-cookie-preferences]') : null;
    if (!prefTrigger) return;
    event.preventDefault();
    openCookieConsentBanner();
  });

  const saved = readCookieConsent();
  if (saved) {
    applyAnalyticsConsent(saved.choice);
  } else {
    openCookieConsentBanner();
  }
}

function formatStorageBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function initLegalStorageControls() {
  const root = document.querySelector('[data-local-storage-controls]');
  if (!root) return;

  const summaryEl = root.querySelector('[data-storage-summary]');
  const feedbackEl = root.querySelector('[data-storage-feedback]');
  const clearPrefsBtn = root.querySelector('[data-clear-prefs-btn]');
  const clearAllBtn = root.querySelector('[data-clear-all-storage-btn]');
  const tbody = document.getElementById('cookie-storage-tbody');

  const showInlineFeedback = (type, message) => {
    if (!feedbackEl) return;
    const iconSvg =
      type === 'error'
        ? '<svg class="form-alert-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>'
        : '<svg class="form-alert-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
    feedbackEl.className = `form-alert ${type === 'error' ? 'is-error' : 'is-success'}`;
    feedbackEl.setAttribute('role', type === 'error' ? 'alert' : 'status');
    feedbackEl.innerHTML = `${iconSvg}<span>${escapeHtml(message)}</span>`;
    feedbackEl.hidden = false;
  };

  const inspectStorage = () => {
    let storageAvailable = true;
    let storedCount = 0;
    let totalBytes = 0;

    const rows = ZENO_STORAGE_MANIFEST.map((entry) => {
      let raw = null;
      try {
        raw = window.localStorage.getItem(entry.key);
      } catch {
        storageAvailable = false;
      }
      const present = raw !== null;
      const bytes = present ? new Blob([raw]).size : 0;
      if (present) {
        storedCount += 1;
        totalBytes += bytes;
      }
      return { ...entry, present, bytes };
    });

    const cookieCount = document.cookie
      ? document.cookie.split(';').filter((part) => part.trim().length > 0).length
      : 0;

    if (summaryEl) {
      if (!storageAvailable) {
        summaryEl.textContent = 'Browser LocalStorage is blocked or unavailable in this session.';
      } else if (storedCount === 0) {
        summaryEl.textContent = `0 of ${ZENO_STORAGE_MANIFEST.length} Zeno keys stored (0 B) — ${cookieCount} cookies set by this page.`;
      } else {
        summaryEl.textContent = `${storedCount} of ${ZENO_STORAGE_MANIFEST.length} Zeno keys active (${formatStorageBytes(totalBytes)}) — ${cookieCount} cookies set by this page.`;
      }
    }

    const hasPrefs = rows.some((r) => r.isPreference && r.present);
    if (clearPrefsBtn) clearPrefsBtn.disabled = !storageAvailable || !hasPrefs;
    if (clearAllBtn) clearAllBtn.disabled = !storageAvailable || storedCount === 0;

    if (tbody) {
      tbody.innerHTML = rows
        .map(
          (row) => `
          <tr>
            <td><code class="mono">${escapeHtml(row.key)}</code></td>
            <td>${escapeHtml(row.category)}</td>
            <td>${escapeHtml(row.purpose)}</td>
            <td>
              <span class="storage-status-pill ${row.present ? 'is-stored' : 'is-empty'}">
                ${row.present ? `Stored (${formatStorageBytes(row.bytes)})` : 'Empty'}
              </span>
            </td>
            <td>
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                data-clear-single-key="${escapeHtml(row.key)}"
                ${!storageAvailable || !row.present ? 'disabled' : ''}
              >
                Clear
              </button>
            </td>
          </tr>
        `,
        )
        .join('');
    }
  };

  if (tbody) {
    tbody.addEventListener('click', (event) => {
      const btn =
        event.target instanceof Element
          ? event.target.closest('[data-clear-single-key]')
          : null;
      if (!btn || btn.disabled) return;
      const key = btn.getAttribute('data-clear-single-key');
      if (!key) return;
      try {
        removeStoredKey(key);
        if (key === 'zeno-favorites-v1') syncFavoriteUI();
        if (key === 'zeno-theme') {
          const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
          document.documentElement.setAttribute('data-theme', prefersDark ? 'dark' : 'light');
        }
        inspectStorage();
        syncConsentCheckUI();
        showInlineFeedback('success', `Cleared "${key}" from your browser.`);
        showToast(`Cleared ${key}`, { type: 'success' });
      } catch {
        showInlineFeedback('error', 'Could not clear browser storage in this session.');
        showToast('Storage access blocked by browser', { type: 'error' });
      }
    });
  }

  const consentStatusEl = root.querySelector('[data-cookie-consent-status]');
  const reopenBannerBtn = document.getElementById('reopen-cookie-banner-btn');

  const syncConsentCheckUI = () => {
    if (!consentStatusEl) return;
    const saved = readCookieConsent();
    if (!saved) {
      consentStatusEl.textContent = 'Banner check pending';
      consentStatusEl.className = 'storage-status-pill is-empty';
    } else if (saved.choice === 'accepted') {
      consentStatusEl.textContent = 'Notice confirmed: Accept all';
      consentStatusEl.className = 'storage-status-pill is-stored';
    } else {
      consentStatusEl.textContent = 'Notice confirmed: Essential only';
      consentStatusEl.className = 'storage-status-pill is-stored';
    }
  };

  reopenBannerBtn?.addEventListener('click', () => {
    openCookieConsentBanner();
  });

  window.addEventListener('zeno:cookie-consent-updated', () => {
    inspectStorage();
    syncConsentCheckUI();
  });

  if (clearPrefsBtn) {
    clearPrefsBtn.addEventListener('click', () => {
      try {
        let removed = 0;
        ZENO_STORAGE_MANIFEST.filter((e) => e.isPreference).forEach((entry) => {
          if (window.localStorage.getItem(entry.key) !== null) {
            removeStoredKey(entry.key);
            removed += 1;
          }
        });
        inspectStorage();
        syncConsentCheckUI();
        if (removed > 0) {
          showInlineFeedback('success', `Cleared ${removed} saved tool preference and draft ${removed === 1 ? 'entry' : 'entries'}. Your favorites and theme were kept.`);
          showToast('Cleared tool preferences and drafts', { type: 'success' });
        } else {
          showToast('No saved preferences or drafts to clear', { type: 'info' });
        }
      } catch {
        showInlineFeedback('error', 'Could not clear preferences in this browser session.');
        showToast('Storage access blocked by browser', { type: 'error' });
      }
    });
  }

  if (clearAllBtn) {
    clearAllBtn.addEventListener('click', () => {
      try {
        ZENO_STORAGE_MANIFEST.forEach((entry) => removeStoredKey(entry.key));
        syncFavoriteUI();
        const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
        document.documentElement.setAttribute('data-theme', prefersDark ? 'dark' : 'light');
        inspectStorage();
        syncConsentCheckUI();
        openCookieConsentBanner();
        showInlineFeedback('success', 'All Zeno local browser storage has been erased from this device.');
        showToast('Cleared all Zeno local data', { type: 'success' });
      } catch {
        showInlineFeedback('error', 'Could not clear browser storage in this session.');
        showToast('Storage access blocked by browser', { type: 'error' });
      }
    });
  }

  inspectStorage();
  syncConsentCheckUI();
}

/* ==========================================================================
   Bootstrap
   ========================================================================== */

function syncCopyrightYear() {
  const year = String(new Date().getFullYear());
  document.querySelectorAll('[data-copyright-year]').forEach((el) => {
    el.textContent = year;
  });
}

let zenoAppBooted = false;

function handlePageModuleError(containerId, featureLabel, retryFn) {
  const target = document.getElementById(containerId);
  if (!target) return;
  renderErrorState(target, {
    title: `Could not load ${featureLabel}`,
    message: 'A page script failed to load. Check your connection or refresh to try again.',
    onRetry: retryFn,
  });
}

function loadIconsFeature() {
  import('./icons.js')
    .then(({ initIconsPage }) => initIconsPage())
    .catch(() => handlePageModuleError('icons-grid', 'icon libraries', loadIconsFeature));
}

function loadFontsFeature() {
  import('./fonts.js')
    .then(({ initFontsPage }) => initFontsPage())
    .catch(() => handlePageModuleError('fonts-grid', 'font previews', loadFontsFeature));
}

function loadColorsFeature() {
  import('./colors.js')
    .then(({ initColorsPage }) => initColorsPage())
    .catch(() => handlePageModuleError('palettes-grid', 'color utilities', loadColorsFeature));
}

function bootstrapApp() {
  if (zenoAppBooted) return;
  zenoAppBooted = true;

  syncCanonicalMeta();
  syncCopyrightYear();
  initTheme();
  initNavigation();
  syncFavoriteUI();
  initSlidingTabs();

  const page = document.body.getAttribute('data-page');
  switch (page) {
    case 'home':
      initHomePage();
      break;
    case 'explore':
      initExplorePage();
      break;
    case 'icons':
      loadIconsFeature();
      break;
    case 'fonts':
      loadFontsFeature();
      break;
    case 'colors':
      loadColorsFeature();
      break;
    case 'open-source':
      initOpenSourcePage();
      break;
    case 'favorites':
      initFavoritesPage();
      break;
    case 'about':
      initAboutPage();
      break;
    case 'privacy':
    case 'cookies':
      initLegalStorageControls();
      break;
    case '404':
      initNotFoundPage();
      break;
    default:
      break;
  }

  // Interactive header & command palette mount immediately on the next frame
  window.requestAnimationFrame(() => {
    initAuthUI();
    initExploreMegaMenu();
    initGlobalSearch();
    initCookieConsentBanner();
  });

  // Ambient visual enhancements & offline watcher wait for idle time so first paint stays snappy
  const bootDeferredEnhancements = () => {
    initNetworkStatusMonitor();
    initMouseSpotlight();
    initMagneticButtons();
    initBackToTopButton();
    initScrollProgressBar();
    initElasticPageOverscroll();
  };

  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(bootDeferredEnhancements, { timeout: 300 });
  } else {
    window.setTimeout(bootDeferredEnhancements, 80);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrapApp, { once: true });
} else {
  bootstrapApp();
}
