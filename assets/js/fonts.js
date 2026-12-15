import { flashCopyMorph, syncSlidingTabBar } from './motion.js';
import {
  applySmoothReveal,
  bindFavoriteClicks,
  clearOfflineSnapshotNotice,
  copyText,
  createLoadingProgressBanner,
  escapeHtml,
  getSafeErrorMessage,
  loadFontsData,
  readStoredJson,
  renderErrorState,
  renderResourceCardHtml,
  showOfflineSnapshotNotice,
  showToast,
  writeStoredJson,
} from './resources.js';

const FONTS_PREFS_KEY = 'zeno-fonts-prefs-v1';
const loadedGoogleFonts = new Set(['Manrope', 'Inter', 'JetBrains Mono']);
let fontsSaveTimer = null;

const state = {
  fonts: [],
  resources: [],
  selectedFont: null,
  compareMode: false,
  headingFont: null,
  bodyFont: null,
  text: 'Design systems scale when typography, spacing, and contrast work together cleanly.',
  size: 36,
  weight: 600,
  lineHeight: 1.25,
  letterSpacing: -0.02,
  classificationFilter: 'all',
};

function persistFontPrefs() {
  if (fontsSaveTimer) window.clearTimeout(fontsSaveTimer);
  fontsSaveTimer = window.setTimeout(() => {
    writeStoredJson(FONTS_PREFS_KEY, {
      selectedFont: state.selectedFont?.name || null,
      compareMode: state.compareMode,
      headingFont: state.headingFont?.name || null,
      bodyFont: state.bodyFont?.name || null,
      text: state.text,
      size: state.size,
      weight: state.weight,
      lineHeight: state.lineHeight,
      letterSpacing: state.letterSpacing,
      classificationFilter: state.classificationFilter,
    });
  }, 150);
}

function isSafeGoogleFamilyParam(val) {
  return (
    typeof val === 'string' &&
    /^[A-Za-z0-9+:;,@._-]+$/.test(val) &&
    !val.includes('://') &&
    !/[\\/]/.test(val)
  );
}

function sanitizeFontToken(val, fallback = 'sans-serif') {
  const clean = String(val || '')
    .replace(/[^a-zA-Z0-9\s,-]/g, '')
    .trim();
  return clean || fallback;
}

