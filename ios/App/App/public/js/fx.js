/* Canvas weather effects behind the hero — Breezy's animated backgrounds,
   kept deliberately cheap so it doesn't chew battery on a phone.

   Three layers, back to front:
     1. the day's weather  — rain, drizzle, downpour, snow, sleet, hail, fog,
        haze, drifting cloud, a clear day's sun glow, a clear night's stars;
     2. the season         — snowflakes in winter, green leaves and blossom
        in spring, bugs in summer, falling leaves in autumn, migrating geese;
     3. the odd event      — lightning, aurora, a shooting star, diamond dust.
   Wind runs through all of it: rain slants harder, snow and leaves are blown
   sideways faster, cloud drifts quicker, and a gale adds streaks of its own.

   The season is read from the temperature as well as the calendar. Calgary in
   late November is winter whatever the month says, and the earlier version —
   which went by month alone — kept dropping autumn leaves through a -10 °C
   freeze. */

let raf = null, canvas = null, ctx = null;
let parts = [], kind = 'clouds', W = 0, H = 0, dpr = 1;
let running = false;
let opts = {}, extras = [];
/* Wind is a live value rather than part of the scene: a gust picking up
   should speed everything up on the next frame, not restart the particles. */
let windK = 0, windTarget = 0;
/* Cross-fade: when the weather changes, the outgoing scene keeps moving and
   fades out while the new one fades in, rather than one replacing the other
   in a single frame. M is the opacity every draw call is multiplied by. */
const FADE_S = 1.6;          // one scene to another
const FADE_IN_S = 2.6;       // from an empty sky, once the weather has loaded
let fading = null, fadeT = 0, fadeLen = FADE_S, M = 1, sig = '';

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

/* Returns false when the canvas has no layout yet. On a phone the first paint
   can land before the sky element has been measured, and seeding a field into a
   zero-area canvas leaves it permanently empty with nothing to retry it. */
function resize() {
  if (!canvas || !ctx) return false;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return false;

  dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = w; H = h;
  canvas.width = Math.floor(W * dpr);
  canvas.height = Math.floor(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  seed();
  return true;
}

/* ── layer 1: the weather ──────────────────────────── */

/* How hard it is coming down, from the condition: a drizzle is a scattering
   of fine drops, a downpour a curtain. */
const LEVEL = {
  drizzle: .45, rainshower: .8, rain: 1, heavyrain: 1.7, thunderrain: 1.4,
  snowshower: .7, snow: 1, heavysnow: 1.8, sleet: .8, freezing: .8, hail: 1,
};

function seed() {
  parts = [];
  const area = (W * H) / 1000;
  const lv = LEVEL[opts.condition] ?? 1;
  if (kind === 'rain') {
    const fine = opts.condition === 'drizzle';
    for (let i = 0; i < Math.min(320, area * 0.5 * lv); i++)
      parts.push({ x: rand(-W * .3, W), y: rand(0, H), l: fine ? rand(5, 10) : rand(9, 22) * Math.min(1.3, lv),
        v: fine ? rand(300, 460) : rand(420, 760), o: fine ? rand(.14, .32) : rand(.18, .5) });
  } else if (kind === 'snow') {
    for (let i = 0; i < Math.min(240, area * 0.34 * lv); i++)
      parts.push({ x: rand(0, W), y: rand(0, H), r: rand(1.2, 3.4), v: rand(22, 62), d: rand(0, 6.28), o: rand(.4, .9) });
  } else if (kind === 'sleet') {
    // rain with ice pellets through it: freezing rain and sleet
    for (let i = 0; i < Math.min(200, area * 0.36 * lv); i++) {
      const ice = Math.random() < .35;
      parts.push({ x: rand(-W * .3, W), y: rand(0, H), ice, l: rand(8, 16), r: rand(1.2, 2), v: ice ? rand(260, 380) : rand(420, 680), o: rand(.25, .55) });
    }
  } else if (kind === 'hail') {
    for (let i = 0; i < Math.min(120, area * 0.2); i++)
      parts.push({ x: rand(0, W), y: rand(0, H), r: rand(1.6, 3.2), v: rand(520, 820), o: rand(.5, .9), b: 0 });
  } else if (kind === 'stars') {
    for (let i = 0; i < Math.min(110, area * 0.26); i++)
      parts.push({ x: rand(0, W), y: rand(0, H * 0.72), r: rand(.5, 1.5), tw: rand(0, 6.28), sp: rand(.6, 2.2) });
  } else if (kind === 'sun') {
    // a soft glow up in one corner and a few motes of light drifting through it
    for (let i = 0; i < 14; i++)
      parts.push({ x: rand(0, W), y: rand(0, H * .7), r: rand(1, 2.4), ph: rand(0, 6.28), sp: rand(.3, .9), v: rand(3, 9) });
  } else if (kind === 'fog' || kind === 'haze') {
    for (let i = 0; i < 9; i++)
      parts.push({ x: rand(-W * .3, W), y: rand(H * .12, H * .88), w: rand(W * .5, W * 1.2), h: rand(50, 130), v: rand(4, 13), o: rand(.08, .17) });
  } else {
    for (let i = 0; i < 6; i++)
      parts.push({ x: rand(-W * .3, W), y: rand(H * .08, H * .55), w: rand(W * .35, W * .8), h: rand(30, 76), v: rand(5, 16), o: rand(.05, .12) });
  }
  extras = pickExtras().map((e) => ({ ...e, ps: e.seed() }));
}

function blob(p, colour = '#fff') {
  ctx.globalAlpha = (p.o) * M;
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.ellipse(p.x + p.w / 2, p.y, p.w / 2, p.h / 2, 0, 0, Math.PI * 2);
  ctx.fill();
}

function crystal(x, y, size, rot) {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(rot);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.1; ctx.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(0, size);
    ctx.moveTo(0, size * .55); ctx.lineTo(size * .22, size * .75);
    ctx.moveTo(0, size * .55); ctx.lineTo(-size * .22, size * .75);
    ctx.stroke();
  }
  ctx.restore();
}

