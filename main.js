(() => {
  const stage = document.querySelector('.stage');
  if (!stage) return;
  const details = document.querySelector('.details');
  const items = [...document.querySelectorAll('.menu a')];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const params = new URLSearchParams(location.search);
  const motionPreview = params.get('motion') === 'on';
  let current = 1;

  const wrap = value => ((value % items.length) + items.length) % items.length;
  const half = items.length / 2;
  const wheelOffset = value => wrap(value + half) - half;
  const glideDuration = 300;
  const flickDuration = 1100;
  const growthDelay = 15;
  const ease = t => t * t * (3 - 2 * t);
  const blend = progress => progress + .05 * Math.sin(2 * Math.PI * progress);
  let position = current;
  let destination = current;
  let emphasis = items.map((_, i) => Number(i === current));
  let sizes = emphasis.slice();
  let animation;
  let gestureStart = current;
  let scrolling = false;
  let hoverAfter = 0;

  const menu = stage.querySelector('.menu');
  const context = document.createElement('canvas').getContext('2d');
  context.textBaseline = 'middle';
  let row, metrics;

  function layout() {
    const style = getComputedStyle(menu);
    row = parseFloat(style.fontSize);
    // Measure once at large scale to avoid pixel rounding during growth.
    context.font = '1000px ' + style.fontFamily;
    metrics = items.map(item => {
      const {actualBoundingBoxAscent: above, actualBoundingBoxDescent: below} =
        context.measureText(item.textContent);
      return {height: (above + below) / 1000, correction: (above - below) / 2000};
    });
    paint();
  }

  function paint() {
    // Space the visible letters, including accents and descenders, on an 8px grid.
    const gap = Math.max(8, Math.round(row * .4 / 8) * 8);
    const labels = items.map((item, i) => {
      const size = row * .9 * (.856 + .607 * sizes[i]);
      const {height, correction} = metrics[i];
      return {item, i, offset: wheelOffset(i - position), size,
        height: height * size, correction: correction * size};
    }).sort((a, b) => a.offset - b.offset);

    // Interpolate the center between adjacent words as the wheel turns.
    let y = 0;
    for (const label of labels) {
      label.center = y + label.height / 2;
      y += label.height + gap;
    }
    const next = labels.findIndex(label => label.offset >= 0);
    const lower = labels[next];
    const upper = labels[next - 1];
    const origin = lower.center - lower.offset * (lower.center - upper.center);

    for (const {item, i, offset, size, correction, center} of labels) {
      const edge = Math.min(1, (half - Math.abs(offset)) * 2);
      item.style.fontSize = size + 'px';
      item.style.transform = `translateY(calc(-50% + ${center - origin + correction}px))`;
      item.style.opacity = edge * edge * (3 - 2 * edge);
      item.style.pointerEvents = edge < .5 ? 'none' : '';
      item.style.setProperty('--focus', emphasis[i]);
      item.classList.toggle('selected', i === current);
    }
  }

  // Move the rows and crossfade the text together.
  function move(value, fast = false, elapsed = 0) {
    cancelAnimationFrame(animation);
    const index = wrap(Math.round(value));
    const start = performance.now();
    const from = position;
    const fromEmphasis = emphasis;
    const fromSizes = sizes;
    destination = value;
    const skipMotion = reduced.matches && !motionPreview;
    const travelTime = fast ? Math.max(1, flickDuration - elapsed) : glideDuration;
    const duration = skipMotion || scrolling || stage.hidden ? 0 : travelTime;

    function render(now) {
      const t = duration ? Math.max(0, Math.min(1, (now - start) / duration)) : 1;
      // A flick covers most of its distance early and coasts into the last row.
      const progress = fast ? 1 - (1 - t) ** 4 : ease(t);
      position = from + (destination - from) * progress;
      // Keep both words close in size a little longer as they pass the center.
      const fade = blend(progress);
      const growthTime = duration ? Math.max(0, Math.min(1, (now - start - (fast ? 0 : growthDelay)) / duration)) : 1;
      const growth = blend(ease(growthTime));
      emphasis = fromEmphasis.map((weight, i) => {
        if (scrolling || fast) return Math.max(0, 1 - Math.abs(wheelOffset(i - position)));
        return weight + (Number(i === index) - weight) * fade;
      });
      sizes = fromSizes.map((size, i) => {
        if (scrolling || fast) return emphasis[i];
        return i === index ? size + (1 - size) * growth : size * (1 - fade);
      });
      const visibleIndex = fast ? wrap(Math.round(position)) : index;
      if (visibleIndex !== current && (fast || progress >= .5)) {
        current = visibleIndex;
        if (items.includes(document.activeElement)) items[current].focus({preventScroll: true});
      }
      paint();
      if (growthTime < 1) animation = requestAnimationFrame(render);
    }
    render(start);
  }

  function select(index) {
    scrolling = false;
    const row = Math.round(destination);
    move(row + wheelOffset(index - row));
  }

  function step(direction, fast = false, elapsed = 0) {
    scrolling = false;
    hoverAfter = performance.now() + (fast ? flickDuration - elapsed : glideDuration);
    move(Math.round(destination) + direction, fast, elapsed);
  }

  // Track the pointer's row on screen so moving labels cannot trigger
  // another turn under a stationary mouse.
  let pointerRow = null;
  menu.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || event.buttons) return;
    const row = Math.round((event.clientY - menu.getBoundingClientRect().top) / items[0].offsetHeight);
    if (row === pointerRow) return;
    pointerRow = row;
    if (!row || performance.now() < hoverAfter) return;
    const index = items.indexOf(event.target.closest('a'));
    if (index < 0 || index === wrap(Math.round(destination))) return;
    hoverAfter = performance.now() + glideDuration;
    select(index);
  });
  menu.addEventListener('pointerleave', () => { pointerRow = null; });
  items.forEach((item, i) => {
    item.addEventListener('focus', () => {
      if (current !== i && !stage.hidden) select(i);
    });
  });

  function scrollByRows(delta) {
    if (!scrolling) {
      destination = position;
      gestureStart = Math.round(position);
      scrolling = true;
    }
    hoverAfter = performance.now() + 220;
    move(destination + delta);
  }

  function settle(releaseSpeed) {
    const travel = destination - gestureStart;
    const coast = Math.max(-1.5, Math.min(1.5, releaseSpeed * 115));
    const projected = Math.round(destination + coast);
    const target = projected === gestureStart && Math.abs(travel) > .08
      ? gestureStart + Math.sign(travel) : projected;

    scrolling = false;
    move(target, Math.abs(travel) > 1 && Math.abs(releaseSpeed) > .006);
  }

  // Count only the initial push. Extra rows share the same landing time.
  let lastInput = -Infinity;
  let lastTurn = -Infinity;
  let previousDelta = 0;
  let peak = 0;
  let distance = 0;
  let turns = 0;
  let flickStart = 0;
  function turnWheel(event) {
    if (stage.hidden || event.ctrlKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    event.preventDefault();
    const now = performance.now();
    const unit = event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? innerHeight : 1;
    const delta = event.deltaY * unit;
    const strength = Math.abs(delta);
    const fresh = now - lastInput > 90 || delta * previousDelta < 0;
    const renewed = now - lastTurn > 180 && strength > Math.abs(previousDelta) * 2;
    const sustained = now - lastTurn >= 310 && strength >= peak * .8 && strength >= 2;
    lastInput = now;
    previousDelta = delta;
    hoverAfter = Math.max(hoverAfter, now + 180);
    if (fresh || renewed || sustained) {
      lastTurn = now;
      peak = distance = turns = 0;
    }
    peak = Math.max(peak, strength);
    if (strength < peak * .55 || now - lastTurn > 180) return;
    distance += strength;
    const rows = distance < 160 ? 1 : Math.min(10, 5 + Math.floor((distance - 160) / 64));
    if (rows > turns) {
      if (turns <= 1) flickStart = now;
      step(Math.sign(delta) * (rows - turns), rows > 1, now - flickStart);
      turns = rows;
    }
  }
  window.addEventListener('wheel', turnWheel, {passive: false});

  let touch;
  stage.addEventListener('touchstart', event => {
    const y = event.touches[0].clientY;
    if (event.touches.length !== 1) {
      if (touch?.dragging) settle(0);
      touch = null;
      return;
    }
    const pitch = items[0].offsetHeight;
    touch = {start: y, y, pitch, time: event.timeStamp, velocity: 0, dragging: false};
  }, {passive: true});
  stage.addEventListener('touchmove', event => {
    if (!touch) return;
    const y = event.touches[0].clientY;
    if (!touch.dragging && Math.abs(touch.start - y) < 6) return;
    touch.dragging = true;
    const delta = (touch.y - y) / touch.pitch;
    const elapsed = Math.max(8, event.timeStamp - touch.time);
    touch.velocity = .6 * touch.velocity + .4 * delta / elapsed;
    touch.time = event.timeStamp;
    scrollByRows(delta);
    touch.y = y;
  }, {passive: true});
  stage.addEventListener('touchend', event => {
    if (touch?.dragging) {
      event.preventDefault();
      settle(event.timeStamp - touch.time < 80 ? touch.velocity : 0);
    }
    touch = null;
  }, {passive: false});
  stage.addEventListener('touchcancel', () => {
    touch = null;
    select(current);
  });

  document.addEventListener('keydown', event => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    if (stage.hidden) {
      if (event.key === 'Escape') location.hash = 'main';
      return;
    }
    if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      step(event.key === 'ArrowDown' ? 1 : -1);
      if (!items.includes(document.activeElement)) items[current].focus({preventScroll: true});
    } else if (event.key === 'Enter' && document.activeElement === document.body) {
      items[current].click();
    }
  });

  function route() {
    const target = document.getElementById(location.hash.slice(1));
    const panel = [...details.children].find(el => el.id && el.contains(target));
    const returning = stage.hidden && !panel;
    stage.hidden = !!panel;
    details.hidden = !panel;
    document.querySelector('.site-footer').hidden = !panel;
    for (const el of details.children) {
      if (el.id) el.hidden = el !== panel;
    }
    if (panel) {
      select(items.findIndex(item => item.hash === '#' + panel.id));
      details.querySelector('.back').focus({preventScroll: true});
    } else if (returning || location.hash === '#main') {
      items[current].focus({preventScroll: true});
    }
    window.scrollTo({top: 0, behavior: 'instant'});
  }

  layout();
  window.addEventListener('resize', layout);
  document.fonts.ready.then(layout);
  new MutationObserver(layout).observe(menu, {childList: true, subtree: true});
  window.addEventListener('hashchange', route);
  route();
})();
