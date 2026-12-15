import { flashCopyMorph, initSlidingTabs, syncSlidingTabBar } from './motion.js';
import {
  applySmoothReveal,
  bindFavoriteClicks,
  clearOfflineSnapshotNotice,
  copyText,
  createLoadingProgressBanner,
  escapeHtml,
  formatSvgMarkup,
  getSafeErrorMessage,
  loadIconsData,
  readStoredJson,
  renderErrorState,
  renderResourceCardHtml,
  showOfflineSnapshotNotice,
  showToast,
  suggestSimilarTerms,
  writeStoredJson,
} from './resources.js';

const ICONS_PREFS_KEY = 'zeno-icons-prefs-v1';

const state = {
  libraries: [],
  icons: [],
  query: '',
  library: 'all',
  category: 'all',
  size: 28,
  color: '#0e0f0c',
  inspectedId: null,
};

function persistIconPrefs() {
  writeStoredJson(ICONS_PREFS_KEY, {
    library: state.library,
    category: state.category,
    size: state.size,
    color: state.color,
  });
}

function downloadSvgFile(icon, size, color) {
  const svg = formatSvgMarkup(icon, size, color);
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${icon.library}-${icon.name}.svg`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  showToast(`Downloaded ${icon.library}-${icon.name}.svg`);
}

function getLibraryBySlug(slug) {
  return state.libraries.find((lib) => lib.slug === slug);
}

function getFilteredIcons() {
  const q = state.query.trim().toLowerCase();
  return state.icons.filter((icon) => {
    if (state.library !== 'all' && icon.library !== state.library) return false;
    if (state.category !== 'all' && icon.category !== state.category) return false;
    if (!q) return true;
    const hay = `${icon.name} ${icon.library} ${icon.category} ${(icon.tags || []).join(' ')}`.toLowerCase();
    return hay.includes(q);
  });
}

let styleUpdateRaf = 0;

function updateLiveIconStyles() {
  if (styleUpdateRaf) return;
  styleUpdateRaf = window.requestAnimationFrame(() => {
    styleUpdateRaf = 0;
    const grid = document.getElementById('icons-grid');
    if (!grid) return;
    grid.querySelectorAll('.icon-tile-preview svg').forEach((svg) => {
      svg.setAttribute('width', String(state.size));
      svg.setAttribute('height', String(state.size));
      if (svg.getAttribute('stroke') !== null) {
        svg.setAttribute('stroke', state.color);
      } else {
        svg.setAttribute('fill', state.color);
      }
    });
  });
}

function renderIconsGrid(animate = true) {
  const grid = document.getElementById('icons-grid');
  const summary = document.getElementById('icons-results-count');
  if (!grid) return;

  const filtered = getFilteredIcons();

  if (summary) {
    summary.textContent = `Showing ${filtered.length} of ${state.icons.length} SVG icons`;
  }

  if (filtered.length === 0) {
    const q = state.query.trim().toLowerCase();
    const matchesAnyLib =
      state.library !== 'all'
        ? state.icons.filter((icon) => {
            if (state.category !== 'all' && icon.category !== state.category) return false;
            if (!q) return true;
            return `${icon.name} ${icon.library} ${icon.category} ${(icon.tags || []).join(' ')}`.toLowerCase().includes(q);
          }).length
        : 0;
    const matchesAnyCat =
      state.category !== 'all'
        ? state.icons.filter((icon) => {
            if (state.library !== 'all' && icon.library !== state.library) return false;
            if (!q) return true;
            return `${icon.name} ${icon.library} ${icon.category} ${(icon.tags || []).join(' ')}`.toLowerCase().includes(q);
          }).length
        : 0;

    const iconNames = state.icons.map((i) => i.name);
    const fuzzyNames = suggestSimilarTerms(iconNames, state.query, 4);
    const popularNames = ['search', 'terminal', 'code', 'check', 'layers'].filter(
      (n) => !fuzzyNames.includes(n) && n !== q,
    );
    const suggestions = [...fuzzyNames, ...popularNames].slice(0, 5);

    grid.innerHTML = `
      <div class="empty-state empty-state-rich reveal-item" style="grid-column: 1 / -1;">
        <h3 class="heading-card">No matching icons${state.query.trim() ? ` for "${escapeHtml(state.query.trim())}"` : ''}</h3>
        <p class="body-sm">Try a close icon name or relax a filter:</p>
        <div class="empty-suggestions-row" role="group" aria-label="Suggested icons">
          ${suggestions
            .map(
              (name) =>
                `<button type="button" class="suggestion-chip-btn" data-suggest-icon="${escapeHtml(name)}">${escapeHtml(name)}</button>`,
            )
            .join('')}
        </div>
        <div class="empty-actions-row">
          ${
            matchesAnyLib > 0
              ? `<button type="button" class="btn btn-secondary btn-sm" data-relax-lib>Search all libraries (${matchesAnyLib})</button>`
              : ''
          }
          ${
            matchesAnyCat > 0
              ? `<button type="button" class="btn btn-secondary btn-sm" data-relax-cat>All categories (${matchesAnyCat})</button>`
              : ''
          }
          <button type="button" class="btn btn-primary btn-sm" id="icons-reset-btn">Reset filters</button>
        </div>
      </div>
    `;

    grid.querySelectorAll('[data-suggest-icon]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextName = btn.getAttribute('data-suggest-icon') || '';
        state.query = nextName;
        state.library = 'all';
        state.category = 'all';
        const searchInput = document.getElementById('icon-search-input');
        if (searchInput) searchInput.value = nextName;
        persistIconPrefs();
        syncFilterButtons();
        renderIconsGrid(true);
      });
    });

    grid.querySelector('[data-relax-lib]')?.addEventListener('click', () => {
      state.library = 'all';
      persistIconPrefs();
      syncFilterButtons();
      renderIconsGrid(true);
    });

    grid.querySelector('[data-relax-cat]')?.addEventListener('click', () => {
      state.category = 'all';
      persistIconPrefs();
      syncFilterButtons();
      renderIconsGrid(true);
    });

    const resetBtn = grid.querySelector('#icons-reset-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        state.query = '';
        state.library = 'all';
        state.category = 'all';
        const searchInput = document.getElementById('icon-search-input');
        if (searchInput) searchInput.value = '';
        persistIconPrefs();
        syncFilterButtons();
        renderIconsGrid(true);
      });
    }
    return;
  }

  grid.innerHTML = filtered
    .map((icon) => {
      const lib = getLibraryBySlug(icon.library);
      const svgPreview = formatSvgMarkup(icon, state.size, state.color);
      return `
        <article class="icon-tile" data-icon-id="${escapeHtml(icon.id)}">
          <button type="button" class="icon-tile-preview" data-action="inspect" aria-label="Inspect ${escapeHtml(icon.name)} icon">
            ${svgPreview}
          </button>
          <div>
            <div class="icon-tile-name" title="${escapeHtml(icon.name)}">${escapeHtml(icon.name)}</div>
            <div class="caption">${escapeHtml(lib ? lib.name : icon.library)}, ${escapeHtml(icon.category)}</div>
          </div>
          <div class="icon-tile-actions">
            <button type="button" class="icon-tile-btn" data-action="copy-svg">Copy SVG</button>
            <button type="button" class="icon-tile-btn" data-action="download-svg">Download</button>
          </div>
        </article>
      `;
    })
    .join('');

  if (animate) {
    applySmoothReveal(grid, '.icon-tile');
  }
}

function syncFilterButtons() {
  document.querySelectorAll('[data-lib-filter]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.getAttribute('data-lib-filter') === state.library);
  });
  document.querySelectorAll('[data-cat-filter]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.getAttribute('data-cat-filter') === state.category);
  });
  syncSlidingTabBar(document.getElementById('icon-library-filters'));
  syncSlidingTabBar(document.getElementById('icon-category-filters'));
}

function openInspector(icon) {
  const modal = document.getElementById('icon-inspector-modal');
  const body = document.getElementById('icon-inspector-body');
  const title = document.getElementById('icon-inspector-title');
  if (!modal || !body || !title) return;

  state.inspectedId = icon.id;
  const lib = getLibraryBySlug(icon.library);
  const svgCode = formatSvgMarkup(icon, state.size, state.color);

  title.textContent = icon.name;
  body.innerHTML = `
    <div class="grid-2" style="gap: var(--space-md);">
      <div style="padding: var(--space-2xl); border-radius: var(--radius-lg); background: #ffffff; border: 1px solid var(--color-border-subtle); display:flex; flex-direction:column; align-items:center; gap:var(--space-sm);">
        ${formatSvgMarkup(icon, Math.max(state.size, 36), state.color)}
        <span class="caption" style="color:#454745;">Light surface</span>
      </div>
      <div style="padding: var(--space-2xl); border-radius: var(--radius-lg); background: #0e0f0c; border: 1px solid var(--color-border-subtle); display:flex; flex-direction:column; align-items:center; gap:var(--space-sm);">
        ${formatSvgMarkup(icon, Math.max(state.size, 36), state.color === '#0e0f0c' ? '#9fe870' : state.color)}
        <span class="caption" style="color:#b8bdb5;">Dark surface</span>
      </div>
    </div>
    <div class="resource-meta-line">
      <span>Library: ${escapeHtml(lib ? lib.name : icon.library)}</span>
      <span>Category: ${escapeHtml(icon.category)}</span>
      <span>License: ${escapeHtml(lib ? lib.license : 'Open Source')}</span>
    </div>
    <p class="caption">Attribution: ${escapeHtml(lib ? lib.attribution : '')} — <a href="${escapeHtml(lib ? lib.url : '#')}" target="_blank" rel="noopener noreferrer" style="text-decoration:underline;">Official library</a></p>
    <pre class="code-block"><code>${escapeHtml(svgCode)}</code></pre>
    <div style="display:flex; flex-wrap:wrap; gap:var(--space-sm);">
      <button type="button" class="btn btn-primary btn-sm copy-morph-btn" id="inspector-copy-btn">
        <span class="copy-morph-icon" aria-hidden="true">
          <svg class="icon-copy" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>
          <svg class="icon-check" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
        </span>
        <span data-copy-label>Copy SVG markup</span>
      </button>
      <button type="button" class="btn btn-tertiary btn-sm" id="inspector-download-btn">Download .svg file</button>
    </div>
  `;

  const inspectorCopyBtn = body.querySelector('#inspector-copy-btn');
  inspectorCopyBtn?.addEventListener('click', () => {
    copyText(svgCode, `Copied ${icon.name} SVG markup`);
    flashCopyMorph(inspectorCopyBtn, 'Copied SVG');
  });
  body.querySelector('#inspector-download-btn')?.addEventListener('click', () => {
    downloadSvgFile(icon, state.size, state.color);
  });

  modal.classList.add('is-open');
  modal.setAttribute('aria-hidden', 'false');
}

function closeInspector() {
  const modal = document.getElementById('icon-inspector-modal');
  if (!modal) return;
  modal.classList.remove('is-open');
  modal.setAttribute('aria-hidden', 'true');
  state.inspectedId = null;
}

export async function initIconsPage(forceRefresh = false) {
  const grid = document.getElementById('icons-grid');
  if (!grid) return;

  let resolvedFromCache = false;
  const progress = createLoadingProgressBanner(grid, {
    label: 'Loading SVG icon catalog',
    cacheKey: 'icons',
    onUseCache: (snapshot) => {
      if (resolvedFromCache || !snapshot?.data) return;
      resolvedFromCache = true;
      progress.finish();
      state.libraries = snapshot.data.libraries || [];
      state.icons = snapshot.data.icons || [];
      showOfflineSnapshotNotice(grid, snapshot.savedAt, () => initIconsPage(true));
      syncFilterButtons();
      renderIconsGrid(true);
    },
  });

  try {
    const data = await loadIconsData(forceRefresh, (p) => {
      progress.update({
        ratio: p.ratio,
        stepLabel: 'Downloading SVG icon catalog...',
      });
    });
    progress.finish();
    if (data.__zenoOfflineFallback) {
      showOfflineSnapshotNotice(grid, data.__zenoSavedAt, () => initIconsPage(true));
      window.addEventListener('zeno:network-restored', () => initIconsPage(true), { once: true });
    } else {
      clearOfflineSnapshotNotice(grid);
    }
    state.libraries = data.libraries || [];
    state.icons = data.icons || [];

    // Restore auto-saved preferences
    const savedPrefs = readStoredJson(ICONS_PREFS_KEY, null);
    if (savedPrefs && typeof savedPrefs === 'object') {
      if (typeof savedPrefs.size === 'number' && savedPrefs.size >= 16 && savedPrefs.size <= 56) {
        state.size = savedPrefs.size;
      }
      if (typeof savedPrefs.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(savedPrefs.color)) {
        state.color = savedPrefs.color;
      }
      if (
        typeof savedPrefs.library === 'string' &&
        (savedPrefs.library === 'all' || state.libraries.some((l) => l.slug === savedPrefs.library))
      ) {
        state.library = savedPrefs.library;
      }
      if (
        typeof savedPrefs.category === 'string' &&
        (savedPrefs.category === 'all' || state.icons.some((i) => i.category === savedPrefs.category))
      ) {
        state.category = savedPrefs.category;
      }
    } else if (document.documentElement.getAttribute('data-theme') === 'dark') {
      state.color = '#f3f5f1';
    }

    const params = new URLSearchParams(window.location.search);
    if (params.get('q')) {
      state.query = params.get('q') || '';
      const searchInput = document.getElementById('icon-search-input');
      if (searchInput) searchInput.value = state.query;
    }
    if (params.get('library')) {
      const slug = params.get('library');
      if (state.libraries.some((lib) => lib.slug === slug)) {
        state.library = slug;
      }
    }

    // Populate category filter bar dynamically from real data
    const catBar = document.getElementById('icon-category-filters');
    if (catBar) {
      const categories = ['all', ...Array.from(new Set(state.icons.map((i) => i.category)))];
      catBar.innerHTML = categories
        .map(
          (cat) => `
          <button type="button" class="filter-tab ${cat === state.category ? 'is-active' : ''}" data-cat-filter="${escapeHtml(cat)}">
            ${cat === 'all' ? 'All categories' : escapeHtml(cat)}
          </button>
        `,
        )
        .join('');

      if (catBar.dataset.bound !== 'true') {
        catBar.dataset.bound = 'true';
        catBar.addEventListener('click', (event) => {
          const btn = event.target instanceof Element ? event.target.closest('[data-cat-filter]') : null;
          if (!btn) return;
          state.category = btn.getAttribute('data-cat-filter') || 'all';
          persistIconPrefs();
          syncFilterButtons();
          renderIconsGrid();
        });
      }
      initSlidingTabs(catBar.parentElement || document);
      requestAnimationFrame(() => syncSlidingTabBar(catBar, true));
    }

    // Library filter bar
    const libBar = document.getElementById('icon-library-filters');
    if (libBar && libBar.dataset.bound !== 'true') {
      libBar.dataset.bound = 'true';
      libBar.addEventListener('click', (event) => {
        const btn = event.target instanceof Element ? event.target.closest('[data-lib-filter]') : null;
        if (!btn) return;
        state.library = btn.getAttribute('data-lib-filter') || 'all';
        persistIconPrefs();
        syncFilterButtons();
        renderIconsGrid();
      });
    }

    // Search input
    const searchInput = document.getElementById('icon-search-input');
    if (searchInput && searchInput.dataset.bound !== 'true') {
      searchInput.dataset.bound = 'true';
      searchInput.addEventListener('input', () => {
        state.query = searchInput.value;
        renderIconsGrid(false);
      });
    }

    // Preview size slider
    const sizeSlider = document.getElementById('icon-size-slider');
    const sizeLabel = document.getElementById('icon-size-value');
    if (sizeSlider && sizeLabel) {
      sizeSlider.value = String(state.size);
      sizeLabel.textContent = `${state.size}px`;
      if (sizeSlider.dataset.bound !== 'true') {
        sizeSlider.dataset.bound = 'true';
        sizeSlider.addEventListener('input', () => {
          state.size = Number(sizeSlider.value);
          sizeLabel.textContent = `${state.size}px`;
          persistIconPrefs();
          updateLiveIconStyles();
        });
      }
    }

    // Color picker & presets
    const colorPicker = document.getElementById('icon-color-picker');
    const colorPresets = document.getElementById('icon-color-presets');
    const colorValueLabel = document.getElementById('icon-color-value');

    function setColor(nextHex, shouldSave = true) {
      state.color = nextHex;
      if (colorPicker) colorPicker.value = nextHex;
      if (colorValueLabel) colorValueLabel.textContent = nextHex.toUpperCase();
      document.querySelectorAll('#icon-color-presets .swatch-dot').forEach((dot) => {
        dot.classList.toggle('is-active', dot.getAttribute('data-color')?.toLowerCase() === nextHex.toLowerCase());
      });
      if (shouldSave) persistIconPrefs();
      updateLiveIconStyles();
    }

    if (colorPicker) {
      colorPicker.value = state.color;
      if (colorValueLabel) colorValueLabel.textContent = state.color.toUpperCase();
      document.querySelectorAll('#icon-color-presets .swatch-dot').forEach((dot) => {
        dot.classList.toggle('is-active', dot.getAttribute('data-color')?.toLowerCase() === state.color.toLowerCase());
      });
      if (colorPicker.dataset.bound !== 'true') {
        colorPicker.dataset.bound = 'true';
        colorPicker.addEventListener('input', () => setColor(colorPicker.value));
      }
    }
    if (colorPresets && colorPresets.dataset.bound !== 'true') {
      colorPresets.dataset.bound = 'true';
      colorPresets.addEventListener('click', (event) => {
        const dot = event.target instanceof Element ? event.target.closest('[data-color]') : null;
        if (!dot) return;
        const hex = dot.getAttribute('data-color');
        if (hex) setColor(hex);
      });
    }

    // Delegated clicks on icons grid
    if (grid.dataset.bound !== 'true') {
      grid.dataset.bound = 'true';
      grid.addEventListener('click', (event) => {
        const actionBtn = event.target instanceof Element ? event.target.closest('[data-action]') : null;
        if (!actionBtn) return;
        const tile = actionBtn.closest('[data-icon-id]');
        const id = tile?.getAttribute('data-icon-id');
        const icon = state.icons.find((item) => item.id === id);
        if (!icon) return;

        const action = actionBtn.getAttribute('data-action');
        if (action === 'copy-svg') {
          copyText(formatSvgMarkup(icon, state.size, state.color), `Copied ${icon.name} SVG markup`);
          flashCopyMorph(actionBtn, 'Copied');
        } else if (action === 'download-svg') {
          downloadSvgFile(icon, state.size, state.color);
        } else if (action === 'inspect') {
          openInspector(icon);
        }
      });
    }

    // Inspector modal close
    const inspectorModal = document.getElementById('icon-inspector-modal');
    const inspectorClose = document.getElementById('icon-inspector-close');
    if (inspectorModal && inspectorModal.dataset.bound !== 'true') {
      inspectorModal.dataset.bound = 'true';
      inspectorClose?.addEventListener('click', closeInspector);
      inspectorModal.addEventListener('click', (event) => {
        if (event.target === inspectorModal) closeInspector();
      });
      document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && state.inspectedId) closeInspector();
      });
    }

    // Render Official Libraries Directory
    const libGrid = document.getElementById('icon-libraries-grid');
    if (libGrid) {
      const itemsById = new Map();
      const cards = state.libraries.map((lib) => {
        const normalized = {
          id: lib.id,
          name: lib.name,
          category: 'Icons',
          subCategory: lib.attribution,
          description: lib.description,
          url: lib.url,
          secondaryUrl: lib.repoUrl,
          secondaryLabel: 'GitHub',
          license: lib.license,
          tags: lib.tags,
          addedDate: lib.addedDate,
        };
        itemsById.set(normalized.id, normalized);
        return renderResourceCardHtml(normalized, 'card-sage');
      });
      libGrid.innerHTML = cards.join('');
      applySmoothReveal(libGrid);
      bindFavoriteClicks(libGrid, itemsById);
    }

    syncFilterButtons();
    renderIconsGrid();
  } catch (err) {
    progress.finish();
    renderErrorState(grid, {
      title: 'Unable to load SVG icon catalog',
      message: getSafeErrorMessage(err, 'Unable to load icon data right now.'),
      onRetry: () => initIconsPage(true),
      secondaryHref: '/explore.html',
      secondaryLabel: 'Explore directory',
    });
  }
}