/* Sideways speed, px/s, for things the wind carries. A light breeze barely
   moves them; at 60 km/h they are going sideways faster than down. */
const drift = (light) => light + windK * 55;

function drawScene(kind, parts, extras, dt, ts) {
  if (!kind) return;
  const slant = 0.22 + windK * 0.28;           // rain angle leans with the wind
  if (kind === 'rain') {
    ctx.strokeStyle = '#cfe4f7'; ctx.lineWidth = opts.condition === 'drizzle' ? 1 : 1.3; ctx.lineCap = 'round';
    for (const p of parts) {
      ctx.globalAlpha = (p.o) * M;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.l * slant, p.y + p.l);
      ctx.stroke();
      p.y += p.v * dt; p.x -= p.v * dt * slant;
      if (p.y > H) { p.y = -20; p.x = rand(0, W * (1.2 + slant)); }
    }
  } else if (kind === 'snow') {
    ctx.fillStyle = '#fff';
    for (const p of parts) {
      p.d += dt * 1.1;
      ctx.globalAlpha = (p.o) * M;
      const x = p.x + Math.sin(p.d) * 9;
      if (p.r > 3.1) crystal(x, p.y, p.r * 2.2, p.d * .4);
      else { ctx.beginPath(); ctx.arc(x, p.y, p.r, 0, Math.PI * 2); ctx.fill(); }
      p.y += p.v * dt * (1 + windK * .3);
      p.x += drift(0) * dt * (p.r / 3);
      if (p.y > H + 6) { p.y = -6; p.x = rand(-W * windK * .5, W); }
      if (p.x > W + 10) p.x = -10;
    }
  } else if (kind === 'sleet') {
    ctx.lineCap = 'round';
    for (const p of parts) {
      ctx.globalAlpha = (p.o) * M;
      if (p.ice) {
        ctx.fillStyle = '#eef6ff';
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.28); ctx.fill();
      } else {
        ctx.strokeStyle = '#cfe4f7'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.l * slant, p.y + p.l); ctx.stroke();
      }
      p.y += p.v * dt; p.x -= p.v * dt * slant;
      if (p.y > H) { p.y = -20; p.x = rand(0, W * (1.2 + slant)); }
    }
  } else if (kind === 'hail') {
    ctx.fillStyle = '#ffffff';
    for (const p of parts) {
      ctx.globalAlpha = (p.o) * M;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.28); ctx.fill();
      p.y += p.v * dt; p.x -= p.v * dt * slant * .5;
      if (p.y > H) { p.y = -10; p.x = rand(0, W * 1.2); }
    }
  } else if (kind === 'stars') {
    ctx.fillStyle = '#fff';
    for (const p of parts) {
      p.tw += dt * p.sp;
      ctx.globalAlpha = (0.35 + Math.sin(p.tw) * 0.32) * M;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'sun') {
    // glow anchored top-right, breathing very slowly
    const t = ts / 1000, cx = W * .82, cy = H * .1, R = Math.max(W, H) * .55;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
    const a = .22 + .04 * Math.sin(t * .4);
    g.addColorStop(0, `rgba(255,236,170,${a})`); g.addColorStop(.35, `rgba(255,224,150,${a * .35})`); g.addColorStop(1, 'rgba(255,220,140,0)');
    ctx.globalAlpha = M; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff6d8';
    for (const p of parts) {
      p.ph += dt * p.sp; p.y -= p.v * dt; p.x += (drift(2) - 2) * dt * .3 + Math.sin(p.ph) * 4 * dt;
      if (p.y < -5) { p.y = H * .7; p.x = rand(0, W); }
      if (p.x > W + 5) p.x = -5;
      ctx.globalAlpha = (.25 + .25 * Math.sin(p.ph)) * M;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.28); ctx.fill();
    }
  } else {
    // cloud, fog and haze banks — haze and smoke are tinted warm
    const tint = kind === 'haze' ? '#f1d9b0' : '#fff';
    for (const p of parts) {
      blob(p, tint);
      p.x += p.v * dt * (1 + windK * 1.6);
      if (p.x > W + 40) p.x = -p.w - 40;
    }
  }
  for (const e of extras) { ctx.save(); ctx.globalAlpha = M; e.draw(e.ps, dt, ts); ctx.restore(); }
}

