// The versions of a real app, one behind the other. While people scroll, they become the bars of a chart with every
// commit, turn so that all of them can be seen, and go back to the one that broke something. Every picture is an
// element of the page that is only moved, so there is nothing to draw but the chart.
import { COMMITS, VERSIONS } from './versions.js';

const N = VERSIONS.length;
const BROKE = 24;
/** The last step of the story. */
const LAST = 4;
/** Pictures that are seen from close by. */
const LARGE = [23, 24, 28];
const COLORS = { added: '#4cc38a', changed: '#6ea8fe', removed: '#f2666d' };

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
const ease = t => t * t * (3 - 2 * t);
/** How far something is between two moments of the story, from 0 to 1. */
const part = (t, from, to) => ease(clamp((t - from) / (to - from)));

export function stack(story) {
  const root = document.documentElement;
  const stage = story.querySelector('.stage');
  const hero = story.querySelector('.hero');
  const pitch = story.querySelector('.pitch');
  const cue = story.querySelector('.cue');
  const say = [...story.querySelectorAll('.say')];
  const film = story.querySelector('.film');
  const lost = stage.querySelector('.lost');
  const day = stage.querySelector('.day');
  const canvas = stage.querySelector('canvas');
  const pen = canvas.getContext('2d');
  root.classList.add('live');
  // What people read stays over the stage, and so does the sign that there is more.
  stage.append(...say, film, cue);

  const cards = VERSIONS.map((_, i) => {
    const el = document.createElement('div');
    el.className = 'version';
    const image = new Image();
    image.alt = '';
    image.decoding = 'async';
    image.src = `frames/${String(i).padStart(2, '0')}${LARGE.includes(i) ? '-large' : ''}.webp`;
    const shade = document.createElement('i');
    el.append(image, shade);
    stage.insertBefore(el, film);
    return { el, shade };
  });

  /* ---- Where everything is ---- */
  const room = {};
  function measure() {
    const W = stage.clientWidth;
    const H = stage.clientHeight;
    const small = Math.min(H, innerHeight);
    const tall = W / H < 0.86;
    root.classList.toggle('tall', tall);
    const side = parseFloat(getComputedStyle(hero).paddingLeft);
    const words = pitch.getBoundingClientRect();
    const top = hero.getBoundingClientRect().top;
    const name = hero.querySelector('.word').getBoundingClientRect().bottom - top;
    const foot = tall ? 92 : 84;
    // The film stands next to the words, or below them. It never crosses one.
    room.rise = tall ? 58 : Math.min(84, small * 0.095);
    const area = tall
      ? { x: side, y: words.bottom - top + 58, w: W - 2 * side, h: small - (words.bottom - top) - 58 - foot }
      : {
          x: Math.max(W * 0.42, words.right + 48),
          y: name + room.rise,
          h: small - name - room.rise - Math.min(56, small * 0.05)
        };
    area.w ??= W - side - area.x;
    const wide = Math.max(200, Math.min(area.w * 0.985, (Math.max(120, area.h) * 16) / 9));
    room.first = { x: tall ? W / 2 : W - side - wide / 2, y: area.y + (wide * 9) / 32, wide };
    // Later the picture has the room below the words, or on their right.
    const left = tall ? side : W * 0.335 + side;
    const big = Math.min(W - left - side, ((small - (tall ? 300 : 236)) * 16) / 10);
    room.front = {
      x: tall ? W / 2 : (left + W - side) / 2,
      y: tall ? (small + 130) / 2 : (small - 96) / 2 + 26,
      wide: big
    };
    Object.assign(room, { W, H, small, tall, side });
    film.style.width = `${wide}px`;
    film.style.height = `${(wide * 9) / 16}px`;
    const sharp = Math.min(2, devicePixelRatio);
    canvas.width = W * sharp;
    canvas.height = H * sharp;
    pen.setTransform(sharp, 0, 0, sharp, 0, 0);
    // Every picture has one size, and is only made larger or smaller.
    for (const { el } of cards) {
      el.style.width = `${big}px`;
      el.style.height = `${(big * 10) / 16}px`;
    }
  }

  /** How far people are in the story: 0 before they scroll, 1 at the first step, and so on. */
  const moment = () => clamp(-story.getBoundingClientRect().top / room.H, 0, LAST + 1);

  /* ---- The chart: a small mark for every commit, and bars for those that people could see. ---- */
  const chart = t => {
    const { W, small, tall, side } = room;
    // In the middle it is all there is. Later it lies at the bottom, as in the app.
    const low = part(t, 1.2, 1.75);
    const from = mix(side, side + (tall ? 58 : 78), low);
    const step = (W - side - from) / COMMITS;
    return {
      step,
      x: i => from + (i + 0.5) * step,
      y: mix(small * (tall ? 0.52 : 0.56), small - (tall ? 48 : 52), low),
      tall: mix(tall ? small * 0.055 : small * 0.085, tall ? 8 : 10, low),
      low
    };
  };
  const long = n => (n ? 0.45 + Math.sqrt(n) : 0);
  function bars(t, grown) {
    const { W, H } = room;
    pen.clearRect(0, 0, W, H);
    const seen = part(t, 0.3, 0.7);
    if (seen < 0.005) return;
    const c = chart(t);
    const width = Math.max(1.5, Math.min(c.step * 0.72, 7));
    pen.globalAlpha = 0.3 * seen;
    pen.fillStyle = '#ededed';
    for (let i = 0; i < COMMITS; i++) {
      const on = clamp(seen * 2.2 - (i / COMMITS) * 1.2);
      const h = mix(4, 2.5, c.low) * on;
      pen.fillRect(c.x(i) - 0.5, c.y - h, 1, h * 2);
    }
    const broken = part(t, 2.5, 2.9);
    for (const [i, v] of VERSIONS.entries()) {
      const g = grown(i);
      if (g < 0.01) continue;
      const x = c.x(v.at) - width / 2;
      const gap = mix(5, 3, c.low);
      pen.globalAlpha = i === BROKE ? 1 : mix(1, 0.32, broken);
      let y = c.y - gap;
      const sum = v.added + v.changed;
      const up = long(sum) * c.tall * g;
      for (const [kind, n] of [
        ['added', v.added],
        ['changed', v.changed]
      ]) {
        if (!n) continue;
        const h = (up * n) / sum;
        pen.fillStyle = i === BROKE && broken > 0.5 ? COLORS.removed : COLORS[kind];
        pen.fillRect(x, y - h, width, h);
        y -= h + 1.5;
      }
      if (v.removed) {
        pen.fillStyle = COLORS.removed;
        pen.fillRect(x, c.y + gap, width, long(v.removed) * c.tall * g);
      }
      if (!sum && !v.removed) {
        pen.fillStyle = '#8c8c93';
        pen.fillRect(x, c.y - gap * g, width, gap * 2 * g);
      }
    }
    pen.globalAlpha = 1;
  }

  /* ---- The versions ---- */
  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  addEventListener(
    'pointermove',
    e => {
      if (e.pointerType === 'touch') return;
      mouse.x = e.clientX / innerWidth - 0.5;
      mouse.y = e.clientY / innerHeight - 0.5;
    },
    { passive: true }
  );

  function draw(time) {
    const { W, small, tall, first, front } = room;
    const t = moment();
    mouse.sx += (mouse.x - mouse.sx) * 0.07;
    mouse.sy += (mouse.y - mouse.sy) * 0.07;
    tell(t);

    const apart = part(t, 0.12, 0.8);
    const again = part(t, 1.18, 1.8);
    const facing = part(t, 2.12, 2.78);
    const back = part(t, 3.22, 3.8);
    const c = chart(t);
    /** Each version goes on its own, one after the other. */
    const own = (q, i) => ease(clamp(q * 1.7 - (i / N) * 0.7));
    bars(t, i => own(apart, N - 1 - i));

    // The film is the first of the stack, until people scroll.
    const near = Math.sin(time * 0.6) * 0.8;
    film.style.transform = `translate(${first.x}px, ${first.y - apart * small * 0.12}px) translate(-50%, -50%) perspective(1600px) rotateY(${(mouse.sx * 7 - (tall ? 0 : 5)) * (1 - apart)}deg) rotateX(${mouse.sy * -5}deg) scale(${1 - apart * 0.12})`;
    film.style.opacity = 1 - part(t, 0.1, 0.42);
    film.style.visibility = t < 0.45 ? 'visible' : 'hidden';

    /** Which version is in front: the newest, the broken one, and the one before it. */
    const at = mix(mix(N - 1, BROKE, facing), BROKE - 1, back);
    const size = front.wide;
    for (const [i, { el, shade }] of cards.entries()) {
      const k = N - i;
      // 1. In the stack behind the film.
      const deep = Math.min(k, 7);
      const s0 = 10 / (10 + deep);
      const w0 = first.wide * s0;
      const y0 = first.y - (first.wide * 9) / 32 - (1 - 0.8 ** deep) * (room.rise - 12) - near * deep * 0.6;
      const o0 = k < 7 ? 1 : 0;
      // 2. As a bar of the chart.
      const g = own(apart, N - 1 - i);
      // 3. All of them, seen from the side.
      const r = own(again, i);
      const spread = Math.min(W * (tall ? 0.62 : 0.72), size * 1.9) / N;
      const turn = mix(tall ? -66 : -62, 0, facing);
      const x3 = mix(W / 2 + (i - (N - 1) / 2) * spread, front.x, facing);
      const y3 = mix(small * (tall ? 0.5 : 0.53), front.y, facing);
      const w3 = mix(tall ? W * 0.56 : Math.min(size * 0.62, small * 0.72), size, facing);
      // 4. In front, with the older ones behind, as in the app.
      const d = at - i;
      const far = Math.max(0, Math.min(d, 7));
      const gone = Math.max(0, -d);
      const s4 = mix(1, 10 / (10 + far), facing) * (1 + gone * 0.14 * facing);
      const lift = (1 - 0.82 ** far) * size * 0.13 + ((1 - 10 / (10 + far)) * size * 10) / 32;
      const up4 = facing * (lift - gone * small * 0.24);
      const o4 = mix(1, clamp(1.25 - gone * 2.6) * clamp(7 - d), clamp(facing * 1.8));

      let x;
      let y;
      let w;
      let o;
      let ry = 0;
      let dark;
      let up = false;
      if (t < 1.16) {
        x = mix(first.x, c.x(VERSIONS[i].at), g);
        y = mix(y0 + (w0 * 10) / 32, c.y - 12, g) - Math.sin(g * Math.PI) * small * 0.1;
        w = mix(w0, 7, g ** 0.7);
        o = Math.max(o0, clamp(g * 9)) * (1 - part(g, 0.86, 1));
        dark = mix(Math.min(0.86, 0.1 + deep * 0.13), 0, clamp(g * 3));
        ry = (mouse.sx * 7 - (tall ? 0 : 5)) * (1 - g);
      } else {
        x = mix(c.x(VERSIONS[i].at), x3, r);
        y = mix(c.y - 12, y3 - up4, r) - Math.sin(r * Math.PI) * small * 0.06;
        w = mix(7, w3 * s4, r);
        o = clamp(r * 7) * o4;
        ry = turn * r + mouse.sx * 8 * r * (1 - facing * 0.6);
        dark = facing * Math.min(0.86, far ? 0.1 + far * 0.13 : 0);
        up = true;
      }
      const hidden = o < 0.01;
      el.style.visibility = hidden ? 'hidden' : 'visible';
      if (hidden) continue;
      el.style.opacity = o;
      el.style.zIndex = up && facing > 0.5 ? 60 - Math.round(Math.abs(d) * 2) : 10 + i;
      shade.style.opacity = dark;
      el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) perspective(${mix(1500, 2400, facing)}px) rotateY(${ry}deg) rotateX(${mouse.sy * -4}deg) scale(${w / size})`;
    }

    // What the broken version lost, and the day on the chart.
    const mark = part(t, 2.8, 2.98) * (1 - part(t, 3.1, 3.24));
    lost.style.opacity = mark;
    lost.style.visibility = mark > 0.01 ? 'visible' : 'hidden';
    lost.style.width = `${size}px`;
    lost.style.height = `${(size * 10) / 16}px`;
    lost.style.transform = `translate(${front.x}px, ${front.y}px) translate(-50%, -50%)`;
    const pointing = part(t, 2.5, 2.8);
    day.style.opacity = pointing;
    day.style.visibility = pointing > 0.01 ? 'visible' : 'hidden';
    day.style.transform = `translate(${c.x(mix(VERSIONS[N - 1].at, VERSIONS[BROKE].at, facing))}px, ${c.y - 46}px)`;
  }

  let label = 0;
  /** The words of every step, and the one sign that there is more. */
  function tell(t) {
    for (const [n, el] of say.entries()) {
      const i = n + 1;
      const shown = part(t, i - 0.28, i - 0.1) * (i === LAST ? 1 : 1 - part(t, i + 0.08, i + 0.24));
      el.style.opacity = shown;
      el.style.visibility = shown > 0.01 ? 'visible' : 'hidden';
      el.style.transform = `translateY(${(i - Math.min(t, LAST)) * 70}px)`;
    }
    const here = Math.min(LAST, Math.round(t));
    if (here !== label) {
      label = here;
      cue.classList.toggle('on', here > 0);
    }
    // The words next to the arrow are only needed once.
    cue.lastElementChild.style.opacity = 1 - part(t, 0.05, 0.3);
    cue.style.setProperty('--far', clamp(t / LAST));
  }

  /* ---- One gesture, one step: whoever stops between two of them is taken to the one they were going to. ---- */
  let gliding = 0;
  let going = 1;
  let before = scrollY;
  const stop = () => {
    cancelAnimationFrame(gliding);
    gliding = 0;
  };
  function glide(to, time = 950) {
    stop();
    const from = scrollY;
    const start = performance.now();
    const move = now => {
      const x = clamp((now - start) / time);
      scrollTo({ top: from + (to - from) * (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2), behavior: 'instant' });
      gliding = x < 1 ? requestAnimationFrame(move) : 0;
    };
    gliding = requestAnimationFrame(move);
  }
  const place = i => story.getBoundingClientRect().top + scrollY + i * room.H;
  let touched = false;
  function settle() {
    if (gliding || touched) return;
    const t = -story.getBoundingClientRect().top / room.H;
    if (t <= 0 || t >= LAST || Math.abs(t - Math.round(t)) < 0.02) return;
    glide(place(going > 0 ? Math.ceil(t) : Math.floor(t)));
  }
  let waiting = 0;
  const wait = () => {
    clearTimeout(waiting);
    waiting = setTimeout(settle, 130);
  };
  addEventListener(
    'scroll',
    () => {
      if (Math.abs(scrollY - before) > 1) going = Math.sign(scrollY - before);
      before = scrollY;
      wait();
    },
    { passive: true }
  );
  for (const kind of ['wheel', 'touchstart', 'pointerdown', 'keydown']) addEventListener(kind, stop, { passive: true });
  addEventListener('touchstart', () => (touched = true), { passive: true });
  for (const kind of ['touchend', 'touchcancel'])
    addEventListener(kind, () => {
      touched = false;
      wait();
    });
  cue.addEventListener('click', e => {
    e.preventDefault();
    const i = Math.min(LAST, Math.round(moment()));
    glide(i < LAST ? place(i + 1) : story.getBoundingClientRect().bottom + scrollY, 1100);
  });

  measure();
  // The name is wider before its own letters are here, and then everything below it moves.
  void document.fonts.ready.then(measure);
  let width = innerWidth;
  addEventListener('resize', () => {
    // On phones the bar of the browser comes and goes while people scroll. That is no reason to begin again.
    if (innerWidth === width && Math.abs(stage.clientHeight - room.H) < 2) return;
    width = innerWidth;
    measure();
  });
  let running = 0;
  const step = ms => {
    running = requestAnimationFrame(step);
    draw(ms / 1000);
  };
  new IntersectionObserver(seen => {
    const here = seen.some(s => s.isIntersecting);
    if (here && !running) running = requestAnimationFrame(step);
    else if (!here && running) {
      cancelAnimationFrame(running);
      running = 0;
    }
  }).observe(stage);
}
