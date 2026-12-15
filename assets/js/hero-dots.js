/* ==========================================================================
   Zeno Landing Page — Antigravity-Inspired Interactive Micro-Dot Field
   --------------------------------------------------------------------------
   Lightweight high-DPI Canvas particle field where crisp micro-dots float
   with subtle weightless drift and respond fluidly to cursor hover with
   damped spring repulsion, tangential swirl, and Wise green accents.
   ========================================================================== */

const prefersReducedMotion = () =>
  window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function readDotPalette() {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  if (isDark) {
    return {
      base: [229, 232, 226], // Softened Dark Ink (--color-ink)
      accent: [159, 232, 112], // Wise Bright Green
      baseAlpha: 0.22,
      accentAlpha: 0.9,
    };
  }
  return {
    base: [14, 15, 12], // Wise Ink Charcoal
    accent: [22, 51, 0], // Wise Deep Forest Green
    secondaryAccent: [46, 173, 75], // Wise Positive Green
    baseAlpha: 0.2,
    accentAlpha: 0.88,
  };
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function initHeroDots() {
  const hero = document.querySelector('body[data-page="home"] .band-hero-dots');
  const canvas = document.getElementById('hero-dots-canvas');
  if (!hero || !canvas) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  let width = 0;
  let height = 0;
  let dpr = 1;
  let dots = [];
  let palette = readDotPalette();
  let rafId = 0;
  let isVisible = true;
  let isPointerInside = false;
  let pointerX = -9999;
  let pointerY = -9999;
  let smoothPointerX = -9999;
  let smoothPointerY = -9999;
  let prevPointerX = 0;
  let prevPointerY = 0;
  let pointerSpeed = 0;
  let clickWaves = [];
  let isCoarseMobile = false;
  let lastFrameTime = 0;

  const buildDotField = () => {
    const rect = hero.getBoundingClientRect();
    width = Math.max(1, Math.floor(rect.width));
    height = Math.max(1, Math.floor(rect.height));
    isCoarseMobile =
      width < 768 || Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    dpr = Math.min(window.devicePixelRatio || 1, isCoarseMobile ? 1.5 : 2);

    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Responsive spacing for an airy micro-dot field with fewer particles on mobile GPUs
    const spacing = isCoarseMobile ? 42 : width < 1024 ? 34 : 30;
    const cols = Math.ceil(width / spacing) + 1;
    const rows = Math.ceil(height / spacing) + 1;
    const offsetX = (width - (cols - 1) * spacing) * 0.5;
    const offsetY = (height - (rows - 1) * spacing) * 0.5;

    dots = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        // Subtle organic jitter so the field feels weightless rather than rigid
        const hash = Math.sin(r * 127.1 + c * 311.7) * 43758.5453;
        const frac = hash - Math.floor(hash);
        const hash2 = Math.sin(r * 269.5 + c * 183.3) * 43758.5453;
        const frac2 = hash2 - Math.floor(hash2);

        const homeX = offsetX + c * spacing + (frac - 0.5) * 11;
        const homeY = offsetY + r * spacing + (frac2 - 0.5) * 11;

        // Soft vertical edge fade so dots melt naturally into the hero band edges
        const normY = homeY / Math.max(1, height);
        const edgeFade = Math.min(1, Math.min(normY / 0.14, (1 - normY) / 0.14));
        if (edgeFade <= 0.08) continue;

        dots.push({
          homeX,
          homeY,
          x: homeX,
          y: homeY,
          vx: 0,
          vy: 0,
          baseRadius: 1.25 + frac * 0.95,
          phase: frac * Math.PI * 2,
          driftSpeed: 0.45 + frac2 * 0.45,
          driftAmp: 2.2 + frac * 2.4,
          edgeFade,
          heat: 0,
          isGreenTint: frac > 0.55,
        });
      }
    }
  };

  const renderStatic = () => {
    ctx.clearRect(0, 0, width, height);
    const [br, bg, bb] = palette.base;
    for (let i = 0; i < dots.length; i++) {
      const d = dots[i];
      ctx.beginPath();
      ctx.arc(d.homeX, d.homeY, d.baseRadius, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${br}, ${bg}, ${bb}, ${(palette.baseAlpha * d.edgeFade).toFixed(3)})`;
      ctx.fill();
    }
  };

  const step = (now) => {
    rafId = 0;
    if (!isVisible || document.hidden) return;

    if (isCoarseMobile && !isPointerInside && clickWaves.length === 0 && now - lastFrameTime < 33) {
      rafId = requestAnimationFrame(step);
      return;
    }
    lastFrameTime = now;

    const t = now * 0.001;
    ctx.clearRect(0, 0, width, height);

    if (isPointerInside) {
      if (smoothPointerX < -5000) {
        smoothPointerX = pointerX;
        smoothPointerY = pointerY;
      } else {
        smoothPointerX += (pointerX - smoothPointerX) * 0.24;
        smoothPointerY += (pointerY - smoothPointerY) * 0.24;
      }
      const dxMove = smoothPointerX - prevPointerX;
      const dyMove = smoothPointerY - prevPointerY;
      pointerSpeed = Math.min(18, Math.hypot(dxMove, dyMove));
      prevPointerX = smoothPointerX;
      prevPointerY = smoothPointerY;
    } else {
      pointerSpeed *= 0.9;
    }

    // Advance click ripple waves
    for (let w = clickWaves.length - 1; w >= 0; w--) {
      clickWaves[w].radius += 8.5;
      clickWaves[w].strength *= 0.94;
      if (clickWaves[w].strength < 0.03 || clickWaves[w].radius > 340) {
        clickWaves.splice(w, 1);
      }
    }

    const influenceRadius = width < 640 ? 125 : 168;
    const influenceRadiusSq = influenceRadius * influenceRadius;
    const springK = 0.058;
    const damping = 0.82;

    const [br, bg, bb] = palette.base;
    const [ar, ag, ab] = palette.accent;
    const [sr, sg, sb] = palette.secondaryAccent || palette.accent;

    for (let i = 0; i < dots.length; i++) {
      const d = dots[i];

      // Calm antigravity orbital drift around resting point
      const targetX = d.homeX + Math.cos(t * d.driftSpeed + d.phase) * d.driftAmp;
      const targetY = d.homeY + Math.sin(t * d.driftSpeed * 0.85 + d.phase) * d.driftAmp;

      // Damped spring toward drifting equilibrium
      d.vx += (targetX - d.x) * springK;
      d.vy += (targetY - d.y) * springK;

      let targetHeat = 0;

      // Antigravity hover field: radial lift + gentle orbital swirl around cursor
      if (isPointerInside) {
        const dx = d.x - smoothPointerX;
        const dy = d.y - smoothPointerY;
        const distSq = dx * dx + dy * dy;

        if (distSq < influenceRadiusSq && distSq > 0.01) {
          const dist = Math.sqrt(distSq);
          const falloff = 1 - dist / influenceRadius;
          const eased = falloff * falloff;
          const nx = dx / dist;
          const ny = dy / dist;

          // Push gently outward with subtle tangential antigravity swirl
          const pushForce = eased * (2.6 + pointerSpeed * 0.14);
          const swirlForce = eased * (0.65 + pointerSpeed * 0.05);

          d.vx += nx * pushForce - ny * swirlForce;
          d.vy += ny * pushForce + nx * swirlForce;

          // Ring halo highlight peaks just outside the cursor center
          targetHeat = Math.min(1, falloff * 1.35);
        }
      }

      // Subtle click impulse wave
      for (let w = 0; w < clickWaves.length; w++) {
        const wave = clickWaves[w];
        const dx = d.x - wave.x;
        const dy = d.y - wave.y;
        const dist = Math.hypot(dx, dy);
        const band = Math.abs(dist - wave.radius);
        if (band < 36 && dist > 0.1) {
          const waveFalloff = (1 - band / 36) * wave.strength;
          d.vx += (dx / dist) * waveFalloff * 3.4;
          d.vy += (dy / dist) * waveFalloff * 3.4;
          targetHeat = Math.max(targetHeat, waveFalloff * 0.9);
        }
      }

      d.vx *= damping;
      d.vy *= damping;
      d.x += d.vx;
      d.y += d.vy;

      // Smooth color & scale heat decay
      d.heat += (targetHeat - d.heat) * (targetHeat > d.heat ? 0.22 : 0.09);

      const h = d.heat;
      const radius = d.baseRadius * (1 + h * 0.85);
      const alpha = lerp(palette.baseAlpha, palette.accentAlpha, h) * d.edgeFade;

      if (h > 0.02) {
        const tr = d.isGreenTint ? sr : ar;
        const tg = d.isGreenTint ? sg : ag;
        const tb = d.isGreenTint ? sb : ab;
        const r = Math.round(lerp(br, tr, h));
        const g = Math.round(lerp(bg, tg, h));
        const b = Math.round(lerp(bb, tb, h));
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
      } else {
        ctx.fillStyle = `rgba(${br}, ${bg}, ${bb}, ${alpha.toFixed(3)})`;
      }

      ctx.beginPath();
      ctx.arc(d.x, d.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    rafId = requestAnimationFrame(step);
  };

  const startLoop = () => {
    if (prefersReducedMotion()) {
      renderStatic();
      return;
    }
    if (!rafId && isVisible && !document.hidden) {
      rafId = requestAnimationFrame(step);
    }
  };

  const stopLoop = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  hero.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType === 'touch') return;
      const rect = hero.getBoundingClientRect();
      pointerX = event.clientX - rect.left;
      pointerY = event.clientY - rect.top;
      isPointerInside = true;
      startLoop();
    },
    { passive: true },
  );

  hero.addEventListener('pointerleave', () => {
    isPointerInside = false;
  });

  hero.addEventListener('click', (event) => {
    if (prefersReducedMotion()) return;
    if (event.target instanceof Element && event.target.closest('a, button, input, form')) return;
    const rect = hero.getBoundingClientRect();
    clickWaves.push({
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
      radius: 10,
      strength: 1,
    });
    startLoop();
  });

  // React instantly to theme switches
  const themeObserver = new MutationObserver(() => {
    palette = readDotPalette();
    if (prefersReducedMotion()) renderStatic();
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });

  // Pause animation when hero scrolls off-screen
  if ('IntersectionObserver' in window) {
    const visObserver = new IntersectionObserver(
      (entries) => {
        isVisible = Boolean(entries[0]?.isIntersecting);
        if (isVisible) startLoop();
        else stopLoop();
      },
      { threshold: 0.02 },
    );
    visObserver.observe(hero);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopLoop();
    else startLoop();
  });

  let resizeTimer = 0;
  window.addEventListener(
    'resize',
    () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        buildDotField();
        if (prefersReducedMotion()) renderStatic();
      }, 120);
    },
    { passive: true },
  );

  buildDotField();
  startLoop();
}