/* ── layer 2: the season ───────────────────────────── */

function leafShape(len, wid) {
  ctx.beginPath();
  ctx.moveTo(0, -len);
  ctx.quadraticCurveTo(wid, 0, 0, len);
  ctx.quadraticCurveTo(-wid, 0, 0, -len);
  ctx.fill();
}

function petalShape(r) {
  ctx.beginPath();
  ctx.ellipse(0, 0, r, r * .62, 0, 0, 6.28);
  ctx.fill();
}

const FALL = ['#E8762C', '#D9472B', '#F2B33D', '#B5562A', '#E89B2F'];
const LATE_FALL = ['#8A5A32', '#A0683A', '#6E4A2C', '#B07A44'];            // what is left by November
const SPRING = ['#9FD98A', '#7CCB6A', '#B6E39A', '#6DBF5A', '#C8EBA8', '#FFD3E2', '#FFFFFF'];  // mostly new green, some blossom

/* Anything the wind carries down the screen: leaves, petals, seed fluff. */
const DRIFTERS = (palette, n, size, shape = 'leaf') => ({
  seed: () => Array.from({ length: n }, () => ({
    x: rand(0, W), y: rand(-H, H), s: rand(.7, 1.2) * size, v: rand(24, 52),
    sw: rand(0, 6.28), sp: rand(.8, 1.8), rot: rand(0, 6.28), c: pick(palette),
  })),
  draw(ps, dt) {
    for (const p of ps) {
      p.sw += dt * p.sp * (1 + windK * .6); p.rot += dt * p.sp * (.9 + windK);
      p.y += p.v * dt * (1 - Math.min(.5, windK * .15));      // a strong wind holds them up
      p.x += Math.sin(p.sw) * 22 * dt + drift(8) * dt;
      if (p.y > H + 20 || p.x > W + 30) { p.y = rand(-40, H * .3); p.x = rand(-W * windK * .4 - 20, W * .5); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.scale(1, .55 + .45 * Math.abs(Math.cos(p.sw)));     // tumbling
      ctx.globalAlpha = .85 * M; ctx.fillStyle = p.c;
      if (shape === 'petal' || (shape === 'mixed' && (p.c === '#FFD3E2' || p.c === '#FFFFFF'))) petalShape(3.6 * p.s);
      else leafShape(6 * p.s, 4.2 * p.s);
    }
  },
});

/* Dandelion fluff in early summer: tiny seeds rising and wandering. */
const FLUFF = {
  seed: () => Array.from({ length: 10 }, () => ({ x: rand(0, W), y: rand(H * .2, H), v: rand(6, 14), ph: rand(0, 6.28) })),
  draw(ps, dt) {
    ctx.strokeStyle = '#fff'; ctx.lineWidth = .7;
    for (const p of ps) {
      p.ph += dt; p.y -= p.v * dt; p.x += drift(6) * dt + Math.sin(p.ph) * 6 * dt;
      if (p.y < -10 || p.x > W + 10) { p.y = H + 10; p.x = rand(-20, W); }
      ctx.globalAlpha = .7 * M;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + Math.cos(a) * 3.2, p.y + Math.sin(a) * 3.2); }
      ctx.stroke();
    }
  },
};

const FIREFLIES = {
  seed: () => Array.from({ length: 12 }, () => ({ x: rand(0, W), y: rand(H * .18, H * .5), a: rand(0, 6.28), ph: rand(0, 6.28), sp: rand(.6, 1.4) })),
  draw(ps, dt) {
    for (const p of ps) {
      p.a += rand(-1, 1) * dt * 2; p.ph += dt * p.sp;
      p.x += Math.cos(p.a) * 9 * dt + windK * 10 * dt; p.y += Math.sin(p.a) * 6 * dt;
      if (p.x < -10) p.x = W + 10; if (p.x > W + 10) p.x = -10;
      p.y = Math.max(H * .12, Math.min(H * .55, p.y));
      const glow = Math.max(0, Math.sin(p.ph));
      if (glow < .05) continue;
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 7);
      g.addColorStop(0, `rgba(230,255,140,${.9 * glow * M})`); g.addColorStop(1, 'rgba(230,255,140,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, 7, 0, 6.28); ctx.fill();
    }
  },
};