function ensureFontLoaded(fontObj, statusEl, forceRetry = false) {
  if (!fontObj || loadedGoogleFonts.has(fontObj.name)) {
    if (statusEl) statusEl.textContent = '';
    return;
  }
  if (!isSafeGoogleFamilyParam(fontObj.googleFamily)) {
    return;
  }
  const linkId = `gf-${sanitizeFontToken(fontObj.id, 'font').replace(/\s+/g, '-')}`;
  const existing = document.getElementById(linkId);
  if (existing) {
    if (!forceRetry) return;
    existing.remove();
  }

  if (statusEl) statusEl.textContent = `Loading ${fontObj.name} from Google Fonts...`;

  const link = document.createElement('link');
  link.id = linkId;
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?family=${fontObj.googleFamily}&display=swap`;

  let settled = false;
  const slowTimer = window.setTimeout(() => {
    if (settled || !statusEl) return;
    statusEl.textContent = `Still fetching ${fontObj.name} — slower network detected, keeping fallback readable...`;
  }, 1300);

  const showFallback = () => {
    if (settled) return;
    settled = true;
    window.clearTimeout(slowTimer);
    if (statusEl) {
      statusEl.innerHTML = `Could not load ${escapeHtml(fontObj.name)} from Google Fonts. Showing system fallback (${escapeHtml(fontObj.fallback)}). <button type="button" class="btn btn-error-soft" data-retry-font style="margin-left:8px;">Retry</button>`;
      statusEl.querySelector('[data-retry-font]')?.addEventListener('click', () => {
        ensureFontLoaded(fontObj, statusEl, true);
      });
    }
  };

  const timeoutId = window.setTimeout(showFallback, 7000);

  link.onload = () => {
    if (settled) return;
    settled = true;
    window.clearTimeout(slowTimer);
    window.clearTimeout(timeoutId);
    loadedGoogleFonts.add(fontObj.name);
    if (statusEl) statusEl.textContent = '';
  };
  link.onerror = () => {
    window.clearTimeout(slowTimer);
    window.clearTimeout(timeoutId);
    showFallback();
  };
  document.head.appendChild(link);
}

function populateWeightOptions(fontObj) {
  const weightSelect = document.getElementById('font-weight-select');
  if (!weightSelect || !fontObj) return;
  const weights = fontObj.weights || [400, 600, 700];
  if (!weights.includes(state.weight)) {
    state.weight = weights.includes(600) ? 600 : weights[0];
  }
  weightSelect.innerHTML = weights
    .map((w) => `<option value="${w}" ${w === state.weight ? 'selected' : ''}>${w}</option>`)
    .join('');
}

function buildCssSnippet() {
  const font = state.selectedFont;
  if (!font) return '';

  if (state.compareMode && state.headingFont && state.bodyFont) {
    return `/* Heading & Body Pairing */
@import url('https://fonts.googleapis.com/css2?family=${state.headingFont.googleFamily}&family=${state.bodyFont.googleFamily}&display=swap');

h1, h2, h3 {
  font-family: '${state.headingFont.name}', ${state.headingFont.fallback};
  font-weight: ${Math.max(...state.headingFont.weights)};
  line-height: 1.1;
  letter-spacing: -0.025em;
}

body {
  font-family: '${state.bodyFont.name}', ${state.bodyFont.fallback};
  font-weight: 400;
  font-size: 16px;
  line-height: 1.6;
}`;
  }

  return `@import url('https://fonts.googleapis.com/css2?family=${font.googleFamily}&display=swap');

.typography-sample {
  font-family: '${font.name}', ${font.fallback};
  font-size: ${state.size}px;
  font-weight: ${state.weight};
  line-height: ${state.lineHeight};
  letter-spacing: ${state.letterSpacing}em;
}`;
}

function updatePreview() {
  const singleStage = document.getElementById('font-single-stage');
  const compareStage = document.getElementById('font-compare-stage');
  const cssCodeEl = document.getElementById('font-css-code');
  const statusEl = document.getElementById('font-load-status');

  if (!state.selectedFont) return;

  if (state.compareMode && state.headingFont && state.bodyFont) {
    ensureFontLoaded(state.headingFont, statusEl);
    ensureFontLoaded(state.bodyFont, statusEl);

    if (singleStage) singleStage.hidden = true;
    if (compareStage) {
      compareStage.hidden = false;
      const headPreview = compareStage.querySelector('#compare-heading-preview');
      const bodyPreview = compareStage.querySelector('#compare-body-preview');
      const metaPreview = compareStage.querySelector('#compare-meta-label');

      if (headPreview) {
        headPreview.style.fontFamily = `'${state.headingFont.name}', ${state.headingFont.fallback}`;
        headPreview.style.fontWeight = String(Math.max(...state.headingFont.weights));
        headPreview.textContent = state.text || 'Build resilient interfaces with clear hierarchy.';
      }
      if (bodyPreview) {
        bodyPreview.style.fontFamily = `'${state.bodyFont.name}', ${state.bodyFont.fallback}`;
        bodyPreview.style.lineHeight = String(Math.max(1.4, state.lineHeight));
      }
      if (metaPreview) {
        metaPreview.textContent = `Heading: ${state.headingFont.name} (${Math.max(...state.headingFont.weights)}), Body: ${state.bodyFont.name} (400)`;
      }
    }
  } else {
    ensureFontLoaded(state.selectedFont, statusEl);
    if (compareStage) compareStage.hidden = true;
    if (singleStage) {
      singleStage.hidden = false;
      const sampleEl = singleStage.querySelector('#font-preview-text');
      const metaEl = singleStage.querySelector('#font-preview-meta');
      if (sampleEl) {
        sampleEl.style.fontFamily = `'${state.selectedFont.name}', ${state.selectedFont.fallback}`;
        sampleEl.style.fontSize = `${state.size}px`;
        sampleEl.style.fontWeight = String(state.weight);
        sampleEl.style.lineHeight = String(state.lineHeight);
        sampleEl.style.letterSpacing = `${state.letterSpacing}em`;
        sampleEl.textContent = state.text || 'Type custom preview text above.';
      }
      if (metaEl) {
        metaEl.textContent = `${state.selectedFont.name} (${state.selectedFont.classification}) — Weight ${state.weight}, ${state.size}px, line-height ${state.lineHeight}, ${state.selectedFont.license}`;
      }
    }
  }

  if (cssCodeEl) {
    cssCodeEl.textContent = buildCssSnippet();
  }
}

function renderFontsGallery() {
  const gallery = document.getElementById('fonts-gallery-grid');
  if (!gallery) return;

  const list =
    state.classificationFilter === 'all'
      ? state.fonts
      : state.fonts.filter((f) => f.classification === state.classificationFilter);

  const itemsById = new Map();

  const scheduleGalleryFonts = () => {
    list.forEach((font, idx) => {
      window.setTimeout(() => ensureFontLoaded(font, null), idx * 45);
    });
  };
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(scheduleGalleryFonts, { timeout: 450 });
  } else {
    window.setTimeout(scheduleGalleryFonts, 120);
  }

  gallery.innerHTML = list
    .map((font) => {
      const favObj = {
        id: font.id,
        name: font.name,
        category: 'Fonts & Typography',
        subCategory: font.classification,
        description: font.description,
        url: font.url,
        license: font.license,
        tags: font.tags,
      };
      itemsById.set(font.id, favObj);

      return `
        <article class="card card-white resource-card" data-font-card="${escapeHtml(font.name)}">
          <div class="field-group" style="gap: var(--space-sm);">
            <div class="resource-card-top">
              <div>
                <h3 class="heading-card">${escapeHtml(font.name)}</h3>
                <div class="resource-meta-line" style="margin-top: 4px;">
                  <span>${escapeHtml(font.classification)}</span>
                  <span class="tabular-nums">${font.weights.length} weights</span>
                  <span>Pairs with ${escapeHtml(font.recommendedPair)}</span>
                </div>
              </div>
              <button type="button" class="fav-toggle-btn" data-fav-id="${escapeHtml(font.id)}" aria-label="Save ${escapeHtml(font.name)} to favorites">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>
              </button>
            </div>
            <p style="font-family: '${escapeHtml(sanitizeFontToken(font.name, 'Inter'))}', ${escapeHtml(sanitizeFontToken(font.fallback, 'sans-serif'))}; font-size: 1.5rem; font-weight: 600; line-height: 1.25; margin: var(--space-sm) 0; color: var(--color-ink);">
              The quick brown fox jumps over 0123456789
            </p>
            <p class="body-sm">${escapeHtml(font.description)}</p>
          </div>
          <div class="resource-card-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-load-font="${escapeHtml(font.name)}">Test in previewer</button>
            <a href="${escapeHtml(font.url)}" target="_blank" rel="noopener noreferrer" class="text-link">Google Fonts</a>
          </div>
        </article>
      `;
    })
    .join('');

  applySmoothReveal(gallery);
  bindFavoriteClicks(gallery, itemsById);

  gallery.querySelectorAll('[data-load-font]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const name = btn.getAttribute('data-load-font');
      const found = state.fonts.find((f) => f.name === name);
      if (!found) return;
      state.selectedFont = found;
      state.compareMode = false;
      const select = document.getElementById('font-family-select');
      if (select) select.value = found.name;
      syncModeControls();
      populateWeightOptions(found);
      updatePreview();
      document.getElementById('font-previewer-section')?.scrollIntoView({ behavior: 'smooth' });
      showToast(`Loaded ${found.name} in previewer`);
    });
  });
}

function syncModeControls() {
  const singleControls = document.getElementById('font-single-controls');
  const compareControls = document.getElementById('font-compare-controls');
  const singleBtn = document.getElementById('mode-single-btn');
  const compareBtn = document.getElementById('mode-compare-btn');

  if (singleControls && compareControls) {
    if (state.compareMode) {
      singleControls.hidden = true;
      compareControls.hidden = false;
      compareControls.style.opacity = '0';
      compareControls.style.transform = 'translate3d(0, 4px, 0)';
      requestAnimationFrame(() => {
        compareControls.style.transition = 'opacity 200ms ease, transform 200ms cubic-bezier(0.16, 1, 0.3, 1)';
        compareControls.style.opacity = '1';
        compareControls.style.transform = 'translate3d(0, 0, 0)';
      });
    } else {
      compareControls.hidden = true;
      singleControls.hidden = false;
      singleControls.style.opacity = '0';
      singleControls.style.transform = 'translate3d(0, 4px, 0)';
      requestAnimationFrame(() => {
        singleControls.style.transition = 'opacity 200ms ease, transform 200ms cubic-bezier(0.16, 1, 0.3, 1)';
        singleControls.style.opacity = '1';
        singleControls.style.transform = 'translate3d(0, 0, 0)';
      });
    }
  }

  singleBtn?.classList.toggle('is-active', !state.compareMode);
  compareBtn?.classList.toggle('is-active', state.compareMode);
  const modeBar = singleBtn?.closest('[data-sliding-tabs]');
  if (modeBar) syncSlidingTabBar(modeBar);
}

export async function initFontsPage(forceRefresh = false) {
  const familySelect = document.getElementById('font-family-select');
  const galleryGrid = document.getElementById('fonts-gallery-grid');
  if (!familySelect) return;

  const progress = createLoadingProgressBanner(galleryGrid || familySelect, {
    label: 'Loading typography catalog',
    cacheKey: 'fonts',
  });

  try {
    const data = await loadFontsData(forceRefresh, (p) => {
      progress.update({ ratio: p.ratio, stepLabel: 'Downloading font families & guides...' });
    });
    progress.finish();
    if (data.__zenoOfflineFallback && galleryGrid) {
      showOfflineSnapshotNotice(galleryGrid, data.__zenoSavedAt, () => initFontsPage(true));
      window.addEventListener('zeno:network-restored', () => initFontsPage(true), { once: true });
    } else if (galleryGrid) {
      clearOfflineSnapshotNotice(galleryGrid);
    }
    state.fonts = data.googleFonts || [];
    state.resources = data.resources || [];

    const saved = readStoredJson(FONTS_PREFS_KEY, null);
    if (saved && typeof saved === 'object') {
      if (typeof saved.text === 'string' && saved.text.trim()) state.text = saved.text;
      if (typeof saved.size === 'number' && saved.size >= 14 && saved.size <= 96) state.size = saved.size;
      if (typeof saved.weight === 'number') state.weight = saved.weight;
      if (typeof saved.lineHeight === 'number' && saved.lineHeight >= 0.9 && saved.lineHeight <= 2.4) {
        state.lineHeight = saved.lineHeight;
      }
      if (typeof saved.letterSpacing === 'number' && saved.letterSpacing >= -0.1 && saved.letterSpacing <= 0.3) {
        state.letterSpacing = saved.letterSpacing;
      }
      if (typeof saved.compareMode === 'boolean') state.compareMode = saved.compareMode;
      if (typeof saved.classificationFilter === 'string') state.classificationFilter = saved.classificationFilter;
    }

    const params = new URLSearchParams(window.location.search);
    const requestedFont = params.get('font');
    const savedFontName = saved && typeof saved.selectedFont === 'string' ? saved.selectedFont : null;
    state.selectedFont =
      state.fonts.find((f) => f.name.toLowerCase() === (requestedFont || '').toLowerCase()) ||
      state.fonts.find((f) => f.name === savedFontName) ||
      state.fonts[0];

    const savedHeading = saved && typeof saved.headingFont === 'string' ? saved.headingFont : null;
    const savedBody = saved && typeof saved.bodyFont === 'string' ? saved.bodyFont : null;
    state.headingFont =
      state.fonts.find((f) => f.name === savedHeading) ||
      state.fonts.find((f) => f.name === 'Manrope') ||
      state.fonts[0];
    state.bodyFont =
      state.fonts.find((f) => f.name === savedBody) ||
      state.fonts.find((f) => f.name === 'Inter') ||
      state.fonts[1] ||
      state.fonts[0];

    const optionsHtml = state.fonts
      .map((f) => `<option value="${escapeHtml(f.name)}">${escapeHtml(f.name)} (${escapeHtml(f.classification)})</option>`)
      .join('');

    familySelect.innerHTML = optionsHtml;
    familySelect.value = state.selectedFont.name;

    const headingSelect = document.getElementById('compare-heading-select');
    const bodySelect = document.getElementById('compare-body-select');
    if (headingSelect) {
      headingSelect.innerHTML = optionsHtml;
      headingSelect.value = state.headingFont.name;
      if (headingSelect.dataset.bound !== 'true') {
        headingSelect.dataset.bound = 'true';
        headingSelect.addEventListener('change', () => {
          state.headingFont = state.fonts.find((f) => f.name === headingSelect.value) || state.headingFont;
          persistFontPrefs();
          updatePreview();
        });
      }
    }
    if (bodySelect) {
      bodySelect.innerHTML = optionsHtml;
      bodySelect.value = state.bodyFont.name;
      if (bodySelect.dataset.bound !== 'true') {
        bodySelect.dataset.bound = 'true';
        bodySelect.addEventListener('change', () => {
          state.bodyFont = state.fonts.find((f) => f.name === bodySelect.value) || state.bodyFont;
          persistFontPrefs();
          updatePreview();
        });
      }
    }

    if (familySelect.dataset.bound !== 'true') {
      familySelect.dataset.bound = 'true';
      familySelect.addEventListener('change', () => {
        const found = state.fonts.find((f) => f.name === familySelect.value);
        if (found) {
          state.selectedFont = found;
          populateWeightOptions(found);
          persistFontPrefs();
          updatePreview();
        }
      });
    }

    const textInput = document.getElementById('font-sample-input');
    if (textInput) {
      textInput.value = state.text;
      if (textInput.dataset.bound !== 'true') {
        textInput.dataset.bound = 'true';
        textInput.addEventListener('input', () => {
          state.text = textInput.value;
          persistFontPrefs();
          updatePreview();
        });
      }
    }

    document.querySelectorAll('[data-sample-preset]').forEach((btn) => {
      if (btn.dataset.bound === 'true') return;
      btn.dataset.bound = 'true';
      btn.addEventListener('click', () => {
        const preset = btn.getAttribute('data-sample-preset') || '';
        state.text = preset;
        if (textInput) textInput.value = preset;
        persistFontPrefs();
        updatePreview();
      });
    });

    const sizeSlider = document.getElementById('font-size-slider');
    const sizeVal = document.getElementById('font-size-value');
    if (sizeSlider) {
      sizeSlider.value = String(state.size);
      if (sizeVal) sizeVal.textContent = `${state.size}px`;
      if (sizeSlider.dataset.bound !== 'true') {
        sizeSlider.dataset.bound = 'true';
        sizeSlider.addEventListener('input', () => {
          state.size = Number(sizeSlider.value);
          if (sizeVal) sizeVal.textContent = `${state.size}px`;
          persistFontPrefs();
          updatePreview();
        });
      }
    }

    const weightSelect = document.getElementById('font-weight-select');
    if (weightSelect && weightSelect.dataset.bound !== 'true') {
      weightSelect.dataset.bound = 'true';
      weightSelect.addEventListener('change', () => {
        state.weight = Number(weightSelect.value);
        persistFontPrefs();
        updatePreview();
      });
    }

    const lhSlider = document.getElementById('font-lh-slider');
    const lhVal = document.getElementById('font-lh-value');
    if (lhSlider) {
      lhSlider.value = String(state.lineHeight);
      if (lhVal) lhVal.textContent = state.lineHeight.toFixed(2);
      if (lhSlider.dataset.bound !== 'true') {
        lhSlider.dataset.bound = 'true';
        lhSlider.addEventListener('input', () => {
          state.lineHeight = Number(lhSlider.value);
          if (lhVal) lhVal.textContent = state.lineHeight.toFixed(2);
          persistFontPrefs();
          updatePreview();
        });
      }
    }

    const lsSlider = document.getElementById('font-ls-slider');
    const lsVal = document.getElementById('font-ls-value');
    if (lsSlider) {
      lsSlider.value = String(state.letterSpacing);
      if (lsVal) lsVal.textContent = `${state.letterSpacing.toFixed(3)}em`;
      if (lsSlider.dataset.bound !== 'true') {
        lsSlider.dataset.bound = 'true';
        lsSlider.addEventListener('input', () => {
          state.letterSpacing = Number(lsSlider.value);
          if (lsVal) lsVal.textContent = `${state.letterSpacing.toFixed(3)}em`;
          persistFontPrefs();
          updatePreview();
        });
      }
    }

    const singleBtn = document.getElementById('mode-single-btn');
    if (singleBtn && singleBtn.dataset.bound !== 'true') {
      singleBtn.dataset.bound = 'true';
      singleBtn.addEventListener('click', () => {
        state.compareMode = false;
        syncModeControls();
        persistFontPrefs();
        updatePreview();
      });
    }

    const compareBtn = document.getElementById('mode-compare-btn');
    if (compareBtn && compareBtn.dataset.bound !== 'true') {
      compareBtn.dataset.bound = 'true';
      compareBtn.addEventListener('click', () => {
        state.compareMode = true;
        syncModeControls();
        persistFontPrefs();
        updatePreview();
      });
    }

    const copyBtn = document.getElementById('copy-font-css-btn');
    if (copyBtn && copyBtn.dataset.bound !== 'true') {
      copyBtn.dataset.bound = 'true';
      copyBtn.addEventListener('click', () => {
        const snippet = buildCssSnippet();
        if (!snippet.trim()) {
          showToast('Select a font before copying CSS', { type: 'error' });
          return;
        }
        copyText(snippet, 'Copied font CSS declaration');
        flashCopyMorph(copyBtn, 'Copied CSS');
      });
    }

    // Classification filters for gallery
    let classBar = null;
    document.querySelectorAll('[data-font-class-filter]').forEach((btn) => {
      if (!classBar) classBar = btn.closest('[data-sliding-tabs]');
      btn.classList.toggle('is-active', btn.getAttribute('data-font-class-filter') === state.classificationFilter);
      if (btn.dataset.bound === 'true') return;
      btn.dataset.bound = 'true';
      btn.addEventListener('click', () => {
        state.classificationFilter = btn.getAttribute('data-font-class-filter') || 'all';
        document.querySelectorAll('[data-font-class-filter]').forEach((b) => {
          b.classList.toggle('is-active', b === btn);
        });
        if (classBar) syncSlidingTabBar(classBar);
        persistFontPrefs();
        renderFontsGallery();
      });
    });
    if (classBar) requestAnimationFrame(() => syncSlidingTabBar(classBar, true));

    // Render Typography Resources Directory
    const resGrid = document.getElementById('typography-resources-grid');
    if (resGrid) {
      const itemsById = new Map();
      resGrid.innerHTML = state.resources
        .map((r) => {
          itemsById.set(r.id, r);
          return renderResourceCardHtml(r, 'card-sage');
        })
        .join('');
      applySmoothReveal(resGrid);
      bindFavoriteClicks(resGrid, itemsById);
    }

    populateWeightOptions(state.selectedFont);
    syncModeControls();
    updatePreview();
    renderFontsGallery();
  } catch (err) {
    progress.finish();
    const gallery = document.getElementById('fonts-gallery-grid');
    renderErrorState(gallery || document.getElementById('font-single-stage'), {
      title: 'Unable to load typography catalog',
      message: getSafeErrorMessage(err, 'Unable to load font data right now.'),
      onRetry: () => initFontsPage(true),
      secondaryHref: '/explore.html',
      secondaryLabel: 'Explore directory',
    });
  }
}
