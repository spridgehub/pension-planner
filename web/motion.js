/* Shared motion and chart helpers (window.PP), loaded before the page scripts.
   Motion explains change and never decorates: charts draw in the first time they scroll into view
   and glide between values when settings change; figures count to new values; panels fade and rise
   once on first view. Everything is off under prefers-reduced-motion. */
(function () {
  const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
  const EASE = 'cubic-bezier(.23, 1, .32, 1)';
  const PP = {
    get reduced() { return reduced(); },
    // Chart.js animation settings: a first draw, then quicker transitions between values.
    get anim() { return reduced() ? false : { duration: 650, easing: 'easeOutQuart' }; },
  };

  // Charts: update an existing chart in place (so it glides) when its shape is unchanged; create it
  // only once its canvas is near the viewport (so it draws in as you reach it).
  const pending = new Map();
  let io = null;
  const observer = () => {
    if (io || !('IntersectionObserver' in window)) return io;
    io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const job = pending.get(e.target);
        if (job) { pending.delete(e.target); io.unobserve(e.target); job(); }
      }
    }, { rootMargin: '120px 0px' });
    return io;
  };
  const sameShape = (c, cfg) => c && c.config.type === cfg.type && c.data.datasets.length === cfg.data.datasets.length
    && c.data.datasets.every((d, i) => (d.type ?? null) === (cfg.data.datasets[i].type ?? null));
  PP.chart = function (registry, canvas, cfg) {
    if (!canvas) return null;
    const key = canvas.id || canvas;
    const old = registry[key];
    cfg.options = cfg.options || {};
    if (cfg.options.animation !== false) cfg.options.animation = PP.anim;
    if (sameShape(old, cfg) && old.canvas === canvas) {
      old.data.labels = cfg.data.labels;
      cfg.data.datasets.forEach((d, i) => { Object.assign(old.data.datasets[i], d); });
      old.options = cfg.options;
      if (cfg.plugins) old.config.plugins = cfg.plugins;
      old.update(reduced() ? 'none' : undefined);
      return old;
    }
    if (old) { old.destroy(); delete registry[key]; }
    const make = () => { registry[key] = new Chart(canvas, cfg); return registry[key]; };
    const rect = canvas.getBoundingClientRect();
    const visible = canvas.offsetParent !== null && rect.bottom > -120 && rect.top < innerHeight + 120;
    const obs = observer();
    if (visible || !obs || reduced()) return make();
    pending.set(canvas, make);
    obs.observe(canvas);
    return null;
  };

  // Count a figure from its last shown value to a new one.
  PP.tween = function (el, to, fmt, ms = 600) {
    if (!el) return;
    const from = parseFloat(el.dataset.v);
    el.dataset.v = to;
    if (reduced() || !isFinite(from) || !isFinite(to) || from === to) { el.textContent = fmt(to); return; }
    const t0 = performance.now();
    cancelAnimationFrame(el._raf);
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 4);
      el.textContent = fmt(from + (to - from) * e);
      if (k < 1) el._raf = requestAnimationFrame(step);
    };
    el._raf = requestAnimationFrame(step);
  };

  // Panels fade and rise a few pixels the first time they come into view.
  PP.reveal = function (root = document) {
    if (reduced() || !('IntersectionObserver' in window)) return;
    const els = root.querySelectorAll('.panel:not(.revealed), .strip:not(.revealed)');
    const ro = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); ro.unobserve(e.target); }
    }, { rootMargin: '0px 0px -40px 0px' });
    els.forEach((el) => {
      el.classList.add('revealed');
      const r = el.getBoundingClientRect();
      if (r.top < innerHeight && r.bottom > 0) { el.classList.add('in'); return; }
      ro.observe(el);
    });
  };

  // Cross-fade between pages where the browser supports view transitions.
  PP.transition = function (fn) {
    if (reduced() || !document.startViewTransition) { fn(); return; }
    document.startViewTransition(fn);
  };
  PP.EASE = EASE;
  window.PP = PP;
})();