/* One-at-a-time visitors that cross the sky and leave again: a butterfly, a
   bee, a dragonfly. Each waits off-screen between visits. */
const VISITOR = (drawBody, { speed = 34, wait = [8, 18], band = [.12, .45], first = [2, 6] } = {}) => ({
  seed: () => [{ x: -30, y: H * .3, t: rand(...first), f: 0, vy: 0, c: Math.random() < .5 ? '#F2A33A' : '#FFFFFF' }],
  draw(ps, dt) {
    const p = ps[0];
    if (p.t > 0) { p.t -= dt; return; }
    p.f += dt * 14; p.x += (speed + windK * 30) * dt; p.vy += rand(-60, 60) * dt; p.vy *= .96; p.y += p.vy * dt;
    p.y = Math.max(H * band[0], Math.min(H * band[1], p.y));
    if (p.x > W + 30) { p.x = -30; p.y = rand(H * band[0], H * band[1]); p.t = rand(...wait); }
    ctx.translate(p.x, p.y);
    drawBody(p);
  },
});

const BUTTERFLY = VISITOR((p) => {
  const k = .35 + .65 * Math.abs(Math.sin(p.f));     // wing beat
  ctx.globalAlpha = .9 * M; ctx.fillStyle = p.c;
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.ellipse(side * 4.5 * k, -2.5, 4.5 * k, 4, side * .5, 0, 6.28); ctx.fill();
    ctx.beginPath(); ctx.ellipse(side * 3.2 * k, 3, 3.2 * k, 2.6, -side * .4, 0, 6.28); ctx.fill();
  }
  ctx.fillStyle = '#3a2a1a'; ctx.fillRect(-.7, -4, 1.4, 9);
});

const BEE = VISITOR((p) => {
  const k = Math.abs(Math.sin(p.f * 2.5));
  ctx.globalAlpha = .55 * M; ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.ellipse(-1.5, -3.2, 2.6, 1.6 + k, -.5, 0, 6.28); ctx.fill();
  ctx.beginPath(); ctx.ellipse(1.5, -3.2, 2.6, 1.6 + k, .5, 0, 6.28); ctx.fill();
  ctx.globalAlpha = .95 * M; ctx.fillStyle = '#F5C232';
  ctx.beginPath(); ctx.ellipse(0, 0, 4.2, 2.8, 0, 0, 6.28); ctx.fill();
  ctx.fillStyle = '#2b2116'; ctx.fillRect(-1.6, -2.6, 1.2, 5.2); ctx.fillRect(1, -2.4, 1.1, 4.8);
}, { speed: 26, wait: [10, 22], band: [.25, .6], first: [5, 12] });

const DRAGONFLY = VISITOR((p) => {
  const k = .6 + .4 * Math.abs(Math.sin(p.f * 3));
  ctx.globalAlpha = .45 * M; ctx.fillStyle = '#dff3ff';
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.ellipse(-2, s * 4 * k, 6, 1.6, s * .25, 0, 6.28); ctx.fill();
    ctx.beginPath(); ctx.ellipse(2, s * 3.6 * k, 5, 1.4, -s * .2, 0, 6.28); ctx.fill();
  }
  ctx.globalAlpha = .9 * M; ctx.fillStyle = '#2f8f9e';
  ctx.fillRect(-9, -.8, 13, 1.6); ctx.beginPath(); ctx.arc(4.5, 0, 1.8, 0, 6.28); ctx.fill();
}, { speed: 70, wait: [14, 28], band: [.1, .4], first: [8, 16] });

/* A skein of geese in a V crossing the sky: south in autumn, north in
   spring. One pass every minute or so. */
const GEESE = (dir) => ({
  seed: () => [{ t: rand(4, 12), x: 0, y: 0, f: 0, n: 5 + Math.floor(rand(0, 5)) }],
  draw(ps, dt) {
    const p = ps[0];
    if (p.t > 0) {
      p.t -= dt;
      if (p.t <= 0) { p.x = dir > 0 ? -80 : W + 80; p.y = rand(H * .08, H * .28); p.n = 5 + Math.floor(rand(0, 5)); }
      return;
    }
    p.f += dt * 6; p.x += dir * (42 + windK * 20) * dt; p.y -= 2 * dt;
    if (dir > 0 ? p.x > W + 100 : p.x < -100) { p.t = rand(45, 90); return; }
    ctx.strokeStyle = '#1e2836'; ctx.lineWidth = 1.3; ctx.lineCap = 'round'; ctx.globalAlpha = .55 * M;
    for (let i = 0; i < p.n; i++) {
      const rank = Math.ceil(i / 2), side = i % 2 ? 1 : -1;
      const bx = p.x - dir * rank * 13, by = p.y + side * rank * 8;
      const w = 4.2, flap = Math.sin(p.f + i * .7) * 2.2;
      ctx.beginPath(); ctx.moveTo(bx - w, by - flap); ctx.lineTo(bx, by); ctx.lineTo(bx + w, by - flap); ctx.stroke();
    }
  },
});

