/* ==========================================================================
   Zeno Interaction & Motion Choreography
   - Sliding tab indicators (compositor-only translate3d)
   - Subtle mouse spotlight (desktop fine-pointer only)
   - Restrained magnetic CTA pull (desktop fine-pointer only)
   - Tabular number counter animation
   - Expanding Back-to-Top action button
   - Copy button checkmark morph feedback
   ========================================================================== */

export function prefersReducedMotion() {
  return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function isFineHoverDevice() {
  return Boolean(window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches);
}

/* --------------------------------------------------------------------------
   1. Sliding Tab Indicator
   -------------------------------------------------------------------------- */
export function syncSlidingTabBar(barEl, immediate = false) {
  if (!barEl) return;
  const activeTab = barEl.querySelector('.is-active');
  let indicator = barEl.querySelector(':scope > .tab-indicator');

  if (!activeTab) {
    if (indicator) indicator.style.opacity = '0';
    return;
  }

  if (!indicator) {
    indicator = document.createElement('span');
    indicator.className = 'tab-indicator';
    indicator.setAttribute('aria-hidden', 'true');
    barEl.prepend(indicator);
  }

  const x = activeTab.offsetLeft;
  const y = activeTab.offsetTop;
  const w = activeTab.offsetWidth;
  const h = activeTab.offsetHeight;

  if (w === 0 || h === 0) return;

  if (immediate || prefersReducedMotion()) {
    indicator.style.transition = 'none';
  } else {
    indicator.style.transition = '';
  }

  indicator.style.opacity = '1';
  indicator.style.width = `${w}px`;
  indicator.style.height = `${h}px`;
  indicator.style.transform = `translate3d(${x}px, ${y}px, 0)`;

  if (immediate) {
    void indicator.offsetWidth;
    indicator.style.transition = '';
  }
}

export function initSlidingTabs(root = document) {
  const bars = root.querySelectorAll('[data-sliding-tabs]');
  if (!bars.length) return;

  const resizeObserver =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver((entries) => {
          entries.forEach((entry) => syncSlidingTabBar(entry.target, true));
        })
      : null;

  bars.forEach((bar) => {
    if (bar.dataset.slidingBound === 'true') {
      syncSlidingTabBar(bar, false);
      return;
    }
    bar.dataset.slidingBound = 'true';
    bar.classList.add('has-tab-indicator');

    // Measure after fonts/layout settle
    requestAnimationFrame(() => syncSlidingTabBar(bar, true));
    resizeObserver?.observe(bar);

    bar.addEventListener('click', () => {
      requestAnimationFrame(() => syncSlidingTabBar(bar, false));
    });
  });

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      bars.forEach((bar) => syncSlidingTabBar(bar, true));
    });
  }
}

/* --------------------------------------------------------------------------
   2. Subtle Mouse Spotlight (Delegated rAF, Fine Pointer Only)
   -------------------------------------------------------------------------- */
let spotlightBound = false;

export function initMouseSpotlight() {
  if (spotlightBound || !isFineHoverDevice() || prefersReducedMotion()) return;
  spotlightBound = true;

  let activeCard = null;
  let rafId = 0;
  let nextX = 0;
  let nextY = 0;

  document.addEventListener(
    'pointermove',
    (event) => {
      const target =
        event.target instanceof Element
          ? event.target.closest('.card-interactive, .icon-tile, .hero-widget, [data-spotlight]')
          : null;

      if (activeCard && activeCard !== target) {
        activeCard.classList.remove('is-spotlight-active');
        activeCard = null;
      }

      if (!target) return;
      activeCard = target;
      const rect = target.getBoundingClientRect();
      nextX = event.clientX - rect.left;
      nextY = event.clientY - rect.top;

      if (!rafId) {
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          if (!activeCard) return;
          activeCard.style.setProperty('--spot-x', `${nextX.toFixed(1)}px`);
          activeCard.style.setProperty('--spot-y', `${nextY.toFixed(1)}px`);
          activeCard.classList.add('is-spotlight-active');
        });
      }
    },
    { passive: true },
  );

  document.addEventListener(
    'pointerleave',
    () => {
      if (activeCard) {
        activeCard.classList.remove('is-spotlight-active');
        activeCard = null;
      }
    },
    { passive: true },
  );
}

