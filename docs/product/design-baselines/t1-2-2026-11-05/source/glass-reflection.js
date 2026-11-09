(() => {
  const stage = document.querySelector('#scene > svg');
  const carriage = document.querySelector('#rail-carriage');
  const reflection = document.querySelector('#glass-reflection-motion');
  const ambient = document.querySelector('#glass-reflection-ambient');
  const toggle = document.querySelector('#reflection-toggle');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let enabled = true, raf = 0, last = 0;
  let x = 0, y = 0, light = 0, tx = 0, ty = 0, tl = 0;

  function paint() {
    reflection.setAttribute('transform', `translate(${x.toFixed(3)} ${y.toFixed(3)})`);
    ambient.setAttribute('opacity', light.toFixed(4));
  }
  function tick(now) {
    const dt = last ? Math.min((now - last) / 1000, .05) : 1 / 60;
    last = now;
    const ease = 1 - Math.exp(-8 * dt);
    x += (tx - x) * ease; y += (ty - y) * ease; light += (tl - light) * ease;
    if (Math.abs(tx - x) + Math.abs(ty - y) + Math.abs(tl - light) < .002) {
      x = tx; y = ty; light = tl; raf = 0; last = 0; paint(); return;
    }
    paint(); raf = requestAnimationFrame(tick);
  }
  function target(nx = 0, ny = 0, strength = 0) {
    tx = reduced.matches ? 0 : nx; ty = reduced.matches ? 0 : ny;
    tl = reduced.matches ? 0 : strength;
    if (!raf) raf = requestAnimationFrame(tick);
  }
  function neutral(immediate = false) {
    target();
    if (immediate || reduced.matches) {
      cancelAnimationFrame(raf); raf = 0; last = 0; x = y = light = 0; paint();
    }
  }
  stage.addEventListener('pointermove', event => {
    if (!enabled || event.pointerType === 'touch' || event.buttons || document.hidden) { neutral(); return; }
    const matrix = carriage.getScreenCTM();
    if (!matrix) return;
    const point = stage.createSVGPoint(); point.x = event.clientX; point.y = event.clientY;
    const local = point.matrixTransform(matrix.inverse());
    if (local.x < 527 || local.x > 753 || local.y < 159.5 || local.y > 546.7) { neutral(); return; }
    target((local.x - 640) / 113 * -5, (local.y - 353.1) / 193.6 * -3, .045);
  });
  stage.addEventListener('pointerleave', () => neutral());
  stage.addEventListener('pointerdown', () => neutral());
  // Moving the cassette invalidates the old pointer-to-glass relationship.
  new MutationObserver(() => neutral()).observe(carriage, {attributes: true, attributeFilter: ['transform']});
  toggle.addEventListener('click', () => {
    enabled = !enabled; neutral(true);
    toggle.setAttribute('aria-pressed', String(enabled));
    toggle.textContent = enabled ? '玻璃反射：开启' : '玻璃反射：关闭';
  });
  reduced.addEventListener('change', () => neutral(true));
  document.addEventListener('visibilitychange', () => { if (document.hidden) neutral(true); });
  window.addEventListener('blur', () => neutral(true));
  window.addEventListener('resize', () => neutral(true));
})();
