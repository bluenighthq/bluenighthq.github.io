// Home page: the moon game in the hero, and one small demo per app.
{
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  // Fits a canvas to its box and returns a context in CSS pixels.
  const fit = (canvas) => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const c = canvas.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { c, w, h };
  };

  // Same town on every visit.
  const seeded = (seed) => () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  /* ---------- Skins: from the game's shop. The hero moon takes their colour. ---------- */
  const skins = [
    { id: 'Classic', c: '#ffeb00', edge: '#b8a600', shape: 'square' },
    { id: 'Mint', c: '#5cf2b8', edge: '#2f9f74', shape: 'rounded' },
    { id: 'Lava', c: '#ff6b29', edge: '#b03f0c', shape: 'square' },
    { id: 'Ice', c: '#8ce0ff', edge: '#4796b5', shape: 'circle' },
    { id: 'Neon', c: '#ff5cc6', edge: '#b02380', shape: 'diamond' },
    { id: 'Ghost', c: '#f2f2f2', edge: '#9a9a9a', shape: 'rounded' },
    { id: 'Gold', c: '#ffc733', edge: '#b37f00', shape: 'diamond' },
  ];
  const radius = { square: '0', rounded: '28%', circle: '50%', diamond: '0' };
  const turn = { square: '0deg', rounded: '0deg', circle: '0deg', diamond: '45deg' };
  let skin = skins[0];

  for (const s of skins) {
    const label = document.createElement('label');
    label.title = s.id;
    const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'skin', value: s.id, checked: s === skin });
    input.setAttribute('aria-label', s.id);
    const swatch = document.createElement('i');
    swatch.style.cssText = `--c:${s.c};--r:${radius[s.shape]};--t:${turn[s.shape]}`;
    label.append(input, swatch);
    $('skins').append(label);
    input.addEventListener('change', () => {
      skin = s;
      root.style.setProperty('--block', s.c);
      root.style.setProperty('--block-edge', s.edge);
      tint();
      paint();
      paintTown();
    });
  }

  /* ---------- Town ---------- */
  // Rows of roofs from far to near. Lit windows are shared by the hero and the footer.
  const layers = [
    { fill: '#1c34b8', min: .55, max: 1, w: [46, 92] },
    { fill: '#142791', min: .34, max: .74, w: [64, 120] },
    { fill: '#0c1a6b', min: .16, max: .5, w: [84, 150] },
  ];
  const buildTown = (w, h) => {
    const rnd = seeded(77);
    const houses = [], windows = [];
    layers.forEach((l, depth) => {
      for (let x = -20 - depth * 18; x < w;) {
        const bw = l.w[0] + rnd() * (l.w[1] - l.w[0]);
        const bh = h * (l.min + rnd() * (l.max - l.min));
        houses.push({ x, w: bw + 1, h: bh, depth, mast: rnd() < .22, step: rnd() < .35 });
        // Only the two nearer rows have windows.
        if (depth) {
          const s = (depth === 1 ? 9 : 13) - (w < 700 ? 2 : 0), g = s * (w < 700 ? .9 : 1.25);
          const cols = Math.floor((bw - g) / (s + g)), rows = Math.floor((bh - g) / (s + g));
          const left = x + (bw - cols * (s + g) + g) / 2;
          for (let r = 0; r < Math.min(rows, 5); r++) for (let c = 0; c < cols; c++) {
            if (rnd() < .3) continue;
            windows.push({ x: left + c * (s + g), y: bh - g - r * (s + g), s, depth, order: rnd() });
          }
        }
        x += bw;
      }
    });
    // A window behind a nearer roof would light up unseen, so those are left out.
    const near = houses.filter((b) => b.depth === 2);
    const open = windows
      .filter((v) => v.y > 66 && v.x > 0 && v.x + v.s < w)
      .filter((v) => v.depth === 2 || !near.some((b) => v.x < b.x + b.w && v.x + v.s > b.x && v.y - v.s < b.h + 14))
      .sort((a, b) => a.order - b.order);
    return { houses, open };
  };

  const drawTown = (c, town, h, count, glow) => {
    layers.forEach((l, depth) => {
      c.fillStyle = l.fill;
      for (const b of town.houses) {
        if (b.depth !== depth) continue;
        c.fillRect(b.x, h - b.h, b.w, b.h);
        if (b.step) c.fillRect(b.x + b.w * .2, h - b.h - 12, b.w * .45, 13);
        if (b.mast) c.fillRect(b.x + b.w * .7, h - b.h - 26, 3, 27);
      }
      town.open.forEach((v, i) => {
        if (v.depth !== depth) return;
        c.fillStyle = i < count ? skin.c : depth === 1 ? '#1e36b0' : '#162a8c';
        const grow = i === count - 1 ? glow * 5 : 0;
        c.fillRect(v.x - grow, h - v.y - grow, v.s + grow * 2, v.s + grow * 2);
      });
    });
  };

  /* ---------- Hero game ---------- */
  const hero = $('hero'), sky = $('sky'), status = $('lit');
  const GRAVITY = 3750;           // same as in Gapdrop, in px per second squared
  let view, town, townH, stars, size, moonX, moonY, rowY, rowH;
  let clouds = [], scroll = 0, block = null, bits = [], rest = 1, glow = 0;
  let base = 9, won = 0, lit = 0, tries = 0, touched = false, paused = still.matches, seen = true, last = 0;

  // Distance and time from the moon to the clouds. Phones have a much shorter drop.
  const reach = () => rowY - size / 2 - moonY;
  const fallTime = () => Math.sqrt(2 * reach() / GRAVITY);
  const shown = () => base + won;
  const speed = () => Math.min(150 + lit * 3, 240) * (view.w < 700 ? .8 : 1);
  const say = () => {
    if (!touched) status.textContent = still.matches ? 'Press the button to light a window.' : 'Tap anywhere in the sky to drop it yourself.';
    else if (shown() >= town.open.length) status.textContent = 'Every window is lit. Good night.';
    else if (!lit) status.textContent = tries ? 'It hit a cloud. Wait for the gap.' : 'Tap when a gap is about to arrive.';
    else status.textContent = `${lit} ${lit === 1 ? 'window' : 'windows'} lit.` + (lit >= 5 ? ' Gapdrop is this, but faster.' : '');
  };

  // Each cloud carries the gap that follows it.
  const grow = () => {
    let end = clouds.length ? clouds.at(-1).x + clouds.at(-1).w + clouds.at(-1).gap : -80;
    while (end < scroll + view.w + 400) {
      const w = size * (2.5 + Math.random() * 2.6);
      const gap = size * (2.1 + Math.random() * .9);
      clouds.push({ x: end, w, gap, puff: .1 + Math.random() * .22, puffW: .32 + Math.random() * .14 });
      end += w + gap;
    }
    while (clouds.length && clouds[0].x + clouds[0].w + clouds[0].gap < scroll - 60) clouds.shift();
  };

  const layout = () => {
    view = fit(sky);
    const { w, h } = view, small = w < 700, under = w < 960;
    size = small ? 40 : under ? 54 : 68;
    townH = h * (small ? .24 : .25);
    const textEnd = document.querySelector('.pitch .row').getBoundingClientRect().bottom - hero.getBoundingClientRect().top;
    rowH = small ? 26 : 42;
    // On narrower screens the moon hangs under the text, otherwise to the right of it.
    moonX = small ? w * .5 : under ? w * .72 : Math.min(w * .8, w / 2 + 470);
    rowY = under ? Math.max(textEnd + size * 2.9, h * .7) : Math.max(textEnd + 60, h * .65);
    moonY = under ? textEnd + size * 1.2 : h * .3;
    town = buildTown(w, townH);
    base = Math.min(9, Math.round(town.open.length * .25));
    const rnd = seeded(9);
    stars = Array.from({ length: small ? 26 : 60 }, () => ({ x: rnd() * w, y: 70 + rnd() * (rowY - 90), s: rnd() < .2 ? 4 : 2 }));
    clouds = [];
    scroll = 0;
    grow();
    if (still.matches) {
      // Without motion the clouds stand still with a gap under the moon.
      const first = clouds.find((k) => k.x + k.w > moonX - 40) || clouds[0];
      scroll = first.x + first.w + first.gap / 2 - moonX;
      grow();
    }
    paint();
  };

  // The moon's face is a grey picture, tinted with a pale version of the skin's colour.
  const face = new Image();
  const tinted = document.createElement('canvas');
  const tint = () => {
    const c = tinted.getContext('2d');
    const all = [0, 0, tinted.width = tinted.height = 256, 256];
    c.fillStyle = skin.c;
    c.fillRect(...all);
    c.fillStyle = 'rgba(255,243,220,.62)';
    c.fillRect(...all);
    if (face.naturalWidth) {
      c.globalCompositeOperation = 'multiply';
      c.drawImage(face, ...all);
    }
    c.globalCompositeOperation = 'destination-in';
    c.fillStyle = '#000';
    c.beginPath();
    c.arc(128, 128, 127.5, 0, 7);
    c.fill();
  };
  face.onload = () => { tint(); paint(); };
  face.src = '/assets/moon-full.webp';
  tint();

  const drawMoon = (c, x, y, s) => {
    const g = c.createRadialGradient(x, y, s * .45, x, y, s * 1.15);
    g.addColorStop(0, 'rgba(255,248,225,.3)');
    g.addColorStop(.35, 'rgba(255,248,225,.1)');
    g.addColorStop(1, 'rgba(255,248,225,0)');
    c.fillStyle = g;
    c.fillRect(x - s * 1.2, y - s * 1.2, s * 2.4, s * 2.4);
    c.drawImage(tinted, x - s / 2, y - s / 2, s, s);
  };

  const paint = () => {
    if (!view) return;
    const { c, w, h } = view;
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#1a30b8');
    g.addColorStop(.75, '#3f66f5');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(255,255,255,.5)';
    for (const s of stars) c.fillRect(s.x, s.y, s.s, s.s);

    drawTown(c, town, h, shown(), glow);

    // A falling moon leaves a streak. Clouds are drawn after it, so it passes behind them.
    if (block && !block.hit) {
      const top = Math.max(moonY, block.y - size * 3);
      const t = c.createLinearGradient(0, top, 0, block.y);
      t.addColorStop(0, skin.c + '00');
      t.addColorStop(1, skin.c + '88');
      c.fillStyle = t;
      c.globalCompositeOperation = 'screen';
      c.beginPath();
      c.moveTo(moonX - size * .48, block.y);
      c.lineTo(moonX - size * .12, top);
      c.lineTo(moonX + size * .12, top);
      c.lineTo(moonX + size * .48, block.y);
      c.fill();
      c.globalCompositeOperation = 'source-over';
      drawMoon(c, moonX, block.y, size);
    }
    if (rest > 0) {
      drawMoon(c, moonX, moonY, size * rest);
    }

    for (const k of clouds) {
      const x = k.x - scroll;
      c.fillStyle = '#c9d6ff';
      c.beginPath();
      c.roundRect(x, rowY, k.w, rowH, rowH / 2);
      c.roundRect(x + k.w * k.puff, rowY - rowH * .7, k.w * k.puffW, rowH * 1.4, rowH * .7);
      c.roundRect(x + k.w * (k.puff + k.puffW * .7), rowY - rowH * .35, k.w * k.puffW * .6, rowH, rowH * .5);
      c.fill();
    }
    c.fillStyle = skin.c;
    for (const b of bits) {
      c.globalAlpha = Math.max(b.life, 0);
      c.fillRect(b.x, b.y, b.s, b.s);
    }
    c.globalAlpha = 1;
  };

  const burst = (y, n) => {
    for (let i = 0; i < n; i++) bits.push({ x: moonX, y, s: 4 + Math.random() * 7, vx: (Math.random() - .5) * 420, vy: -Math.random() * 320, life: 1 });
  };
  const clear = (at) => clouds.some((k) => {
    const l = k.x + k.w - at, r = l + k.gap;
    // Cloud ends are round, so a moon that only brushes one still gets through.
    const slack = size * .15;
    return l - slack <= moonX - size / 2 && moonX + size / 2 <= r + slack;
  });
  const score = () => {
    // Playing by itself, the page leaves at least half the town dark for the visitor.
    if (touched || shown() < town.open.length / 2) won++;
    if (touched) { lit++; say(); }
    glow = 1;
    paintTown();
  };

  const drop = () => {
    if (block || rest < 1) return;
    if (still.matches) { score(); glow = 0; paint(); return; }
    block = { y: moonY, t: 0 };
    rest = 0;
  };

  const step = (dt) => {
    scroll += speed() * dt;
    grow();
    if (block) {
      block.t += dt;
      block.y = moonY + GRAVITY * block.t * block.t / 2;
      if (block.y - moonY >= reach() && !block.done) {
        tries++;
        // Judge at the middle of the pass so near misses go the player's way.
        if (clear(scroll + speed() * .04)) block.done = true;
        else { block.hit = true; burst(rowY - size / 2, 18); if (touched && !lit) say(); }
      }
      if (block.hit || block.y > view.h - townH * .35) {
        if (block.done) score();
        block = null;
      }
    } else if (rest < 1) rest = Math.min(1, rest + dt * 8);
    else if (!touched) {
      // Until someone taps, the page plays by itself.
      const lead = scroll + speed() * (fallTime() + .04);
      const next = clouds.find((k) => k.x + k.w + k.gap - lead > moonX);
      if (next && Math.abs(next.x + next.w + next.gap / 2 - lead - moonX) < 4) drop();
    }
    glow = Math.max(0, glow - dt * 3);
    for (const b of bits) { b.x += b.vx * dt; b.y += b.vy * dt; b.vy += 900 * dt; b.life -= dt * 1.7; }
    bits = bits.filter((b) => b.life > 0);
  };

  const loop = (now) => {
    if (paused || !seen) { last = 0; return; }
    if (last) step(Math.min((now - last) / 1000, .05));
    last = now;
    paint();
    requestAnimationFrame(loop);
  };
  const run = () => { if (!last) { last = performance.now(); requestAnimationFrame(loop); } };

  const play = () => {
    if (!touched) { touched = true; say(); }
    if (paused && !still.matches) setPaused(false);
    drop();
  };
  const setPaused = (on) => {
    paused = on;
    $('pause').textContent = on ? 'Play animation' : 'Pause animation';
    $('pause').setAttribute('aria-pressed', on);
    root.classList.toggle('paused', on);
    if (!on) run();
  };
  $('drop').addEventListener('click', (e) => { e.stopPropagation(); play(); });
  $('pause').addEventListener('click', (e) => { e.stopPropagation(); setPaused(!paused); });
  hero.addEventListener('click', (e) => { if (!e.target.closest('a')) play(); });
  if (still.matches) $('pause').hidden = true;

  const heroSight = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen && !paused) run(); });
  heroSight.observe(hero);
  document.addEventListener('visibilitychange', () => { last = 0; if (!document.hidden && seen && !paused) run(); });

  /* ---------- Footer town ---------- */
  const paintTown = () => {
    const { c, w, h } = fit($('town'));
    c.clearRect(0, 0, w, h);
    drawTown(c, buildTown(w, h * .72), h, shown() + 12, 0);
  };

  /* ---------- Hydri: pour (does nothing while the section is hidden) ---------- */
  const GOAL = 2400;
  let ml = 1218;
  const pour = (to) => {
    ml = Math.min(to, 6000);
    $('ml').textContent = ml.toLocaleString('en-US');
    $('water').style.setProperty('--dry', `${Math.max(0, 100 - (ml / GOAL) * 100)}%`);
    $('goal').textContent = ml >= GOAL ? 'Goal reached. Hydri stops reminding you for the day.' : `${(GOAL - ml).toLocaleString('en-US')} ml to go.`;
  };
  document.querySelectorAll('[data-ml]').forEach((b) => b.addEventListener('click', () => pour(ml + Number(b.dataset.ml))));
  $('empty')?.addEventListener('click', () => pour(0));

  /* ---------- Clyro: noise ---------- */
  const strength = $('strength');
  const paintWave = () => {
    const { c, w, h } = fit($('wave'));
    const v = strength.value / 100, rnd = seeded(41);
    const pitch = w < 700 ? 7 : 11, bar = pitch * .55, mid = h / 2;
    for (let i = 0, x = pitch / 2; x < w; i++, x += pitch) {
      // Speech comes in phrases with pauses between them. Noise fills everything.
      const phrase = Math.max(0, Math.sin(i / 7.3) + Math.sin(i / 3.1) * .45 + .15);
      const voice = Math.min(1, phrase * (.35 + rnd() * .5)) * h * .78;
      const noise = (.1 + rnd() * .2) * h * (1 - v);
      if (noise > 1) {
        c.fillStyle = '#7c8cb5';
        c.beginPath();
        c.roundRect(x - bar / 2, mid - (voice + noise) / 2, bar, voice + noise, bar / 2);
        c.fill();
      }
      const clean = Math.max(voice, 3);
      c.fillStyle = voice > 3 ? '#5ab8ff' : '#2d4a86';
      c.beginPath();
      c.roundRect(x - bar / 2, mid - clean / 2, bar, clean, bar / 2);
      c.fill();
    }
  };
  const tune = () => {
    const v = Number(strength.value);
    const word = v === 0 ? 'Off' : v < 34 ? 'Light' : v < 67 ? 'Medium' : v < 100 ? 'Strong' : 'Maximum';
    $('level').textContent = word;
    strength.setAttribute('aria-valuetext', word);
    strength.style.setProperty('--at', `${v}%`);
    paintWave();
  };
  strength.addEventListener('input', tune);

  /* ---------- Start ---------- */
  const all = () => { layout(); paintTown(); paintWave(); };
  say();
  all();
  tune();
  // Lay out again when the hero changes size, which includes the web font arriving.
  let box = `${hero.clientWidth}x${hero.clientHeight}`;
  const heroSize = new ResizeObserver(() => {
    const now = `${hero.clientWidth}x${hero.clientHeight}`;
    if (now !== box) { box = now; all(); }
  });
  heroSize.observe(hero);
  document.fonts?.ready.then(layout);
  if (!paused) run();
}