/* ── layer 3: events ───────────────────────────────── */

const SHOOTING = {
  seed: () => [{ t: rand(2, 6), life: 0 }],
  draw(ps, dt) {
    const p = ps[0];
    if (p.life <= 0) {
      p.t -= dt;
      if (p.t <= 0) Object.assign(p, { life: .9, x: rand(W * .2, W), y: rand(H * .04, H * .3), a: rand(2.6, 2.9), v: rand(380, 560) });
      return;
    }
    p.life -= dt; p.x += Math.cos(p.a) * p.v * dt; p.y -= Math.sin(p.a) * p.v * dt * -1;
    if (p.life <= 0) p.t = rand(6, 15);
    const tail = 70, tx = p.x - Math.cos(p.a) * tail, ty = p.y - Math.sin(p.a) * tail;
    const g = ctx.createLinearGradient(p.x, p.y, tx, ty);
    const o = Math.min(1, p.life * 2) * M;
    g.addColorStop(0, `rgba(255,255,255,${o})`); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = g; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(tx, ty); ctx.stroke();
  },
};

/* A curtain of light along the top of the sky: vertical rays whose height
   ripples slowly, green at the base fading to violet. Brighter for a better
   chance. */
const AURORA = (strength) => ({
  seed: () => [{ t: 0 }],
  draw(ps, dt) {
    const p = ps[0]; p.t += dt;
    const base = H * .3, step = 2;
    for (let x = 0; x <= W; x += step) {
      const u = x / W;
      const wave = Math.sin(u * 7 + p.t * .5) * .5 + Math.sin(u * 13 - p.t * .8) * .3 + Math.sin(u * 3 + p.t * .2) * .6;
      const y0 = base + wave * H * .05;
      const h = H * (.16 + .14 * (Math.sin(u * 9 + p.t * .7) * .5 + .5));
      const g = ctx.createLinearGradient(0, y0, 0, y0 - h);
      const a = (.3 + .3 * strength) * (.75 + .25 * Math.sin(u * 11 + p.t * 1.3)) * M;
      g.addColorStop(0, `rgba(90,255,150,${a})`);
      g.addColorStop(.6, `rgba(80,220,170,${a * .5})`);
      g.addColorStop(1, `rgba(170,90,230,0)`);
      ctx.fillStyle = g; ctx.fillRect(x, y0 - h, step + .5, h);
    }
  },
});

const LIGHTNING = {
  seed: () => [{ t: rand(2, 6), f: 0, bolt: null }],
  draw(ps, dt) {
    const p = ps[0];
    p.t -= dt;
    if (p.t <= 0) {
      p.f = .45; p.t = rand(5, 13);
      // a jagged bolt from the top of the sky
      let x = rand(W * .15, W * .85), y = 0; p.bolt = [[x, y]];
      while (y < H * .42) { x += rand(-18, 18); y += rand(12, 26); p.bolt.push([x, y]); }
    }
    if (p.f <= 0) return;
    p.f -= dt;
    const o = (p.f > .3 ? 1 : p.f / .3) * M;
    ctx.fillStyle = `rgba(220,230,255,${.22 * o})`; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = `rgba(255,255,255,${.85 * o})`; ctx.lineWidth = 1.8; ctx.lineJoin = 'round';
    ctx.beginPath(); p.bolt.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
  },
};

/* Diamond dust: ice crystals glinting in the air on a bitterly cold clear day. */
const SPARKLE = (n) => ({
  seed: () => Array.from({ length: n }, () => ({ x: rand(0, W), y: rand(0, H * .6), ph: rand(0, 6.28), sp: rand(1.5, 4), v: rand(4, 10) })),
  draw(ps, dt) {
    ctx.fillStyle = '#fff';
    for (const p of ps) {
      p.ph += dt * p.sp; p.y += p.v * dt; p.x += drift(0) * dt * .3;
      if (p.y > H * .6 || p.x > W) { p.y = 0; p.x = rand(0, W); }
      const o = Math.max(0, Math.sin(p.ph)) ** 6;
      if (o < .05) continue;
      ctx.globalAlpha = o * M;
      ctx.fillRect(p.x - 2.5, p.y - .4, 5, .8); ctx.fillRect(p.x - .4, p.y - 2.5, .8, 5);
    }
  },
});

