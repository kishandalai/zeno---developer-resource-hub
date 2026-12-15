const THEME_KEY = 'zeno-theme';

let isTransitioningTheme = false;

export function getPreferredTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

export function applyTheme(theme) {
  const next = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', next);
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // Ignore storage errors
  }
  updateThemeButtons(next);
}

function resolveClickOrigin(origin) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  if (origin && typeof origin === 'object') {
    if ('clientX' in origin && 'clientY' in origin) {
      const hasPointerCoords =
        typeof origin.clientX === 'number' &&
        typeof origin.clientY === 'number' &&
        (origin.clientX !== 0 || origin.clientY !== 0);
      if (hasPointerCoords) {
        return { x: origin.clientX, y: origin.clientY };
      }
    }
    if (origin instanceof Element) {
      const rect = origin.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }
    if (origin.target instanceof Element) {
      const btn = origin.target.closest('[data-theme-toggle]') || origin.target;
      const rect = btn.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }
  }

  const toggleBtn = document.querySelector('[data-theme-toggle]');
  if (toggleBtn) {
    const rect = toggleBtn.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }

  return { x: vw - 48, y: 36 };
}

function prefersReducedMotion() {
  return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function runFallbackRadialReveal(nextTheme, x, y, endRadius) {
  const veil = document.createElement('div');
  veil.className = 'theme-reveal-veil';
  veil.style.setProperty('--reveal-bg', nextTheme === 'dark' ? '#10120f' : '#ffffff');
  veil.style.clipPath = `circle(0px at ${x}px ${y}px)`;
  document.body.appendChild(veil);

  // Force layout before expanding
  void veil.offsetWidth;
  veil.style.clipPath = `circle(${endRadius}px at ${x}px ${y}px)`;

  window.setTimeout(() => {
    applyTheme(nextTheme);
    veil.classList.add('is-fading');
    window.setTimeout(() => {
      veil.remove();
      isTransitioningTheme = false;
    }, 180);
  }, 300);
}

export function toggleTheme(origin = null) {
  const current = document.documentElement.getAttribute('data-theme') || getPreferredTheme();
  const next = current === 'dark' ? 'light' : 'dark';

  if (prefersReducedMotion() || isTransitioningTheme) {
    applyTheme(next);
    return next;
  }

  const { x, y } = resolveClickOrigin(origin);
  const endRadius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y),
  );

  // Use native View Transitions API for true pixel-accurate circular theme reveal
  if (typeof document.startViewTransition === 'function') {
    isTransitioningTheme = true;
    document.documentElement.classList.add('is-theme-transitioning');

    const transition = document.startViewTransition(() => {
      applyTheme(next);
    });

    transition.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${endRadius}px at ${x}px ${y}px)`,
            ],
          },
          {
            duration: 460,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            pseudoElement: '::view-transition-new(root)',
          },
        );
      })
      .catch(() => {
        // View transition aborted or unsupported in background tab — theme already applied
      });

    transition.finished.finally(() => {
      document.documentElement.classList.remove('is-theme-transitioning');
      isTransitioningTheme = false;
    });

    return next;
  }

  // Smooth circular fallback for browsers without View Transitions
  isTransitioningTheme = true;
  runFallbackRadialReveal(next, x, y, endRadius);
  return next;
}

const MORPH_THEME_SVG = `
  <span class="theme-morph-icon" aria-hidden="true">
    <svg class="morph-sun" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="4"/>
      <path d="M12 2v2"/><path d="M12 20v2"/>
      <path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/>
      <path d="M2 12h2"/><path d="M20 12h2"/>
      <path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>
    </svg>
    <svg class="morph-moon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>
    </svg>
  </span>
`;

export function updateThemeButtons(theme) {
  const buttons = document.querySelectorAll('[data-theme-toggle]');
  const isDark = theme === 'dark';

  buttons.forEach((btn) => {
    if (!btn.querySelector('.theme-morph-icon')) {
      btn.innerHTML = MORPH_THEME_SVG;
    }
    btn.setAttribute('data-theme-state', isDark ? 'dark' : 'light');
    btn.setAttribute('aria-label', isDark ? 'Switch to light theme' : 'Switch to dark theme');
    btn.setAttribute('title', isDark ? 'Switch to light theme' : 'Switch to dark theme');
  });
}

export function initTheme() {
  const current = document.documentElement.getAttribute('data-theme') || getPreferredTheme();
  document.documentElement.setAttribute('data-theme', current);
  updateThemeButtons(current);

  requestAnimationFrame(() => {
    document.documentElement.classList.add('theme-ready');
  });

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-theme-toggle]') : null;
    if (target) {
      toggleTheme(event);
    }
  });
}
