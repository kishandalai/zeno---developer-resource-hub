import { restoreFavoriteAt, toggleFavorite } from './favorites.js';
import { animateNumber, emitParticles } from './motion.js';
import {
  applySmoothReveal,
  bindFavoriteClicks,
  clearOfflineSnapshotNotice,
  copyText,
  createLoadingProgressBanner,
  escapeHtml,
  getSafeErrorMessage,
  loadColorsData,
  readStoredJson,
  renderErrorState,
  renderResourceCardHtml,
  showOfflineSnapshotNotice,
  showToast,
  writeStoredJson,
} from './resources.js';

const COLORS_PREFS_KEY = 'zeno-colors-prefs-v1';
let colorsSaveTimer = null;

function saveColorsPrefs(partial) {
  if (colorsSaveTimer) window.clearTimeout(colorsSaveTimer);
  colorsSaveTimer = window.setTimeout(() => {
    const current = readStoredJson(COLORS_PREFS_KEY, {});
    writeStoredJson(COLORS_PREFS_KEY, { ...(current && typeof current === 'object' ? current : {}), ...partial });
  }, 150);
}

/* ==========================================================================
   Accurate Color Math (HEX, RGB, HSL, W3C Relative Luminance & WCAG Ratio)
   ========================================================================== */

export function normalizeHex(input) {
  const cleaned = String(input || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return (
      '#' +
      cleaned
        .split('')
        .map((c) => c + c)
        .join('')
        .toUpperCase()
    );
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return '#' + cleaned.toUpperCase();
  }
  return null;
}