/* Gale streaks: fast, faint horizontal lines when it is really blowing. */
const GALE = {
  seed: () => Array.from({ length: 16 }, () => ({ x: rand(-W, W), y: rand(H * .05, H * .9), l: rand(40, 110), v: rand(380, 620), o: rand(.06, .16) })),
  draw(ps, dt) {
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.lineCap = 'round';
    for (const p of ps) {
      p.x += p.v * dt * Math.min(1.6, windK / 1.5);
      if (p.x > W + p.l) { p.x = -p.l - rand(0, W * .6); p.y = rand(H * .05, H * .9); }
      ctx.globalAlpha = p.o * M;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + p.l, p.y + p.l * .04); ctx.stroke();
    }
  },
};

/* ── wind-blown things ─────────────────────────────
   On a windy day each season has something in the air: blowing snow
   streaming low across the sky in winter, pollen and petals in spring, dust
   and seed fluff in summer, grit and leaf bits in autumn. Fine specks with a
   few longer wisps, all moving with the wind, so the strength of a gust is
   something you can see. */
const BLOWING = ({ colours, n, band = [.1, .95], wisps = 0, size = [.8, 2.2], alpha = [.25, .6] }) => ({
  seed: () => {
    const make = (wisp) => ({
      wisp, x: rand(-W, W), y: rand(H * band[0], H * band[1]), r: rand(...size),
      l: wisp ? rand(30, 90) : 0, v: rand(.7, 1.3), ph: rand(0, 6.28), o: rand(...alpha), c: pick(colours),
    });
    return [...Array.from({ length: n }, () => make(false)), ...Array.from({ length: wisps }, () => make(true))];
  },
  draw(ps, dt) {
    const speed = 120 + windK * 170;               // px/s: brisk at 30 km/h, a blur in a gale
    ctx.lineCap = 'round';
    for (const p of ps) {
      p.ph += dt * 3;
      p.x += speed * p.v * dt;
      p.y += Math.sin(p.ph) * 14 * dt + (p.wisp ? 0 : 6 * dt);
      if (p.x > W + 100 || p.y > H * band[1] + 20) { p.x = -rand(20, W * .5); p.y = rand(H * band[0], H * band[1]); }
      ctx.globalAlpha = p.o * M;
      if (p.wisp) {
        ctx.strokeStyle = p.c; ctx.lineWidth = 1.1;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.quadraticCurveTo(p.x + p.l * .5, p.y - 3, p.x + p.l, p.y + 1); ctx.stroke();
      } else {
        ctx.fillStyle = p.c;
        ctx.beginPath(); ctx.ellipse(p.x, p.y, p.r * 1.8, p.r * .8, 0, 0, 6.28); ctx.fill();
      }
    }
  },
});

/* A small bug caught by the wind, tumbling across now and then. */
const BLOWN_BUG = {
  seed: () => [{ t: rand(3, 8), x: -20, y: 0, rot: 0, f: 0, c: Math.random() < .5 ? '#2b2b2b' : '#B23A2E' }],
  draw(ps, dt) {
    const p = ps[0];
    if (p.t > 0) { p.t -= dt; if (p.t <= 0) { p.x = -20; p.y = rand(H * .15, H * .7); } return; }
    p.f += dt * 30; p.rot += dt * (5 + windK * 3);
    p.x += (160 + windK * 160) * dt; p.y += Math.sin(p.f * .2) * 40 * dt;
    if (p.x > W + 20) { p.t = rand(8, 20); return; }
    ctx.translate(p.x, p.y); ctx.rotate(p.rot);
    const k = Math.abs(Math.sin(p.f));
    ctx.globalAlpha = .4 * M; ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(-1, -2.4, 2.4, 1.2 + k, -.6, 0, 6.28); ctx.fill();
    ctx.beginPath(); ctx.ellipse(1, -2.4, 2.4, 1.2 + k, .6, 0, 6.28); ctx.fill();
    ctx.globalAlpha = .85 * M; ctx.fillStyle = p.c;
    ctx.beginPath(); ctx.ellipse(0, 0, 2.8, 2.1, 0, 0, 6.28); ctx.fill();
  },
};

const WIND_BITS = {
  winter: () => BLOWING({ colours: ['#ffffff', '#eef6ff'], n: 70, wisps: 14, band: [.45, 1], size: [.6, 1.8], alpha: [.3, .75] }),
  spring: () => BLOWING({ colours: ['#F4E28A', '#FFFFFF', '#FFD3E2', '#CDE8B2'], n: 26, wisps: 4, size: [.8, 2] }),
  summer: () => BLOWING({ colours: ['#E9D9A8', '#D8C48E', '#FFFFFF', '#BFA978'], n: 30, wisps: 5, size: [.7, 1.8] }),
  fall:   () => BLOWING({ colours: ['#C98A4A', '#A86A36', '#D9A55B', '#8A5A32'], n: 30, wisps: 4, size: [.9, 2.4], alpha: [.35, .7] }),
};

