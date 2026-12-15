/* ==========================================================================
   Zeno Desktop Explore Mega-Menu with Amazon Safe Triangle (Menu-Aim)
   --------------------------------------------------------------------------
   Prevents accidental submenu switches when a user moves their pointer
   diagonally from a category row in the left rail toward a link in the
   right-hand detail panel, while keeping vertical category switching instant.
   ========================================================================== */

const MEGA_MENU_CATEGORIES = [
  {
    id: 'icons',
    label: 'Icons',
    meta: '5 libraries, 60 SVGs',
    description: 'Inspect clean SVG paths, customize size and stroke width, and copy markup in one click.',
    links: [
      { title: 'SVG Icon Workbench', desc: 'Filter, recolor, and copy inline SVGs', href: '/icons.html#icon-workbench' },
      { title: 'Curated Icon Libraries', desc: 'Lucide, Tabler, Heroicons, Phosphor, and Feather', href: '/icons.html#icon-libraries-grid' },
      { title: 'Browse All Icons', desc: 'Open the full icons catalog', href: '/icons.html' },
    ],
  },
  {
    id: 'fonts',
    label: 'Fonts & Typography',
    meta: '15 fonts, 7 guides',
    description: 'Test Google Fonts live with custom text, compare heading/body pairings, and copy CSS.',
    links: [
      { title: 'Live Font Previewer', desc: 'Adjust size, weight, and sample copy', href: '/fonts.html#font-previewer-section' },
      { title: 'Google Fonts Gallery', desc: 'Browse 15 curated typefaces and copy CSS', href: '/fonts.html#fonts-gallery-grid' },
      { title: 'Typography Guides', desc: 'Self-hosting packages and modular scales', href: '/fonts.html#typography-resources-grid' },
    ],
  },
  {
    id: 'colors',
    label: 'Colors & Gradients',
    meta: '4 tools, 6 palettes',
    description: 'Build harmonic palettes, craft CSS gradients, convert formats, and check WCAG 2.1 contrast.',
    links: [
      { title: 'Palette Generator', desc: 'Lock swatches and export CSS variables', href: '/colors.html#palette-generator-section' },
      { title: 'CSS Gradient Builder', desc: 'Multi-stop linear and radial gradients', href: '/colors.html#gradient-generator-section' },
      { title: 'WCAG Contrast Checker', desc: 'Test AA and AAA readability ratios', href: '/colors.html#contrast-checker-section' },
      { title: 'Color Format Converter', desc: 'Convert HEX, RGB, and HSL values', href: '/colors.html#color-converter-section' },
    ],
  },
  {
    id: 'open-source',
    label: 'Open Source',
    meta: '28 curated repos',
    description: 'Discover frontend libraries, CSS frameworks, accessible UI primitives, and build tools.',
    links: [
      { title: 'All Open-Source Projects', desc: 'Filter 28 repositories by stack and license', href: '/open-source.html' },
      { title: 'Explore Full Directory', desc: 'Search across every Zeno category at once', href: '/explore.html' },
      { title: 'Submit a Resource', desc: 'Generate a local JSON listing for review', href: '/about.html#submit' },
    ],
  },
  {
    id: 'utilities',
    label: 'Saved & Privacy',
    meta: 'Local only, 0 cookies',
    description: 'Manage your bookmarked resources, export JSON backups, or inspect local browser storage.',
    links: [
      { title: 'Saved Favorites', desc: 'View, export, or import your bookmarks', href: '/favorites.html' },
      { title: 'Privacy & Data Controls', desc: 'Zero analytics with one-click data reset', href: '/privacy.html#your-data' },
      { title: 'Cookie & Storage Inspector', desc: 'Inspect live browser LocalStorage keys', href: '/cookies.html#storage-inspector' },
    ],
  },
];

function crossSign(p1, p2, p3) {
  return (p1.x - p3.x) * (p2.y - p3.y) - (p2.x - p3.x) * (p1.y - p3.y);
}

/**
 * Exact 2D point-in-triangle test for the Amazon Safe Triangle.
 */