export function hexToRgb(hex) {
  const norm = normalizeHex(hex);
  if (!norm) return null;
  const num = parseInt(norm.slice(1), 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgbToHex(r, g, b) {
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  const toHex = (v) => clamp(v).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h *= 60;
  }

  return {
    h: Math.round(h) % 360,
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}

export function hslToRgb(h, s, l) {
  const hn = (((h % 360) + 360) % 360) / 360;
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const ln = Math.max(0, Math.min(100, l)) / 100;

  if (sn === 0) {
    const val = Math.round(ln * 255);
    return { r: val, g: val, b: val };
  }

  const hue2rgb = (p, q, t) => {
    let tn = t;
    if (tn < 0) tn += 1;
    if (tn > 1) tn -= 1;
    if (tn < 1 / 6) return p + (q - p) * 6 * tn;
    if (tn < 1 / 2) return q;
    if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6;
    return p;
  };

  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;

  return {
    r: Math.round(hue2rgb(p, q, hn + 1 / 3) * 255),
    g: Math.round(hue2rgb(p, q, hn) * 255),
    b: Math.round(hue2rgb(p, q, hn - 1 / 3) * 255),
  };
}

export function hslToHex(h, s, l) {
  const { r, g, b } = hslToRgb(h, s, l);
  return rgbToHex(r, g, b);
}

export function hexToHsl(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  return rgbToHsl(rgb.r, rgb.g, rgb.b);
}

export function relativeLuminance(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0;
  const linearize = (channel) => {
    const sRGB = channel / 255;
    return sRGB <= 0.03928 ? sRGB / 12.92 : Math.pow((sRGB + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * linearize(rgb.r) + 0.7152 * linearize(rgb.g) + 0.0722 * linearize(rgb.b);
}

export function calculateContrastRatio(fgHex, bgHex) {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function getReadableTextColor(bgHex) {
  const onDark = calculateContrastRatio('#FFFFFF', bgHex);
  const onLight = calculateContrastRatio('#0E0F0C', bgHex);
  return onLight >= onDark ? '#0E0F0C' : '#FFFFFF';
}

/* ==========================================================================
   Palette Generator State & Algorithms
   ========================================================================== */

const paletteState = {
  mode: 'complementary',
  seed: '#9FE870',
  swatches: [
    { hex: '#9FE870', locked: false },
    { hex: '#E8EBE6', locked: false },
    { hex: '#163300', locked: false },
    { hex: '#454745', locked: false },
    { hex: '#0E0F0C', locked: false },
  ],
};

function generateHarmonyColors(mode, seedHex) {
  const base = hexToHsl(seedHex) || { h: 96, s: 72, l: 67 };
  const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

  if (mode === 'random') {
    const h = rand(0, 359);
    const s = rand(45, 82);
    return [
      hslToHex(h, s, rand(52, 68)),
      hslToHex((h + 24) % 360, Math.max(12, s - 45), rand(88, 95)),
      hslToHex((h + 180) % 360, Math.min(85, s), rand(42, 58)),
      hslToHex(h, Math.min(75, s), rand(18, 28)),
      hslToHex(h, 14, rand(6, 12)),
    ];
  }

  if (mode === 'complementary') {
    const comp = (base.h + 180) % 360;
    return [
      hslToHex(base.h, base.s, base.l),
      hslToHex(base.h, Math.max(14, base.s - 30), Math.min(94, base.l + 24)),
      hslToHex(base.h, Math.min(90, base.s + 6), Math.max(16, base.l - 38)),
      hslToHex(comp, Math.max(35, base.s - 8), Math.min(72, Math.max(36, base.l))),
      hslToHex(comp, Math.max(20, base.s - 20), Math.max(12, base.l - 42)),
    ];
  }

  if (mode === 'analogous') {
    return [
      hslToHex((base.h - 40 + 360) % 360, base.s, Math.min(76, Math.max(28, base.l + 4))),
      hslToHex((base.h - 20 + 360) % 360, base.s, Math.min(82, Math.max(34, base.l + 10))),
      hslToHex(base.h, base.s, base.l),
      hslToHex((base.h + 20) % 360, base.s, Math.max(22, base.l - 12)),
      hslToHex((base.h + 40) % 360, Math.max(24, base.s - 10), Math.max(14, base.l - 28)),
    ];
  }

  if (mode === 'monochromatic') {
    return [
      hslToHex(base.h, Math.max(12, base.s - 28), 92),
      hslToHex(base.h, Math.max(24, base.s - 10), 76),
      hslToHex(base.h, base.s, Math.min(64, Math.max(40, base.l))),
      hslToHex(base.h, Math.min(92, base.s + 6), 28),
      hslToHex(base.h, Math.min(92, base.s + 10), 12),
    ];
  }

  // Triadic
  return [
    hslToHex(base.h, base.s, base.l),
    hslToHex(base.h, Math.max(14, base.s - 35), 92),
    hslToHex((base.h + 120) % 360, Math.max(40, base.s - 6), Math.min(68, Math.max(36, base.l))),
    hslToHex((base.h + 240) % 360, Math.max(40, base.s - 6), Math.min(64, Math.max(32, base.l - 6))),
    hslToHex(base.h, 24, 11),
  ];
}

function buildPaletteCss() {
  return `:root {\n${paletteState.swatches
    .map((sw, idx) => `  --palette-${idx + 1}: ${sw.hex};`)
    .join('\n')}\n}`;
}

function renderPalette() {
  const container = document.getElementById('palette-columns');
  const cssPreview = document.getElementById('palette-css-code');
  if (!container) return;

  container.innerHTML = paletteState.swatches
    .map((sw, idx) => {
      const ink = getReadableTextColor(sw.hex);
      const rgb = hexToRgb(sw.hex);
      const hsl = hexToHsl(sw.hex);
      const lockSvg = sw.locked
        ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>'
        : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>';

      return `
        <div class="palette-col" style="background-color:${escapeHtml(sw.hex)}; color:${ink};" data-swatch-idx="${idx}">
          <div class="palette-col-actions">
            <button type="button" class="swatch-ctrl-btn" data-swatch-action="lock" aria-label="${sw.locked ? 'Unlock color' : 'Lock color'}" title="${sw.locked ? 'Locked' : 'Click to lock'}">
              ${lockSvg}
            </button>
            <input type="color" value="${escapeHtml(sw.hex)}" data-swatch-color="${idx}" aria-label="Pick custom color ${idx + 1}" style="width:40px; height:40px; border:1px solid currentColor; border-radius:9999px; background:transparent; cursor:pointer;" />
          </div>
          <div style="display:flex; flex-direction:column; gap:4px;">
            <button type="button" class="swatch-hex-btn" data-swatch-action="copy" title="Copy HEX">${escapeHtml(sw.hex)}</button>
            <span class="caption tabular-nums" style="color:inherit; opacity:0.8;">rgb(${rgb.r}, ${rgb.g}, ${rgb.b})</span>
            <span class="caption tabular-nums" style="color:inherit; opacity:0.8;">hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)</span>
          </div>
        </div>
      `;
    })
    .join('');

  if (cssPreview) {
    cssPreview.textContent = buildPaletteCss();
  }
}

function regeneratePalette() {
  if (paletteState.mode === 'random') {
    const randomSeed = hslToHex(Math.floor(Math.random() * 360), 68, 56);
    paletteState.seed = randomSeed;
    const seedInput = document.getElementById('palette-seed-color');
    if (seedInput) seedInput.value = randomSeed;
  }
  const nextColors = generateHarmonyColors(paletteState.mode, paletteState.seed);
  paletteState.swatches = paletteState.swatches.map((sw, idx) =>
    sw.locked ? sw : { hex: nextColors[idx], locked: false },
  );
  renderPalette();
}

/* ==========================================================================
   Gradient Generator State
   ========================================================================== */

const gradientState = {
  type: 'linear',
  angle: 135,
  stops: [
    { color: '#9FE870', position: 0 },
    { color: '#E2F6D5', position: 52 },
    { color: '#163300', position: 100 },
  ],
};

function buildGradientCss() {
  const ordered = [...gradientState.stops].sort((a, b) => a.position - b.position);
  const stopStr = ordered.map((s) => `${s.color} ${s.position}%`).join(', ');
  if (gradientState.type === 'radial') {
    return `background: radial-gradient(circle, ${stopStr});`;
  }
  return `background: linear-gradient(${gradientState.angle}deg, ${stopStr});`;
}

function renderGradient() {
  const preview = document.getElementById('gradient-preview');
  const codeEl = document.getElementById('gradient-css-code');
  const stopsEl = document.getElementById('gradient-stops-list');
  const angleWrap = document.getElementById('gradient-angle-wrap');

  const css = buildGradientCss();
  if (preview) {
    preview.setAttribute('style', css);
  }
  if (codeEl) {
    codeEl.textContent = css;
  }
  if (angleWrap) {
    const isRadial = gradientState.type === 'radial';
    angleWrap.classList.toggle('is-collapsed', isRadial);
    angleWrap.setAttribute('aria-hidden', isRadial ? 'true' : 'false');
  }
  if (stopsEl) {
    stopsEl.innerHTML = gradientState.stops
      .map(
        (stop, idx) => `
        <div class="gradient-stop-row" data-stop-idx="${idx}">
          <input type="color" class="color-input-swatch" value="${escapeHtml(stop.color)}" data-stop-field="color" aria-label="Stop ${idx + 1} color" />
          <div class="gradient-stop-hex-cell">
            <input type="text" class="input mono" value="${escapeHtml(stop.color)}" data-stop-field="hex" aria-label="Stop ${idx + 1} HEX" style="min-height:44px;" />
            <span class="field-feedback is-error" data-stop-error hidden></span>
          </div>
          <div class="stop-slider-wrap">
            <input type="range" class="range-slider" min="0" max="100" value="${stop.position}" data-stop-field="position" aria-label="Stop ${idx + 1} position" />
          </div>
          <span class="body-sm-strong tabular-nums">${stop.position}%</span>
          <button type="button" class="icon-btn" data-remove-stop="${idx}" aria-label="Remove stop ${idx + 1}" ${gradientState.stops.length <= 2 ? 'disabled style="opacity:0.4; cursor:not-allowed;"' : ''}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
          </button>
        </div>
      `,
      )
      .join('');
  }
}

/* ==========================================================================
   Color Converter
   ========================================================================== */

function initConverter(initialHex = '#9FE870') {
  const picker = document.getElementById('conv-picker');
  const hexInput = document.getElementById('conv-hex');
  const rgbInput = document.getElementById('conv-rgb');
  const hslInput = document.getElementById('conv-hsl');
  const preview = document.getElementById('conv-preview');
  const feedbackMap = new Map([
    [hexInput, document.getElementById('conv-hex-feedback')],
    [rgbInput, document.getElementById('conv-rgb-feedback')],
    [hslInput, document.getElementById('conv-hsl-feedback')],
  ]);

  if (!hexInput || !rgbInput || !hslInput) return;

  let lastValidHex = normalizeHex(initialHex) || '#9FE870';

  function clearInvalid() {
    [hexInput, rgbInput, hslInput].forEach((el) => {
      el.classList.remove('is-invalid');
      el.removeAttribute('aria-invalid');
      const fb = feedbackMap.get(el);
      if (fb) {
        fb.textContent = '';
        fb.className = 'field-feedback status-line-reserve';
      }
    });
  }

  function markInvalid(el, message) {
    clearInvalid();
    el.classList.add('is-invalid');
    el.setAttribute('aria-invalid', 'true');
    const fb = feedbackMap.get(el);
    if (fb) {
      fb.textContent = message;
      fb.className = 'field-feedback status-line-reserve is-error';
    }
  }

  function applyColor(hex, source) {
    const norm = normalizeHex(hex);
    if (!norm) return;
    lastValidHex = norm;
    const rgb = hexToRgb(norm);
    const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);

    clearInvalid();
    if (picker && source !== 'picker') picker.value = norm;
    if (source !== 'hex') hexInput.value = norm;
    if (source !== 'rgb') rgbInput.value = `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;
    if (source !== 'hsl') hslInput.value = `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)`;
    if (preview) {
      preview.style.backgroundColor = norm;
      preview.style.color = getReadableTextColor(norm);
      preview.textContent = norm;
    }
    if (source !== 'init') {
      saveColorsPrefs({ converterHex: norm });
    }
  }

  picker?.addEventListener('input', () => applyColor(picker.value, 'picker'));

  hexInput.addEventListener('input', () => {
    const norm = normalizeHex(hexInput.value);
    if (norm) {
      applyColor(norm, 'hex');
    } else {
      markInvalid(hexInput, 'Enter a valid 3-digit or 6-digit HEX code (e.g. #9FE870).');
    }
  });

  hexInput.addEventListener('blur', () => {
    const norm = normalizeHex(hexInput.value);
    if (norm) {
      hexInput.value = norm;
      clearInvalid();
    } else {
      applyColor(lastValidHex, 'init');
    }
  });

  rgbInput.addEventListener('input', () => {
    const match = rgbInput.value.match(/(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/);
    if (!match) {
      markInvalid(rgbInput, 'Enter RGB as "rgb(159, 232, 112)" or "159, 232, 112".');
      return;
    }
    const [r, g, b] = [Number(match[1]), Number(match[2]), Number(match[3])];
    if (r > 255 || g > 255 || b > 255) {
      markInvalid(rgbInput, 'RGB channels must be between 0 and 255.');
      return;
    }
    applyColor(rgbToHex(r, g, b), 'rgb');
  });

  hslInput.addEventListener('input', () => {
    const match = hslInput.value.match(/(\d{1,3})\s*,\s*(\d{1,3})%?\s*,\s*(\d{1,3})%?/);
    if (!match) {
      markInvalid(hslInput, 'Enter HSL as "hsl(96, 72%, 67%)" or "96, 72, 67".');
      return;
    }
    const [h, s, l] = [Number(match[1]), Number(match[2]), Number(match[3])];
    if (h > 360 || s > 100 || l > 100) {
      markInvalid(hslInput, 'HSL values must be H: 0–360, S: 0–100%, L: 0–100%.');
      return;
    }
    applyColor(hslToHex(h, s, l), 'hsl');
  });

  document.getElementById('copy-conv-hex')?.addEventListener('click', () => {
    if (hexInput.classList.contains('is-invalid') || !normalizeHex(hexInput.value)) {
      showToast('Enter a valid HEX value before copying', { type: 'error' });
      hexInput.focus();
      return;
    }
    copyText(hexInput.value, 'Copied HEX value');
  });
  document.getElementById('copy-conv-rgb')?.addEventListener('click', () => {
    if (rgbInput.classList.contains('is-invalid') || !rgbInput.value.trim()) {
      showToast('Enter a valid RGB value before copying', { type: 'error' });
      rgbInput.focus();
      return;
    }
    copyText(rgbInput.value, 'Copied RGB value');
  });
  document.getElementById('copy-conv-hsl')?.addEventListener('click', () => {
    if (hslInput.classList.contains('is-invalid') || !hslInput.value.trim()) {
      showToast('Enter a valid HSL value before copying', { type: 'error' });
      hslInput.focus();
      return;
    }
    copyText(hslInput.value, 'Copied HSL value');
  });

  applyColor(lastValidHex, 'init');
}

/* ==========================================================================
   WCAG Contrast Checker
   ========================================================================== */

function initContrastChecker(initialFg = '#0E0F0C', initialBg = '#9FE870') {
  const fgPicker = document.getElementById('contrast-fg-picker');
  const fgInput = document.getElementById('contrast-fg-hex');
  const fgFeedback = document.getElementById('contrast-fg-feedback');
  const bgPicker = document.getElementById('contrast-bg-picker');
  const bgInput = document.getElementById('contrast-bg-hex');
  const bgFeedback = document.getElementById('contrast-bg-feedback');
  const swapBtn = document.getElementById('contrast-swap-btn');
  const ratioEl = document.getElementById('contrast-ratio-output');
  const specimen = document.getElementById('contrast-specimen');

  if (!fgInput || !bgInput || !ratioEl) return;

  let fg = normalizeHex(initialFg) || '#0E0F0C';
  let bg = normalizeHex(initialBg) || '#9FE870';

  fgInput.value = fg;
  bgInput.value = bg;
  if (fgPicker) fgPicker.value = fg;
  if (bgPicker) bgPicker.value = bg;

  function setHexFieldFeedback(inputEl, fbEl, errorMsg = '') {
    if (!inputEl) return;
    if (errorMsg) {
      inputEl.classList.add('is-invalid');
      inputEl.setAttribute('aria-invalid', 'true');
      if (fbEl) {
        fbEl.textContent = errorMsg;
        fbEl.className = 'field-feedback status-line-reserve is-error';
      }
    } else {
      inputEl.classList.remove('is-invalid');
      inputEl.removeAttribute('aria-invalid');
      if (fbEl) {
        fbEl.textContent = '';
        fbEl.className = 'field-feedback status-line-reserve';
      }
    }
  }

  function setBadge(id, passed, threshold) {
    const el = document.getElementById(id);
    if (!el) return;
    el.className = `status-badge ${passed ? 'status-pass' : 'status-fail'}`;
    el.textContent = passed ? `Pass (≥ ${threshold}:1)` : `Fail (< ${threshold}:1)`;
  }

  function updateContrast(persist = true) {
    const ratio = calculateContrastRatio(fg, bg);
    animateNumber(ratioEl, ratio, {
      duration: persist ? 220 : 0,
      decimals: 2,
      suffix: ':1',
    });

    const aaNormal = ratio >= 4.5;
    const aaLarge = ratio >= 3.0;
    const aaaNormal = ratio >= 7.0;
    const aaaLarge = ratio >= 4.5;

    setBadge('wcag-aa-normal', aaNormal, '4.5');
    setBadge('wcag-aa-large', aaLarge, '3.0');
    setBadge('wcag-aaa-normal', aaaNormal, '7.0');
    setBadge('wcag-aaa-large', aaaLarge, '4.5');

    const summaryEl = document.getElementById('contrast-explanation');
    if (summaryEl) {
      if (aaaNormal) {
        summaryEl.textContent = 'Passes WCAG AA and AAA for body text and large headings.';
      } else if (aaNormal) {
        summaryEl.textContent = 'Passes WCAG AA for body text and AAA for large headings.';
      } else if (aaLarge) {
        summaryEl.textContent = 'Large headings and UI graphics only — fails 4.5:1 for body text.';
      } else {
        summaryEl.textContent = 'Fails WCAG AA — increase contrast between text and background.';
      }
    }

    if (specimen) {
      specimen.style.backgroundColor = bg;
      specimen.style.color = fg;
    }

    if (persist) {
      saveColorsPrefs({ contrastFg: fg, contrastBg: bg });
    }
  }

  fgPicker?.addEventListener('input', () => {
    fg = fgPicker.value.toUpperCase();
    fgInput.value = fg;
    setHexFieldFeedback(fgInput, fgFeedback, '');
    updateContrast();
  });

  bgPicker?.addEventListener('input', () => {
    bg = bgPicker.value.toUpperCase();
    bgInput.value = bg;
    setHexFieldFeedback(bgInput, bgFeedback, '');
    updateContrast();
  });

  fgInput.addEventListener('input', () => {
    const norm = normalizeHex(fgInput.value);
    if (norm) {
      fg = norm;
      setHexFieldFeedback(fgInput, fgFeedback, '');
      if (fgPicker) fgPicker.value = norm;
      updateContrast();
    } else {
      setHexFieldFeedback(fgInput, fgFeedback, 'Use 3 or 6 HEX digits (e.g. #0E0F0C).');
    }
  });

  fgInput.addEventListener('blur', () => {
    const norm = normalizeHex(fgInput.value);
    fgInput.value = norm || fg;
    setHexFieldFeedback(fgInput, fgFeedback, '');
  });

  bgInput.addEventListener('input', () => {
    const norm = normalizeHex(bgInput.value);
    if (norm) {
      bg = norm;
      setHexFieldFeedback(bgInput, bgFeedback, '');
      if (bgPicker) bgPicker.value = norm;
      updateContrast();
    } else {
      setHexFieldFeedback(bgInput, bgFeedback, 'Use 3 or 6 HEX digits (e.g. #9FE870).');
    }
  });

  bgInput.addEventListener('blur', () => {
    const norm = normalizeHex(bgInput.value);
    bgInput.value = norm || bg;
    setHexFieldFeedback(bgInput, bgFeedback, '');
  });

  swapBtn?.addEventListener('click', () => {
    const tmp = fg;
    fg = bg;
    bg = tmp;
    fgInput.value = fg;
    bgInput.value = bg;
    setHexFieldFeedback(fgInput, fgFeedback, '');
    setHexFieldFeedback(bgInput, bgFeedback, '');
    if (fgPicker) fgPicker.value = fg;
    if (bgPicker) bgPicker.value = bg;
    updateContrast();
  });

  updateContrast(false);
}

async function loadCuratedColorsSection(forceRefresh = false) {
  const curatedGrid = document.getElementById('curated-palettes-grid');
  const resGrid = document.getElementById('color-resources-grid');

  const progress = createLoadingProgressBanner(curatedGrid || resGrid, {
    label: 'Loading curated palettes',
    cacheKey: 'colors',
  });

  try {
    const data = await loadColorsData(forceRefresh, (p) => {
      progress.update({ ratio: p.ratio, stepLabel: 'Downloading curated palettes...' });
    });
    progress.finish();
    if (data.__zenoOfflineFallback && curatedGrid) {
      showOfflineSnapshotNotice(curatedGrid, data.__zenoSavedAt, () => loadCuratedColorsSection(true));
      window.addEventListener('zeno:network-restored', () => loadCuratedColorsSection(true), { once: true });
    } else if (curatedGrid) {
      clearOfflineSnapshotNotice(curatedGrid);
    }
    if (curatedGrid) {
      curatedGrid.innerHTML = (data.palettes || [])
        .map(
          (pal) => `
          <article class="card card-white resource-card">
            <div class="field-group" style="gap: var(--space-sm);">
              <h3 class="heading-card">${escapeHtml(pal.name)}</h3>
              <p class="body-sm">${escapeHtml(pal.description)}</p>
              <div class="mini-palette-strip" style="height: 56px; margin-top: var(--space-xs);">
                ${pal.colors
                  .map(
                    (c) =>
                      `<button type="button" class="mini-palette-swatch" data-copy-hex="${escapeHtml(c)}" style="background:${escapeHtml(c)}; color:${getReadableTextColor(c)};" title="Copy ${escapeHtml(c)}"></button>`,
                  )
                  .join('')}
              </div>
            </div>
            <div class="resource-card-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-load-palette="${escapeHtml(pal.id)}">Load in generator</button>
              <span class="caption">${pal.tags.map((t) => escapeHtml(t)).join(', ')}</span>
            </div>
          </article>
        `,
        )
        .join('');

      applySmoothReveal(curatedGrid);
      if (curatedGrid.dataset.bound !== 'true') {
        curatedGrid.dataset.bound = 'true';
        curatedGrid.addEventListener('click', (event) => {
          const copyEl = event.target instanceof Element ? event.target.closest('[data-copy-hex]') : null;
          if (copyEl) {
            const hex = copyEl.getAttribute('data-copy-hex');
            if (hex) copyText(hex, `Copied ${hex}`);
            return;
          }
          const loadBtn = event.target instanceof Element ? event.target.closest('[data-load-palette]') : null;
          if (loadBtn) {
            const id = loadBtn.getAttribute('data-load-palette');
            const found = (data.palettes || []).find((p) => p.id === id);
            if (!found) return;
            paletteState.swatches = found.colors.map((c) => ({ hex: c.toUpperCase(), locked: false }));
            saveColorsPrefs({ palette: paletteState });
            renderPalette();
            document.getElementById('palette-generator-section')?.scrollIntoView({ behavior: 'smooth' });
            showToast(`Loaded "${found.name}" palette`);
          }
        });
      }
    }

    if (resGrid) {
      const itemsById = new Map();
      resGrid.innerHTML = (data.resources || [])
        .map((r) => {
          itemsById.set(r.id, r);
          return renderResourceCardHtml(r, 'card-sage');
        })
        .join('');
      applySmoothReveal(resGrid);
      bindFavoriteClicks(resGrid, itemsById);
    }
  } catch (err) {
    progress.finish();
    renderErrorState(curatedGrid || resGrid, {
      title: 'Unable to load curated color palettes',
      message: getSafeErrorMessage(err, 'Unable to load color data right now.'),
      onRetry: () => loadCuratedColorsSection(true),
    });
  }
}

export async function initColorsPage() {
  const paletteContainer = document.getElementById('palette-columns');
  if (!paletteContainer) return;

  // Restore auto-saved workbench state
  const saved = readStoredJson(COLORS_PREFS_KEY, null);
  if (saved && typeof saved === 'object') {
    if (saved.palette && Array.isArray(saved.palette.swatches) && saved.palette.swatches.length === 5) {
      const validSwatches = saved.palette.swatches.every((s) => s && normalizeHex(s.hex));
      if (validSwatches) {
        paletteState.mode = typeof saved.palette.mode === 'string' ? saved.palette.mode : paletteState.mode;
        paletteState.seed = normalizeHex(saved.palette.seed) || paletteState.seed;
        paletteState.swatches = saved.palette.swatches.map((s) => ({
          hex: normalizeHex(s.hex) || '#9FE870',
          locked: Boolean(s.locked),
        }));
      }
    }
    if (saved.gradient && Array.isArray(saved.gradient.stops) && saved.gradient.stops.length >= 2) {
      gradientState.type = saved.gradient.type === 'radial' ? 'radial' : 'linear';
      gradientState.angle =
        typeof saved.gradient.angle === 'number' && saved.gradient.angle >= 0 && saved.gradient.angle <= 360
          ? saved.gradient.angle
          : gradientState.angle;
      gradientState.stops = saved.gradient.stops
        .filter((s) => s && normalizeHex(s.color))
        .slice(0, 5)
        .map((s) => ({
          color: normalizeHex(s.color) || '#9FE870',
          position: Math.max(0, Math.min(100, Number(s.position) || 0)),
        }));
    }
  }

  const modeSelect = document.getElementById('palette-mode-select');
  const seedInput = document.getElementById('palette-seed-color');
  const generateBtn = document.getElementById('palette-generate-btn');
  const copyCssBtn = document.getElementById('palette-copy-css-btn');
  const savePaletteBtn = document.getElementById('palette-save-fav-btn');

  if (modeSelect) modeSelect.value = paletteState.mode;
  if (seedInput) seedInput.value = paletteState.seed;

  modeSelect?.addEventListener('change', () => {
    paletteState.mode = modeSelect.value;
    regeneratePalette();
    saveColorsPrefs({ palette: paletteState });
  });

  seedInput?.addEventListener('input', () => {
    paletteState.seed = seedInput.value.toUpperCase();
    regeneratePalette();
    saveColorsPrefs({ palette: paletteState });
  });

  generateBtn?.addEventListener('click', () => {
    regeneratePalette();
    saveColorsPrefs({ palette: paletteState });
  });

  copyCssBtn?.addEventListener('click', () => {
    copyText(buildPaletteCss(), 'Copied CSS palette variables');
  });

  savePaletteBtn?.addEventListener('click', () => {
    const hexes = paletteState.swatches.map((s) => s.hex);
    const id = `palette-${hexes.join('-').replace(/#/g, '').toLowerCase()}`;
    const result = toggleFavorite({
      id,
      name: `Palette (${hexes[0]} + ${hexes.length - 1} colors)`,
      category: 'Colors & Gradients',
      description: `Custom ${paletteState.mode} palette: ${hexes.join(', ')}`,
      url: '/colors.html',
      colors: hexes,
      tags: ['palette', paletteState.mode],
    });
    if (result.saved) {
      emitParticles(savePaletteBtn, { colors: hexes, count: 10 });
      showToast('Saved palette to favorites', { type: 'success' });
    } else if (result.removed) {
      showToast('Removed palette from favorites', {
        type: 'info',
        actionLabel: 'Undo',
        onAction: () => {
          restoreFavoriteAt(result.removed, result.previousIndex);
          showToast('Restored palette to favorites', { type: 'success' });
        },
      });
    }
  });

  paletteContainer.addEventListener('click', (event) => {
    const col = event.target instanceof Element ? event.target.closest('[data-swatch-idx]') : null;
    if (!col) return;
    const idx = Number(col.getAttribute('data-swatch-idx'));
    const actionBtn = event.target instanceof Element ? event.target.closest('[data-swatch-action]') : null;
    if (!actionBtn) return;

    const action = actionBtn.getAttribute('data-swatch-action');
    if (action === 'lock') {
      paletteState.swatches[idx].locked = !paletteState.swatches[idx].locked;
      saveColorsPrefs({ palette: paletteState });
      renderPalette();
    } else if (action === 'copy') {
      copyText(paletteState.swatches[idx].hex, `Copied ${paletteState.swatches[idx].hex}`);
    }
  });

  paletteContainer.addEventListener('input', (event) => {
    const input = event.target instanceof HTMLInputElement ? event.target : null;
    if (!input || !input.hasAttribute('data-swatch-color')) return;
    const idx = Number(input.getAttribute('data-swatch-color'));
    paletteState.swatches[idx].hex = input.value.toUpperCase();
    saveColorsPrefs({ palette: paletteState });
    renderPalette();
  });

  // Gradient generator bindings
  const gradTypeSelect = document.getElementById('gradient-type-select');
  const gradAngleSlider = document.getElementById('gradient-angle-slider');
  const gradAngleVal = document.getElementById('gradient-angle-value');
  const addStopBtn = document.getElementById('gradient-add-stop-btn');
  const copyGradBtn = document.getElementById('gradient-copy-css-btn');
  const stopsList = document.getElementById('gradient-stops-list');

  if (gradTypeSelect) gradTypeSelect.value = gradientState.type;
  if (gradAngleSlider) gradAngleSlider.value = String(gradientState.angle);
  if (gradAngleVal) gradAngleVal.textContent = `${gradientState.angle}deg`;

  gradTypeSelect?.addEventListener('change', () => {
    gradientState.type = gradTypeSelect.value;
    saveColorsPrefs({ gradient: gradientState });
    renderGradient();
  });

  gradAngleSlider?.addEventListener('input', () => {
    gradientState.angle = Number(gradAngleSlider.value);
    if (gradAngleVal) gradAngleVal.textContent = `${gradientState.angle}deg`;
    saveColorsPrefs({ gradient: gradientState });
    renderGradient();
  });

  document.querySelectorAll('[data-angle-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      gradientState.angle = Number(btn.getAttribute('data-angle-preset'));
      if (gradAngleSlider) gradAngleSlider.value = String(gradientState.angle);
      if (gradAngleVal) gradAngleVal.textContent = `${gradientState.angle}deg`;
      saveColorsPrefs({ gradient: gradientState });
      renderGradient();
    });
  });

  addStopBtn?.addEventListener('click', () => {
    if (gradientState.stops.length >= 5) {
      showToast('Maximum 5 gradient stops supported', { type: 'error' });
      return;
    }
    gradientState.stops.push({ color: '#38C8FF', position: 75 });
    saveColorsPrefs({ gradient: gradientState });
    renderGradient();
  });

  copyGradBtn?.addEventListener('click', () => {
    copyText(buildGradientCss(), 'Copied CSS gradient code');
  });

  stopsList?.addEventListener('input', (event) => {
    const target = event.target instanceof HTMLInputElement ? event.target : null;
    if (!target) return;
    const row = target.closest('[data-stop-idx]');
    if (!row) return;
    const idx = Number(row.getAttribute('data-stop-idx'));
    const field = target.getAttribute('data-stop-field');
    const errEl = row.querySelector('[data-stop-error]');
    if (field === 'color') {
      gradientState.stops[idx].color = target.value.toUpperCase();
      const hexBox = row.querySelector('[data-stop-field="hex"]');
      if (hexBox) {
        hexBox.value = gradientState.stops[idx].color;
        hexBox.classList.remove('is-invalid');
        hexBox.removeAttribute('aria-invalid');
      }
      if (errEl) {
        errEl.textContent = '';
        errEl.hidden = true;
      }
    } else if (field === 'hex') {
      const norm = normalizeHex(target.value);
      if (norm) {
        target.classList.remove('is-invalid');
        target.removeAttribute('aria-invalid');
        if (errEl) {
          errEl.textContent = '';
          errEl.hidden = true;
        }
        gradientState.stops[idx].color = norm;
        const swatch = row.querySelector('[data-stop-field="color"]');
        if (swatch) swatch.value = norm;
      } else {
        target.classList.add('is-invalid');
        target.setAttribute('aria-invalid', 'true');
        if (errEl) {
          errEl.textContent = 'Invalid HEX (#RRGGBB)';
          errEl.hidden = false;
        }
      }
    } else if (field === 'position') {
      gradientState.stops[idx].position = Number(target.value);
      const label = row.querySelector('.tabular-nums');
      if (label) label.textContent = `${gradientState.stops[idx].position}%`;
    }
    const preview = document.getElementById('gradient-preview');
    const codeEl = document.getElementById('gradient-css-code');
    const css = buildGradientCss();
    if (preview) preview.setAttribute('style', css);
    if (codeEl) codeEl.textContent = css;
    saveColorsPrefs({ gradient: gradientState });
  });

  stopsList?.addEventListener('click', (event) => {
    const removeBtn = event.target instanceof Element ? event.target.closest('[data-remove-stop]') : null;
    if (!removeBtn || gradientState.stops.length <= 2) return;
    const idx = Number(removeBtn.getAttribute('data-remove-stop'));
    gradientState.stops.splice(idx, 1);
    saveColorsPrefs({ gradient: gradientState });
    renderGradient();
  });

  renderPalette();
  renderGradient();
  initConverter(saved?.converterHex || '#9FE870');
  initContrastChecker(saved?.contrastFg || '#0E0F0C', saved?.contrastBg || '#9FE870');
  loadCuratedColorsSection(false);
}