/* ── choosing the scene ────────────────────────────── */

/* The season as it is outside, not as the calendar has it. Month gives the
   expectation; temperature overrides it at the edges, so a freezing late
   October or a cold April counts as winter and a mild March as spring. */
export function seasonOf({ month, temp, lat }) {
  if (!month) return null;
  const m = (lat ?? 1) >= 0 ? month : ((month + 5) % 12) + 1;     // southern seasons flip
  const t = temp ?? 10;
  if (m === 12 || m <= 2) return t >= 12 ? 'spring' : 'winter';
  if (m <= 5) return t <= 0 || (m === 3 && t < 3) ? 'winter' : 'spring';
  if (m <= 8) return 'summer';
  if (m === 11) return t <= 3 ? 'winter' : 'latefall';
  if (m === 10 && t <= -3) return 'winter';
  return 'fall';
}

/* opts: { condition, night, temp, wind (km/h), month (1–12), day, lat, aurora (0–100) } */
function pickExtras() {
  const o = opts, out = [];
  const season = seasonOf(o);
  if (!season) return out;
  const tag = (id, e) => ({ ...e, id });
  const t = o.temp ?? 10;
  const wind = o.wind ?? 0;
  const windy = wind >= 30;
  /* The weather comes first. Falling rain or snow, fog and haze are the
     whole picture; the season only adds to a fair sky, and only its quieter
     touches to a grey one — a cloudy spring day is a cloudy day. */
  const wet = ['rain', 'snow', 'sleet', 'hail'].includes(kind);
  const murky = kind === 'fog' || kind === 'haze';
  const sunny = ['clear', 'mainlyclear'].includes(o.condition);
  const fair = sunny || o.condition === 'partly';
  const grey = ['cloudy', 'overcast', 'wind'].includes(o.condition);
  const day = !o.night;

  // events
  if (/thunder|hail/.test(o.condition || '')) out.push(tag('lightning', LIGHTNING));
  if (o.night && (o.aurora ?? 0) >= 25 && !['overcast', 'cloudy', 'fog'].includes(o.condition) && !wet) out.push(tag(`aurora${Math.round(Math.min(1, o.aurora / 70) * 3)}`, AURORA(Math.min(1, o.aurora / 70))));
  if (o.night && kind === 'stars') out.push(tag('shooting', SHOOTING));
  if (wind >= 45 && day) out.push(tag('gale', GALE));

  if (wet || murky) return out;

  /* Whatever the season has in the air on a windy day, fair or grey. Winter's
     blowing snow shows at night too; the rest is too faint to see in the dark. */
  const blowKey = season === 'latefall' ? 'fall' : season;
  if (windy && (day || season === 'winter')) out.push(tag(`blow-${blowKey}`, WIND_BITS[blowKey]()));
  if (windy && day && (season === 'spring' || season === 'summer') && t > 10) out.push(tag('blown-bug', BLOWN_BUG));

  if (season === 'winter') {
    // a few ice crystals glinting on a sunny day, more when it is properly cold
    if (day && sunny) out.push(tag(t <= -15 ? 'sparkle-cold' : 'sparkle', SPARKLE(t <= -15 ? 24 : 10)));
  } else if (season === 'spring') {
    if (day && fair && t > 3) out.push(tag('spring', DRIFTERS(SPRING, 12, 1.1, 'mixed')));
    else if (day && grey && t > 3) out.push(tag('spring-few', DRIFTERS(SPRING, 4, 1.1, 'mixed')));
    if (day && sunny && t > 14 && !windy) out.push(tag('bee', BEE));
    if (day && fair && o.month >= 3 && o.month <= 4 && (o.day ?? 0) % 3 === 0) out.push(tag('geese-n', GEESE(1)));
  } else if (season === 'summer') {
    if (o.night && t > 12 && !windy && !grey) out.push(tag('fireflies', FIREFLIES));
    if (day && fair && t > 16 && !windy) out.push(tag('butterfly', BUTTERFLY));
    if (day && sunny && t > 18 && !windy) out.push(tag('bee', BEE));
    if (day && sunny && t > 24 && !windy) out.push(tag('dragonfly', DRAGONFLY));
    if (day && fair && o.month === 6) out.push(tag('fluff', FLUFF));
  } else if (season === 'fall') {
    // leaves come down on grey days too, just fewer of them
    if (t < 18) out.push(fair ? tag('fall', DRIFTERS(FALL, 14, 1.7)) : tag('fall-few', DRIFTERS(FALL, 6, 1.7)));
    if (day && fair && (o.day ?? 0) % 2 === 0) out.push(tag('geese-s', GEESE(-1)));
  } else if (season === 'latefall') {
    out.push(tag('latefall', DRIFTERS(LATE_FALL, fair ? 6 : 3, 1.5)));
  }
  return out;
}