/* --------------------------------------------------------------------------
   3. Restrained Magnetic CTA Buttons (Primary CTAs Only)
   -------------------------------------------------------------------------- */
export function initMagneticButtons(root = document) {
  if (!isFineHoverDevice() || prefersReducedMotion()) return;

  root.querySelectorAll('[data-magnetic]').forEach((btn) => {
    if (btn.dataset.magneticBound === 'true') return;
    btn.dataset.magneticBound = 'true';

    const maxShift = 4.5;
    let rafId = 0;
    let tx = 0;
    let ty = 0;

    btn.addEventListener('pointermove', (event) => {
      if (btn.matches(':disabled') || btn.matches(':active')) return;
      const rect = btn.getBoundingClientRect();
      const relX = (event.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
      const relY = (event.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
      tx = Math.max(-maxShift, Math.min(maxShift, relX * maxShift));
      ty = Math.max(-maxShift, Math.min(maxShift, relY * maxShift));

      if (!rafId) {
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          btn.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0)`;
        });
      }
    });

    const reset = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      btn.style.transform = '';
    };

    btn.addEventListener('pointerleave', reset);
    btn.addEventListener('pointerdown', reset);
    btn.addEventListener('blur', reset);
  });
}

/* --------------------------------------------------------------------------
   4. Tabular Number Counter Animation
   -------------------------------------------------------------------------- */
const activeNumberAnimations = new WeakMap();

export function animateNumber(el, target, options = {}) {
  if (!el) return;
  const {
    duration = 520,
    decimals = 0,
    prefix = '',
    suffix = '',
    from = null,
  } = options;

  const endValue = Number(target);
  if (!Number.isFinite(endValue)) return;

  const prevRaf = activeNumberAnimations.get(el);
  if (prevRaf) cancelAnimationFrame(prevRaf);

  const format = (v) => `${prefix}${decimals > 0 ? v.toFixed(decimals) : Math.round(v)}${suffix}`;

  if (prefersReducedMotion() || duration <= 0) {
    el.textContent = format(endValue);
    el.dataset.numVal = String(endValue);
    return;
  }

  const parsedPrev = from !== null ? Number(from) : Number(el.dataset.numVal);
  const startValue = Number.isFinite(parsedPrev) ? parsedPrev : 0;

  if (Math.abs(endValue - startValue) < 0.001) {
    el.textContent = format(endValue);
    el.dataset.numVal = String(endValue);
    return;
  }

  const startTime = performance.now();

  const step = (now) => {
    const elapsed = now - startTime;
    const progress = Math.min(1, elapsed / duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    const current = startValue + (endValue - startValue) * eased;
    el.textContent = format(current);
    if (progress < 1) {
      activeNumberAnimations.set(el, requestAnimationFrame(step));
    } else {
      el.textContent = format(endValue);
      el.dataset.numVal = String(endValue);
      activeNumberAnimations.delete(el);
    }
  };

  activeNumberAnimations.set(el, requestAnimationFrame(step));
}

/* --------------------------------------------------------------------------
   5. Circular "Back to Top" Scroll Button with Progress Ring
   -------------------------------------------------------------------------- */
export function initBackToTopButton() {
  const page = document.body.getAttribute('data-page');
  if (!page || page === '404') return;
  if (document.getElementById('zeno-back-to-top')) return;

  const radius = 21.5;
  const circumference = 2 * Math.PI * radius;

  const btn = document.createElement('button');
  btn.id = 'zeno-back-to-top';
  btn.type = 'button';
  btn.className = 'scroll-top-circle';
  btn.setAttribute('aria-label', 'Scroll back to top');
  btn.setAttribute('title', 'Back to top');
  btn.innerHTML = `
    <svg class="scroll-top-ring" width="48" height="48" viewBox="0 0 48 48" aria-hidden="true">
      <circle class="scroll-top-ring-track" cx="24" cy="24" r="${radius}" fill="none" stroke-width="2" />
      <circle
        class="scroll-top-ring-progress"
        cx="24"
        cy="24"
        r="${radius}"
        fill="none"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-dasharray="${circumference.toFixed(2)}"
        stroke-dashoffset="${circumference.toFixed(2)}"
      />
    </svg>
    <span class="scroll-top-icon" aria-hidden="true">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 19V5" />
        <path d="m6 11 6-6 6 6" />
      </svg>
    </span>
  `;

  btn.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  });

  document.body.appendChild(btn);

  const progressCircle = btn.querySelector('.scroll-top-ring-progress');
  let ticking = false;

  const updateScrollState = () => {
    ticking = false;
    const doc = document.documentElement;
    const scrollable = Math.max(0, doc.scrollHeight - window.innerHeight);
    const y = Math.max(0, window.scrollY || doc.scrollTop || 0);
    const ratio = scrollable > 0 ? Math.min(1, y / scrollable) : 0;

    btn.classList.toggle('is-visible', scrollable > 240 && y > 320);

    if (progressCircle) {
      progressCircle.style.strokeDashoffset = (circumference * (1 - ratio)).toFixed(2);
    }
  };

  const schedule = () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(updateScrollState);
    }
  };

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  updateScrollState();
}

/* --------------------------------------------------------------------------
   6. Copy Button Icon Morph Confirmation
   -------------------------------------------------------------------------- */
const copyTimers = new WeakMap();

export function flashCopyMorph(buttonEl, doneLabel = 'Copied') {
  if (!buttonEl) return;
  const existing = copyTimers.get(buttonEl);
  if (existing) window.clearTimeout(existing);

  const labelSpan = buttonEl.querySelector('[data-copy-label]');
  if (!buttonEl.dataset.origLabel) {
    buttonEl.dataset.origLabel = (labelSpan ? labelSpan.textContent : buttonEl.textContent || '').trim();
  }

  buttonEl.classList.add('is-copied');
  if (labelSpan) {
    labelSpan.textContent = doneLabel;
  } else if (buttonEl.children.length === 0) {
    buttonEl.textContent = doneLabel;
  }

  const timer = window.setTimeout(() => {
    buttonEl.classList.remove('is-copied');
    if (labelSpan) {
      labelSpan.textContent = buttonEl.dataset.origLabel || 'Copy';
    } else if (buttonEl.children.length === 0 && buttonEl.dataset.origLabel) {
      buttonEl.textContent = buttonEl.dataset.origLabel;
    }
    copyTimers.delete(buttonEl);
  }, 1500);

  copyTimers.set(buttonEl, timer);
}

/* --------------------------------------------------------------------------
   7. Scroll Progress Indicator (Pinned Cleanly to Header Bottom Edge)
   -------------------------------------------------------------------------- */
export function initScrollProgressBar() {
  const header = document.querySelector('.site-header');
  if (!header || header.querySelector('.scroll-progress-track')) return;

  const track = document.createElement('div');
  track.className = 'scroll-progress-track';
  track.setAttribute('aria-hidden', 'true');

  const fill = document.createElement('div');
  fill.className = 'scroll-progress-fill';
  track.appendChild(fill);
  header.appendChild(track);

  let rafId = 0;

  const update = () => {
    rafId = 0;
    const doc = document.documentElement;
    const maxScroll = doc.scrollHeight - window.innerHeight;
    if (maxScroll <= 120) {
      track.classList.remove('is-active');
      fill.style.transform = 'scaleX(0)';
      return;
    }
    const progress = Math.max(0, Math.min(1, window.scrollY / maxScroll));
    track.classList.toggle('is-active', window.scrollY > 12);
    fill.style.transform = `scaleX(${progress.toFixed(4)})`;
  };

  const schedule = () => {
    if (!rafId) rafId = requestAnimationFrame(update);
  };

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(schedule);
    ro.observe(document.body);
  }

  update();
}

/* --------------------------------------------------------------------------
   8. Smooth Elastic End-of-Page Overscroll (Rubber-Band Stretch & Spring Back)
   -------------------------------------------------------------------------- */
let elasticBound = false;

export function initElasticPageOverscroll() {
  if (elasticBound || prefersReducedMotion()) return;
  elasticBound = true;

  const mainEl = document.querySelector('main');
  const footerEl = document.querySelector('.site-footer');
  const targets = [mainEl, footerEl].filter(Boolean);
  if (!targets.length) return;

  const MAX_PULL = 42;
  let tension = 0;
  let releaseTimer = 0;
  let cleanupTimer = 0;
  let isStretched = false;

  const applyOffset = (px, withSpring = false) => {
    targets.forEach((el) => {
      if (withSpring) {
        el.style.transition = 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1)';
      } else {
        el.style.transition = 'transform 80ms linear';
      }
      el.style.transform = px === 0 ? 'translate3d(0, 0, 0)' : `translate3d(0, ${px.toFixed(2)}px, 0)`;
    });
  };

  const snapBack = () => {
    if (!isStretched && tension === 0) return;
    tension = 0;
    isStretched = false;
    applyOffset(0, true);
    if (cleanupTimer) window.clearTimeout(cleanupTimer);
    cleanupTimer = window.setTimeout(() => {
      targets.forEach((el) => {
        el.style.removeProperty('transform');
        el.style.removeProperty('transition');
      });
    }, 440);
  };

  const isAtBottom = () => {
    const doc = document.documentElement;
    const maxScroll = Math.max(0, doc.scrollHeight - window.innerHeight);
    return maxScroll > 60 && window.scrollY >= maxScroll - 2;
  };

  // Desktop trackpad & mouse wheel rubber-band past page end
  window.addEventListener(
    'wheel',
    (event) => {
      // Ignore if a modal or nested scroll region is open
      if (document.querySelector('.modal-backdrop.is-open')) return;

      if (event.deltaY > 0 && isAtBottom()) {
        if (cleanupTimer) window.clearTimeout(cleanupTimer);
        tension = Math.min(260, tension + Math.min(event.deltaY, 64) * 0.55);
        const pull = -MAX_PULL * (1 - Math.exp(-tension / 110));
        isStretched = true;
        applyOffset(pull, false);

        if (releaseTimer) window.clearTimeout(releaseTimer);
        releaseTimer = window.setTimeout(snapBack, 110);
      } else if (isStretched && event.deltaY < 0) {
        if (releaseTimer) window.clearTimeout(releaseTimer);
        snapBack();
      }
    },
    { passive: true },
  );

  // Mobile touch rubber-band at page end
  let touchStartY = 0;
  let touchTracking = false;

  window.addEventListener(
    'touchstart',
    (event) => {
      if (event.touches.length !== 1) return;
      if (document.querySelector('.modal-backdrop.is-open')) return;
      if (isAtBottom()) {
        touchStartY = event.touches[0].clientY;
        touchTracking = true;
      }
    },
    { passive: true },
  );

  window.addEventListener(
    'touchmove',
    (event) => {
      if (!touchTracking || event.touches.length !== 1) return;
      const dy = event.touches[0].clientY - touchStartY;
      if (dy < -4 && isAtBottom()) {
        if (cleanupTimer) window.clearTimeout(cleanupTimer);
        const pull = -MAX_PULL * (1 - Math.exp(Math.abs(dy) / 140));
        isStretched = true;
        applyOffset(pull, false);
      } else if (isStretched && dy >= 0) {
        snapBack();
        touchTracking = false;
      }
    },
    { passive: true },
  );

  const endTouch = () => {
    if (!touchTracking) return;
    touchTracking = false;
    if (isStretched) snapBack();
  };

  window.addEventListener('touchend', endTouch, { passive: true });
  window.addEventListener('touchcancel', endTouch, { passive: true });
}

/* --------------------------------------------------------------------------
   9. Geometric Micro-Particle Feedback (Positive Confirmation Moments Only)
   -------------------------------------------------------------------------- */
const DEFAULT_PARTICLE_COLORS = ['#9fe870', '#2ead4b', '#c5edab', '#163300'];

export function emitParticles(origin, options = {}) {
  if (prefersReducedMotion()) return;

  let x = window.innerWidth / 2;
  let y = window.innerHeight / 2;

  if (origin instanceof Element) {
    const rect = origin.getBoundingClientRect();
    x = rect.left + rect.width / 2;
    y = rect.top + rect.height / 2;
  } else if (origin && typeof origin.x === 'number' && typeof origin.y === 'number') {
    x = origin.x;
    y = origin.y;
  }

  const count = Math.min(12, Math.max(4, Number(options.count) || 8));
  const colors =
    Array.isArray(options.colors) && options.colors.length > 0
      ? options.colors
      : DEFAULT_PARTICLE_COLORS;

  let layer = document.getElementById('zeno-particle-layer');
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'zeno-particle-layer';
    layer.className = 'particle-layer';
    layer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(layer);
  }

  const fragment = document.createDocumentFragment();
  const spawned = [];

  for (let i = 0; i < count; i += 1) {
    const dot = document.createElement('span');
    dot.className = i % 2 === 0 ? 'zeno-particle' : 'zeno-particle is-square';
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
    const distance = 22 + Math.random() * 18;
    const dx = Math.cos(angle) * distance;
    const dy = Math.sin(angle) * distance - 4;
    const size = 4 + Math.round(Math.random() * 2);

    dot.style.left = `${x.toFixed(1)}px`;
    dot.style.top = `${y.toFixed(1)}px`;
    dot.style.width = `${size}px`;
    dot.style.height = `${size}px`;
    dot.style.backgroundColor = colors[i % colors.length];
    dot.style.setProperty('--p-dx', `${dx.toFixed(1)}px`);
    dot.style.setProperty('--p-dy', `${dy.toFixed(1)}px`);
    dot.style.setProperty('--p-rot', `${Math.round((Math.random() - 0.5) * 140)}deg`);

    fragment.appendChild(dot);
    spawned.push(dot);
  }

  layer.appendChild(fragment);

  window.setTimeout(() => {
    spawned.forEach((el) => el.remove());
  }, 540);
}

/* --------------------------------------------------------------------------
   10. Focused Hero Word Rotator (Zero-CLS, Visibility- & Motion-Aware)
   -------------------------------------------------------------------------- */
export function initWordRotators(root = document) {
  const rotators = root.querySelectorAll('[data-word-rotator]');
  if (!rotators.length) return;

  rotators.forEach((rotator) => {
    if (rotator.dataset.rotatorBound === 'true') return;
    rotator.dataset.rotatorBound = 'true';

    const words = Array.from(rotator.querySelectorAll('.word-rotator-word'));
    if (words.length < 2) return;

    const intervalMs = Math.max(1800, Number(rotator.getAttribute('data-interval')) || 2600);
    let currentIndex = words.findIndex((w) => w.classList.contains('is-active'));
    if (currentIndex < 0) {
      currentIndex = 0;
      words[0].classList.add('is-active');
    }

    const measureActiveWidth = (immediate = false) => {
      const activeWord = words[currentIndex];
      if (!activeWord) return;
      const measured = Math.ceil(activeWord.getBoundingClientRect().width);
      if (measured <= 0) return;

      if (immediate) {
        rotator.style.transition = 'none';
        rotator.style.width = `${measured}px`;
        void rotator.offsetWidth;
        rotator.style.transition = '';
      } else {
        rotator.style.width = `${measured}px`;
      }
    };

    measureActiveWidth(true);

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => measureActiveWidth(true));
    }

    let resizeTimer = 0;
    window.addEventListener(
      'resize',
      () => {
        window.clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(() => measureActiveWidth(true), 120);
      },
      { passive: true },
    );

    if (prefersReducedMotion()) return;

    let timerId = 0;
    let isInView = true;

    const advance = () => {
      const prev = words[currentIndex];
      const nextIndex = (currentIndex + 1) % words.length;
      const next = words[nextIndex];
      currentIndex = nextIndex;

      // Ensure incoming word starts cleanly below before entering
      next.classList.remove('is-exiting');
      next.classList.add('is-resetting');
      void next.offsetWidth;
      next.classList.remove('is-resetting');

      prev.classList.remove('is-active');
      prev.classList.add('is-exiting');
      next.classList.add('is-active');

      measureActiveWidth(false);

      window.setTimeout(() => {
        if (!prev.classList.contains('is-active')) {
          prev.classList.add('is-resetting');
          prev.classList.remove('is-exiting');
          void prev.offsetWidth;
          prev.classList.remove('is-resetting');
        }
      }, 620);
    };

    const start = () => {
      if (timerId || !isInView || document.hidden) return;
      timerId = window.setInterval(advance, intervalMs);
    };

    const stop = () => {
      if (!timerId) return;
      window.clearInterval(timerId);
      timerId = 0;
    };

    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(
        (entries) => {
          isInView = Boolean(entries[0]?.isIntersecting);
          if (isInView) start();
          else stop();
        },
        { threshold: 0.1 },
      );
      io.observe(rotator);
    }

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stop();
      else start();
    });

    start();
  });
}