function isPointInTriangle(pt, v1, v2, v3) {
  const d1 = crossSign(pt, v1, v2);
  const d2 = crossSign(pt, v2, v3);
  const d3 = crossSign(pt, v3, v1);

  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

export function initExploreMegaMenu() {
  const primaryNav = document.querySelector('.primary-nav');
  if (!primaryNav || primaryNav.querySelector('.nav-mega-anchor')) return;

  const exploreLink = primaryNav.querySelector('a.nav-link[href="/explore.html"]');
  if (!exploreLink) return;

  const anchor = document.createElement('div');
  anchor.className = 'nav-mega-anchor';
  exploreLink.parentNode.insertBefore(anchor, exploreLink);
  anchor.appendChild(exploreLink);

  exploreLink.classList.add('nav-link-has-menu');
  exploreLink.setAttribute('aria-haspopup', 'true');
  exploreLink.setAttribute('aria-expanded', 'false');
  exploreLink.insertAdjacentHTML(
    'beforeend',
    '<svg class="nav-mega-chevron" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
  );

  const menu = document.createElement('div');
  menu.className = 'nav-mega-menu';
  menu.id = 'zeno-explore-mega-menu';
  menu.setAttribute('role', 'region');
  menu.setAttribute('aria-label', 'Explore developer resources');
  exploreLink.setAttribute('aria-controls', menu.id);

  const isMac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
  const shortcutLabel = isMac ? '⌘K' : 'Ctrl K';

  menu.innerHTML = `
    <div class="nav-mega-grid">
      <div class="nav-mega-rail" role="tablist" aria-label="Resource categories" aria-orientation="vertical">
        ${MEGA_MENU_CATEGORIES.map(
          (cat, index) => `
          <button
            type="button"
            class="nav-mega-row${index === 0 ? ' is-active' : ''}"
            role="tab"
            aria-selected="${index === 0 ? 'true' : 'false'}"
            data-mega-cat="${cat.id}"
          >
            <span class="nav-mega-row-title">${cat.label}</span>
            <span class="nav-mega-row-meta">${cat.meta}</span>
          </button>
        `,
        ).join('')}
      </div>
      <div class="nav-mega-detail" id="zeno-mega-detail" role="tabpanel">
        <div class="nav-mega-detail-body" data-mega-detail-body></div>
        <div class="nav-mega-detail-footer">
          <a href="/explore.html" class="nav-mega-all-link">Browse all resources</a>
          <button type="button" class="nav-mega-cmd-btn" data-open-search>
            <span>Command menu</span>
            <span class="kbd-hint" aria-hidden="true">${shortcutLabel}</span>
          </button>
        </div>
      </div>
    </div>
  `;

  anchor.appendChild(menu);

  const railEl = menu.querySelector('.nav-mega-rail');
  const detailEl = menu.querySelector('.nav-mega-detail');
  const detailBody = menu.querySelector('[data-mega-detail-body]');
  const rowButtons = Array.from(menu.querySelectorAll('.nav-mega-row'));

  let isOpen = false;
  let activeCatId = MEGA_MENU_CATEGORIES[0].id;
  let openTimer = null;
  let closeTimer = null;
  let aimTimeout = null;
  let lastDelayLoc = null;
  const mouseLocs = [];
  const MOUSE_LOCS_TRACKED = 4;
  const SAFE_TRIANGLE_TOLERANCE = 44;
  const AIM_DELAY_MS = 260;

  const renderCategoryDetail = (catId) => {
    const cat = MEGA_MENU_CATEGORIES.find((c) => c.id === catId) || MEGA_MENU_CATEGORIES[0];
    activeCatId = cat.id;

    rowButtons.forEach((btn) => {
      const active = btn.getAttribute('data-mega-cat') === cat.id;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    detailBody.innerHTML = `
      <div class="nav-mega-detail-head">
        <span class="heading-card">${cat.label}</span>
        <p class="body-sm">${cat.description}</p>
      </div>
      <div class="nav-mega-links">
        ${cat.links
          .map(
            (item) => `
          <a href="${item.href}" class="nav-mega-link">
            <span class="nav-mega-link-title">${item.title}</span>
            <span class="nav-mega-link-desc">${item.desc}</span>
          </a>
        `,
          )
          .join('')}
      </div>
    `;
  };

  renderCategoryDetail(activeCatId);

  const trackPointer = (event) => {
    mouseLocs.push({ x: event.clientX, y: event.clientY });
    if (mouseLocs.length > MOUSE_LOCS_TRACKED) {
      mouseLocs.shift();
    }
  };

  const clearAimTimer = () => {
    if (aimTimeout) {
      window.clearTimeout(aimTimeout);
      aimTimeout = null;
    }
  };

  /**
   * Computes whether the pointer is currently travelling diagonally inside
   * the Amazon Safe Triangle toward the right-hand detail panel.
   * Returns milliseconds to delay switching, or 0 for instant switch.
   */
  const computeSafeTriangleDelay = () => {
    if (!isOpen || mouseLocs.length < 2) return 0;

    const curLoc = mouseLocs[mouseLocs.length - 1];
    const prevLoc = mouseLocs[0];
    if (!curLoc || !prevLoc) return 0;

    // If the pointer hasn't moved since the last delayed check, switch immediately.
    if (lastDelayLoc && curLoc.x === lastDelayLoc.x && curLoc.y === lastDelayLoc.y) {
      return 0;
    }

    const detailRect = detailEl.getBoundingClientRect();
    // Safe triangle only applies while cursor is left of the detail panel and moving rightwards toward it.
    if (prevLoc.x >= detailRect.left || curLoc.x <= prevLoc.x) {
      return 0;
    }

    const upperCorner = { x: detailRect.left, y: detailRect.top - SAFE_TRIANGLE_TOLERANCE };
    const lowerCorner = { x: detailRect.left, y: detailRect.bottom + SAFE_TRIANGLE_TOLERANCE };

    if (isPointInTriangle(curLoc, prevLoc, upperCorner, lowerCorner)) {
      lastDelayLoc = curLoc;
      return AIM_DELAY_MS;
    }

    lastDelayLoc = null;
    return 0;
  };

  const possiblyActivateCategory = (catId) => {
    clearAimTimer();
    if (catId === activeCatId) return;

    const delay = computeSafeTriangleDelay();
    if (delay > 0) {
      aimTimeout = window.setTimeout(() => {
        possiblyActivateCategory(catId);
      }, delay);
    } else {
      renderCategoryDetail(catId);
    }
  };

  const openMenu = () => {
    window.clearTimeout(closeTimer);
    if (isOpen) return;
    isOpen = true;
    mouseLocs.length = 0;
    lastDelayLoc = null;
    menu.classList.add('is-open');
    exploreLink.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointermove', trackPointer, { passive: true });
  };

  const closeMenu = () => {
    window.clearTimeout(openTimer);
    window.clearTimeout(closeTimer);
    clearAimTimer();
    if (!isOpen) return;
    isOpen = false;
    menu.classList.remove('is-open');
    exploreLink.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointermove', trackPointer);
  };

  const scheduleOpen = () => {
    window.clearTimeout(closeTimer);
    if (isOpen) return;
    openTimer = window.setTimeout(openMenu, 70);
  };

  const scheduleClose = () => {
    window.clearTimeout(openTimer);
    closeTimer = window.setTimeout(closeMenu, 140);
  };

  anchor.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'touch') return;
    scheduleOpen();
  });

  anchor.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'touch') return;
    scheduleClose();
  });

  // Entering the right-hand detail panel confirms the user reached their destination.
  detailEl.addEventListener('pointerenter', () => {
    clearAimTimer();
  });

  rowButtons.forEach((btn) => {
    const catId = btn.getAttribute('data-mega-cat');
    btn.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'touch') return;
      possiblyActivateCategory(catId);
    });
    btn.addEventListener('click', () => {
      clearAimTimer();
      renderCategoryDetail(catId);
    });
    btn.addEventListener('focus', () => {
      openMenu();
      clearAimTimer();
      renderCategoryDetail(catId);
    });
  });

  // Keyboard support for opening and traversing the menu cleanly.
  anchor.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      closeMenu();
      exploreLink.focus();
      return;
    }

    if (event.target === exploreLink && event.key === 'ArrowDown') {
      event.preventDefault();
      openMenu();
      rowButtons[0]?.focus();
      return;
    }

    const rowIdx = rowButtons.indexOf(event.target);
    if (rowIdx !== -1) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        rowButtons[(rowIdx + 1) % rowButtons.length].focus();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        rowButtons[(rowIdx - 1 + rowButtons.length) % rowButtons.length].focus();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        const firstLink = detailEl.querySelector('a, button');
        if (firstLink) firstLink.focus();
      }
    }
  });

  anchor.addEventListener('focusout', (event) => {
    if (!anchor.contains(event.relatedTarget)) {
      closeMenu();
    }
  });

  // Close cleanly when clicking a command menu button inside the dropdown.
  menu.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('[data-open-search]')) {
      closeMenu();
    }
  });
}