let last = 0;
function frame(ts) {
  if (!running) return;
  const dt = Math.min((ts - last) / 1000 || 0, 0.05);
  last = ts;
  windK += (windTarget - windK) * Math.min(1, dt * .8);   // ease toward the current wind
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  if (fading) {
    fadeT += dt;
    const f = Math.min(1, fadeT / fadeLen), ease = f * f * (3 - 2 * f);
    M = 1 - ease; drawScene(fading.kind, fading.parts, fading.extras, dt, ts);
    M = ease; drawScene(kind, parts, extras, dt, ts);
    if (f >= 1) fading = null;
  } else if (!kind) {
    // faded out to nothing: stop drawing until the next scene arrives
    ctx.clearRect(0, 0, W, H);
    stopFx();
    return;
  } else {
    M = 1; drawScene(kind, parts, extras, dt, ts);
  }
  ctx.globalAlpha = 1;
  raf = requestAnimationFrame(frame);
}

let wantOn = false, retry = null;

/* km/h → the 0..3 factor everything above multiplies by */
const windFactor = (kmh) => Math.max(0, Math.min(3, ((kmh ?? 0) - 5) / 20));

export function startFx(el, newKind, enabled = true, extra = {}) {
  if (!el) return;
  // a different canvas element starts from scratch: the running scene was
  // measured and seeded for the old one
  if (el !== canvas) { stopFx(); canvas = el; ctx = canvas.getContext('2d'); }
  ctx = ctx || canvas.getContext('2d');
  clearTimeout(retry);
  windTarget = windFactor(extra?.wind);

  /* Already running and asked again (every refresh repaints): keep the scene
     if nothing about it would change, otherwise fade across to the new one. */
  if (running && enabled) {
    const prev = { kind, parts, extras, opts };
    kind = newKind; opts = extra || {};
    const next = sceneSig();
    if (next === sig) { kind = prev.kind; return; }
    fading = prev; fadeT = 0; fadeLen = FADE_S; sig = next;
    seed();
    return;
  }

  kind = newKind;
  opts = extra || {};
  wantOn = !!enabled;
  if (!running) windK = windTarget;

  stopFx();

  /* The OS "Reduce Motion" preference used to veto this outright, which made
     the settings toggle look broken: switching it on changed nothing and said
     nothing. It is a default, not an override — asking for the animation in
     this app's own settings is a more specific instruction than a system-wide
     preference, so an explicit On wins. */
  if (!wantOn) {
    if (W && H) ctx.clearRect(0, 0, W, H);
    return;
  }

  if (!resize()) {
    // no layout yet — try again once the browser has measured the element
    retry = setTimeout(() => startFx(el, newKind, enabled, extra), 120);
    return;
  }

  sig = sceneSig();
  fading = { kind: null, parts: [], extras: [] }; fadeT = 0; fadeLen = FADE_IN_S;   // fade in from an empty sky
  running = true;
  last = performance.now();
  raf = requestAnimationFrame(frame);
}

/* What makes one scene different from another: the base effect, how hard it
   is coming down, and which extras it carries. Temperature or wind drifting
   within the same scene is not worth restarting the particles for. */
function sceneSig() {
  return kind + ':' + (LEVEL[opts.condition] ?? 1) + '|' + pickExtras().map((e) => e.id).join(',');
}

/* Whether the animation should be running, for callers that need to restart it
   without knowing the setting themselves. */
export const fxEnabled = () => wantOn;

export function stopFx() {
  running = false;
  if (raf) cancelAnimationFrame(raf);
  raf = null;
}

/* Let the current scene fade away rather than vanish — used while a new
   place's weather is loading, so the old place's rain doesn't linger over it.
   The next startFx fades the new scene in from an empty sky. */
export function fadeOutFx() {
  if (!running || !kind) return;
  fading = { kind, parts, extras }; fadeT = 0; fadeLen = FADE_S;
  kind = null; parts = []; extras = []; sig = '';
}

window.addEventListener('resize', () => { if (running) resize(); });

/* Coming back from the background needs a re-measure, not just a restart: iOS
   hides and reveals the URL bar and rotates behind your back, so the canvas is
   frequently a different size than when it was suspended. */
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { stopFx(); return; }
  if (!canvas || !kind || !wantOn) return;
  if (!resize()) return;
  running = true;
  last = performance.now();
  raf = requestAnimationFrame(frame);
});
