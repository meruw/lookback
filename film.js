// A strip of film in a dark room, with the real history of an app on it. It comes from far away and passes close by.
// While people scroll, it comes apart into the commits it was made of, and stops at the one that broke
// something. One world unit is one pixel of the page where depth is 0, so film and page always fit together.
import { COMMITS, ROLL } from './roll.js';

const N = ROLL.length;
const BROKE = 24;
/** One frame of film: the picture, and the edges with their holes. */
const CELL = { w: 672, h: 544, x: 16, y: 72, pw: 640, ph: 400 };
const RATIO = CELL.w / CELL.h;
/** The last step of the story. */
const LAST = 4;
/** Pieces of one frame, so that it can bend. */
const PIECES = 10;

/** A ring as somebody draws it with a red pencil. */
const RING = 'M20 9C54 1 124 1 133 24C141 48 137 82 103 89C66 96 14 94 7 68C1 42 8 14 40 6';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
const ease = t => t * t * (3 - 2 * t);
/** How far something is between two moments of the story, from 0 to 1. */
const part = (t, from, to) => ease(clamp((t - from) / (to - from)));
/** The same number for the same frame every time. */
const chance = i => {
  const x = Math.sin(i * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};
const load = name =>
  new Promise((done, fail) => {
    const image = new Image();
    image.onload = () => done(image);
    image.onerror = fail;
    image.src = `frames/${name}.webp`;
  });

/** Draws one frame of film as it comes from the lab: dark, with holes, and its number and commit on the edge. */
function develop(i, picture, scale) {
  const canvas = document.createElement('canvas');
  canvas.width = CELL.w * scale;
  canvas.height = CELL.h * scale;
  const pen = canvas.getContext('2d');
  pen.scale(scale, scale);
  pen.fillStyle = '#1b1613';
  pen.fillRect(0, 0, CELL.w, CELL.h);
  if (picture) pen.drawImage(picture, CELL.x, CELL.y, CELL.pw, CELL.ph);
  pen.globalCompositeOperation = 'destination-out';
  for (let k = 0; k < 8; k++)
    for (const y of [24, CELL.h - 24 - 28]) {
      pen.beginPath();
      pen.roundRect(k * 84 + 24, y, 36, 28, 7);
      pen.fill();
    }
  pen.globalCompositeOperation = 'source-over';
  pen.fillStyle = '#e8a04a';
  pen.font = '600 15px Archivo, sans-serif';
  pen.textBaseline = 'middle';
  pen.fillText(`${i + 1}`, 26, 13);
  pen.fillText(ROLL[i].sha, 194, 13);
  pen.fillText('LOOKBACK', 446, 13);
  pen.fillText(`▸ ${i + 1}A`, 26, CELL.h - 11);
  pen.fillText(`COMMIT ${ROLL[i].at + 1} OF ${COMMITS}`, 278, CELL.h - 11);
  return canvas;
}

const VIEW = `
uniform vec3 view; uniform vec2 lean;
vec4 place(vec3 p) {
  float a = cos(lean.x), b = sin(lean.x), c = cos(lean.y), d = sin(lean.y);
  p = vec3(p.x * a + p.z * b, p.y, p.z * a - p.x * b);
  p = vec3(p.x, p.y * c - p.z * d, p.z * c + p.y * d);
  float w = view.z - p.z, n = 30., f = view.z * 8.;
  return vec4(p.x * view.z * 2. / view.x, p.y * view.z * 2. / view.y, (w * (f + n) - 2. * f * n) / (f - n), w);
}`;
const FILM = [
  `#version 300 es
in vec3 at; in vec3 up; in vec3 uv; ${VIEW}
out vec3 on, face, there;
void main() { on = uv; face = up; there = at; gl_Position = place(at); }`,
  `#version 300 es
precision highp float; precision highp sampler2DArray;
uniform sampler2DArray roll; uniform sampler2D sharp[2]; uniform vec3 view; uniform float close, grid;
in vec3 on, face, there; out vec4 ink;
void main() {
  vec4 c = texture(roll, on);
  if (close > 0. && on.z > ${BROKE - 1}.5) { if (on.z < ${BROKE}.5) c = mix(c, texture(sharp[1], on.xy), close); }
  else if (close > 0. && on.z > ${BROKE - 2}.5) c = mix(c, texture(sharp[0], on.xy), close);
  if (c.a < .3) discard;
  vec3 n = normalize(face), v = normalize(vec3(0., 0., view.z) - there);
  float front = dot(n, v), look = abs(front);
  vec2 q = abs((on.xy - .5) * vec2(${CELL.w}., ${CELL.h}.)) - vec2(${CELL.pw / 2}., ${CELL.ph / 2}.);
  float picture = step(max(q.x, q.y), 0.);
  // The light comes from behind, through the picture. On the edges there is only its shine.
  vec3 lit = c.rgb * mix(.8, .34 + .72 * look, picture) * (front < 0. ? .42 : 1.);
  float shine = pow(max(0., dot(front < 0. ? -n : n, normalize(vec3(-.5, .75, .7) + v))), 26.);
  lit += vec3(1., .93, .84) * shine * mix(.32, .1, picture) * (1. - grid);
  lit *= mix(1., .38, smoothstep(0., -.7 * view.z, there.z));
  ink = vec4(lit * c.a, c.a);
}`
];
const FLAT = [
  `#version 300 es
in vec3 at; in vec2 uv; in vec4 tint; ${VIEW}
out vec2 on; out vec4 dye;
void main() { on = uv; dye = tint; gl_Position = place(at); }`,
  `#version 300 es
precision highp float;
in vec2 on; in vec4 dye; out vec4 ink;
void main() {
  vec2 q = abs(on - .5) - .4; float d = length(max(q, 0.)) - .1;
  float a = clamp(.5 - d / fwidth(d), 0., 1.) * dye.a;
  if (a < .004) discard; ink = vec4(dye.rgb * a, a);
}`
];

function program(gl, [vertex, fragment], names) {
  const it = gl.createProgram();
  for (const [kind, text] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment]
  ]) {
    const shader = gl.createShader(kind);
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(it, shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
  }
  gl.linkProgram(it);
  if (!gl.getProgramParameter(it, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(it));
  return { it, u: Object.fromEntries(names.map(n => [n, gl.getUniformLocation(it, n)])) };
}
/** A list of corners that is written anew for every picture of the room. */
function mesh(gl, { it }, parts) {
  const size = parts.reduce((n, [, k]) => n + k, 0);
  const array = gl.createVertexArray();
  const buffer = gl.createBuffer();
  gl.bindVertexArray(array);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  let from = 0;
  for (const [name, k] of parts) {
    const at = gl.getAttribLocation(it, name);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, k, gl.FLOAT, false, size * 4, from * 4);
    from += k;
  }
  let data = new Float32Array(size * 6000);
  let n = 0;
  return {
    clear: () => (n = 0),
    add(...values) {
      if (n + size > data.length) {
        const more = new Float32Array(data.length * 2);
        more.set(data);
        data = more;
      }
      data.set(values, n);
      n += size;
    },
    draw() {
      if (!n) return;
      gl.bindVertexArray(array);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, n), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, n / size);
    }
  };
}

const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** A smooth way through some points, measured, so that film neither stretches nor shrinks on it. */
function way(points) {
  const FINE = 26;
  const all = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b, c, d] = [
      points[Math.max(0, i - 1)],
      points[i],
      points[i + 1],
      points[Math.min(points.length - 1, i + 2)]
    ];
    for (let k = 0; k < FINE; k++) {
      const t = k / FINE;
      all.push(
        [0, 1, 2].map(
          n =>
            0.5 *
            (2 * b[n] +
              (c[n] - a[n]) * t +
              (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t +
              (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t * t * t)
        )
      );
    }
  }
  all.push(points.at(-1));
  const long = [0];
  for (let i = 1; i < all.length; i++) long.push(long[i - 1] + Math.hypot(...minus(all[i], all[i - 1])));
  let near = 1;
  return {
    length: long.at(-1),
    at(s) {
      // Before its beginning and after its end, the way goes straight on.
      const [x, over] = [clamp(s, 0, long.at(-1)), s < 0 ? s : Math.max(0, s - long.at(-1))];
      if (over) {
        const [a, b] = over < 0 ? [all[0], all[1]] : [all.at(-2), all.at(-1)];
        const on = unit(minus(b, a));
        return (over < 0 ? a : b).map((n, k) => n + on[k] * over);
      }
      while (near > 1 && long[near - 1] > x) near--;
      while (near < all.length - 1 && long[near] < x) near++;
      const t = (x - long[near - 1]) / (long[near] - long[near - 1] || 1);
      const [a, b] = [all[near - 1], all[near]];
      return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
    }
  };
}

export async function film(story) {
  const stage = story.querySelector('.stage');
  const canvas = stage.querySelector('canvas');
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
  if (!gl) return;
  const root = document.documentElement;
  const small = innerWidth < 760;
  // The edges of the film are written with the same letters as the page.
  await Promise.race([document.fonts.load('600 15px Archivo'), new Promise(d => setTimeout(d, 2500))]);

  const strip = program(gl, FILM, ['view', 'lean', 'roll', 'sharp', 'close', 'grid']);
  const plain = program(gl, FLAT, ['view', 'lean']);
  const frames = mesh(gl, strip, [
    ['at', 3],
    ['up', 3],
    ['uv', 3]
  ]);
  const squares = mesh(gl, plain, [
    ['at', 3],
    ['uv', 2],
    ['tint', 4]
  ]);

  // Frames are dark until their picture arrives, as film is.
  const scale = small ? 0.5 : 1;
  const roll = gl.createTexture();
  const smooth = (kind, texture) => {
    gl.bindTexture(kind, texture);
    gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(kind, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(kind, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fine = gl.getExtension('EXT_texture_filter_anisotropic');
    if (fine) gl.texParameterf(kind, fine.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  };
  const [w, h] = [CELL.w * scale, CELL.h * scale];
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, roll);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.floor(Math.log2(Math.max(w, h))) + 1, gl.RGBA8, w, h, N);
  smooth(gl.TEXTURE_2D_ARRAY, roll);
  const put = (i, picture) => {
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, roll);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, w, h, 1, gl.RGBA, gl.UNSIGNED_BYTE, develop(i, picture, scale));
  };
  for (let i = 0; i < N; i++) put(i, null);
  gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  let fresh = false;
  const arrive = Array.from({ length: N }, (_, i) =>
    load(String(i).padStart(2, '0')).then(picture => {
      put(i, picture);
      fresh = true;
    })
  );
  void Promise.allSettled(arrive);
  const sharp = [BROKE - 1, BROKE].map(i => {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([27, 22, 19, 255]));
    texture.ready = false;
    load(`${i}-large`)
      .then(picture => {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, develop(i, picture, 2));
        gl.generateMipmap(gl.TEXTURE_2D);
        smooth(gl.TEXTURE_2D, texture);
        texture.ready = true;
      })
      .catch(() => {});
    return texture;
  });

  const hero = story.querySelector('.hero');
  const list = story.querySelector('.steps');
  const say = [...list.children];
  const cue = hero.querySelector('.cue');
  stage.append(list, cue);
  root.classList.add('live');

  /* ---- The room ---- */
  const room = {};
  function measure() {
    room.tall = innerWidth / innerHeight < 0.86;
    root.classList.toggle('tall', room.tall);
    const { tall } = room;
    const W = (room.W = stage.clientWidth);
    const H = (room.H = stage.clientHeight);
    const fine = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * fine);
    canvas.height = Math.round(H * fine);
    gl.viewport(0, 0, canvas.width, canvas.height);
    room.D = H / 2 / Math.tan((17.5 * Math.PI) / 180);

    // The gate is where one frame is looked at. On a phone it is above the words, and else next to them.
    const words = Math.max(
      ...say.slice(2).map(el => {
        const seen = [...el.children].filter(c => c.offsetHeight);
        return seen.at(-1).offsetTop + seen.at(-1).offsetHeight - seen[0].offsetTop;
      })
    );
    room.large = tall
      ? Math.min(W * 1.02, Math.min(H * 0.47, H - words - 164) * RATIO)
      : Math.min(W * 0.58, H * 0.76 * RATIO);
    room.gate = tall ? [0, H / 2 - 40 - room.large / RATIO / 2] : [W * 0.185, 0];
    for (const el of say.slice(2)) el.style.paddingTop = tall ? `${40 + room.large / RATIO + 40}px` : '';

    // How far down the words of the first screen go. The film hangs below them, whatever the window is like.
    room.words = hero.querySelector('.start').getBoundingClientRect().bottom - story.getBoundingClientRect().top;
    // The commits and the versions have the room between their words and the arrow.
    room.lanes = say.slice(0, 2).map(el => {
      const last = [...el.children].findLast(c => c.offsetHeight);
      return { top: last.offsetTop + last.offsetHeight + (tall ? 24 : 34), bottom: H - (tall ? 96 : 84) };
    });
    room.film = tall ? Math.min(H * 0.2, (H - room.words - 90) * 0.56) : H * 0.2;
  }

  /** How far people are in the story: 0 before they scroll, 1 at the first step, and so on. */
  const moment = () => clamp(-story.getBoundingClientRect().top / room.H, 0, LAST + 1);

  /** The way of the film through the room before anybody scrolls. It stays below the words, and never crosses one. */
  function hang(time) {
    const { W, H, D, tall, film } = room;
    /** A place by where it is seen, in parts of the page from its middle, and how near it is. */
    const at = (x, y, near, k = 0) => {
      const s = 1 - near;
      if (x < 0.12 || tall) y = Math.min(y, 0.5 - (room.words + (tall ? 26 : 30) + film / 2 / s) / H);
      return [x * W * s, (y * H + Math.sin(time * 0.55 + k * 1.9) * 6) * s, near * D];
    };
    return tall
      ? way([
          at(-0.8, 0, -1.1, 1),
          at(-0.44, 0, -0.8, 2),
          at(-0.14, 0, -0.34, 3),
          at(0.14, 0, 0.06, 4),
          at(0.42, 0, 0.26, 5),
          at(0.86, 0, 0.34, 6),
          at(1.5, 0, 0.3, 7)
        ])
      : way([
          at(-0.68, -0.23, -1.3, 1),
          at(-0.44, -0.29, -1, 2),
          at(-0.2, -0.325, -0.55, 3),
          at(0.02, -0.31, -0.08, 4),
          at(0.23, -0.225, 0.3, 5),
          at(0.47, -0.1, 0.46, 6),
          at(0.8, 0.04, 0.44, 7)
        ]);
  }

  /* ---- What people do ---- */
  // It begins where the pictures that are near are not all alike.
  let offset = innerWidth / innerHeight < 0.86 ? -3.4 : -9.4;
  let speed = 0;
  let pulled = 0;
  let held = null;
  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  addEventListener('pointermove', e => {
    mouse.x = e.clientX / innerWidth - 0.5;
    mouse.y = e.clientY / innerHeight - 0.5;
    if (!held) return;
    const dx = e.clientX - held.x;
    held.x = e.clientX;
    if (held.big) pulled -= dx / held.big;
    else speed = mix(speed, -dx / 70, 0.6);
  });
  canvas.addEventListener('pointerdown', e => {
    held = { x: e.clientX, big: now.big };
    canvas.classList.add('held');
  });
  for (const end of ['pointerup', 'pointercancel', 'blur'])
    addEventListener(end, () => {
      held = null;
      canvas.classList.remove('held');
    });

  const ring = document.getElementById('ring');
  const now = { big: 0 };

  /** One frame on its way between the film and its square among the commits. */
  function frame(i, line, g, cell) {
    const cols = [];
    for (let k = 0; k <= PIECES; k++) {
      const f = k / PIECES;
      const { p, up, face } = line(f);
      const [u, half] = [mix(f, (CELL.x + (CELL.pw - CELL.ph) / 2 + f * CELL.ph) / CELL.w, g), CELL.ph / 2 / CELL.h];
      const reach = mix(0.5, half, g);
      const ends = [1, -1].map(side => {
        const on = [p[0] + up[0] * side, p[1] + up[1] * side, p[2] + up[2] * side];
        const to = [cell.x + (f - 0.5) * cell.size, cell.y + side * 0.5 * cell.size, 0];
        return [mix(on[0], to[0], g), mix(on[1], to[1], g), mix(on[2], to[2], g) + Math.sin(g * Math.PI) * cell.lift];
      });
      cols.push({
        ends,
        u,
        v: [0.5 - reach, 0.5 + reach],
        face: unit([mix(face[0], 0, g), mix(face[1], 0, g), mix(face[2], 1, g)])
      });
    }
    for (let k = 0; k < PIECES; k++) {
      const [a, b] = [cols[k], cols[k + 1]];
      for (const [c, e] of [
        [a, 0],
        [a, 1],
        [b, 0],
        [b, 0],
        [a, 1],
        [b, 1]
      ])
        frames.add(...c.ends[e], ...c.face, c.u, c.v[e], i);
    }
  }
  function square(x, y, size, tint) {
    for (const [u, v] of [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 0],
      [0, 1],
      [1, 1]
    ])
      squares.add(x + (u - 0.5) * size, y + (0.5 - v) * size, 0, u, v, ...tint);
  }

  /** Where every commit is, as GitHub shows a year: seven in a column, and the next ones to the right. */
  function cells() {
    const { W, H, tall } = room;
    const rows = tall ? 19 : 7;
    const columns = Math.ceil(COMMITS / rows);
    const { top, bottom } = room.lanes[0];
    const step = Math.min((W * (tall ? 0.88 : 0.912)) / columns, (bottom - top) / rows);
    const middle = H / 2 - Math.max(H * (tall ? 0.6 : 0.58), top + (step * rows) / 2);
    return i => ({
      x: (Math.floor(i / rows) - (columns - 1) / 2) * step,
      y: middle + ((rows - 1) / 2 - (i % rows)) * step,
      size: step * 0.8
    });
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

  function draw(time, dt) {
    const { W, H, D, tall } = room;
    const t = moment();
    const apart = part(t, 0.1, 0.72);
    const together = part(t, 1.26, 1.74);
    const G = t < 1 ? apart : 1 - together;
    const flat = t > 1;
    const empty = part(t, 0.42, 0.82) * (1 - part(t, 1.16, 1.5));
    const zoom = part(t, 2.22, 2.78);
    const back = part(t, 3.3, 3.76);

    tell(t);

    // Film runs slowly by itself, and faster when somebody pulls it.
    if (!held) speed *= Math.exp(-dt * 2.2);
    offset += (speed + (held ? 0 : 0.0016)) * dt * 60;
    if (held && !now.big) speed *= Math.exp(-dt * 9);
    if (!held) pulled *= Math.exp(-dt * 5);
    pulled = clamp(pulled, -3, 3);
    mouse.sx += (mouse.x - mouse.sx) * Math.min(1, dt * 4);
    mouse.sy += (mouse.y - mouse.sy) * Math.min(1, dt * 4);

    frames.clear();
    squares.clear();
    const cell = cells();
    const own = i => ({ ...cell(ROLL[i].at), lift: (0.2 + chance(i)) * D * 0.35 });
    const late = i => ease(clamp(G * 1.6 - chance(i) * 0.6));
    /** At first the frames at the left let go before the others, because words will be there. */
    const leave = (i, along) => ease(clamp(G * 1.7 - 0.25 * chance(i) - 0.45 * clamp(along)));

    if (!flat) {
      const path = hang(time);
      const high = room.film;
      const wide = high * RATIO;
      const count = Math.max(N, Math.ceil(path.length / wide) + 2);
      const first = Math.floor(offset);
      const from = Math.floor((count - N) / 2);
      for (let k = 0; k < count; k++) {
        const i = (((first + k) % N) + N) % N;
        const start = (k - (offset - first)) * wide;
        const g = leave(i, start / path.length);
        // Frames that are twice on the film have one square. The other one lets go of the film and is gone.
        const twin = k < from || k >= from + N;
        if (twin && g > 0.02) continue;
        if (start > path.length || start + wide < 0) if (g < 0.02) continue;
        frame(
          i,
          f => {
            const s = start + f * wide;
            const p = path.at(s);
            const along = unit(minus(path.at(s + 3), path.at(s - 3)));
            const lift = [0, 1, 0];
            const dot = along[1];
            const up = unit([lift[0] - along[0] * dot, lift[1] - along[1] * dot, lift[2] - along[2] * dot]);
            return { p, up: up.map(x => (x * high) / 2), face: cross(along, up) };
          },
          g,
          own(i)
        );
      }
    } else {
      // First the film is cut into short strips, as photographers lay it on a table to see all of it. Then it is one
      // strip again, and runs through a gate that shows one frame.
      const each = tall ? 5 : 10;
      const lane = room.lanes[1];
      const rows = Math.ceil(N / each);
      const little = Math.min((W * 0.912) / each, ((lane.bottom - lane.top) * RATIO) / (rows * 1.12));
      const table = i => ({
        x: ((i % each) - each / 2) * little,
        y:
          H / 2 -
          Math.max(H * (tall ? 0.6 : 0.62), lane.top + (little / RATIO) * 0.56 * rows) +
          ((rows - 1) / 2 - Math.floor(i / each)) * (little / RATIO) * 1.12
      });
      const { large } = room;
      const [x0, y0] = room.gate;
      now.big = zoom > 0.95 ? large : 0;
      const middle = BROKE - back + pulled * zoom;
      const half = large * 0.53;
      const round = tall ? W * 0.4 : W * 0.05;
      /** Beside the gate, the film goes around a roller and away. */
      const gate = s => {
        const over = Math.abs(s) - half;
        if (over <= 0) return { x: s, z: 0, turn: 0 };
        const most = 1.75;
        const turn = Math.min(most, over / round);
        const rest = Math.max(0, over - most * round);
        return {
          x: Math.sign(s) * (half + round * Math.sin(turn) + rest * Math.cos(most)),
          z: -round * (1 - Math.cos(turn)) - rest * Math.sin(most),
          turn: turn * Math.sign(s)
        };
      };
      for (let i = 0; i < N; i++) {
        const start = (i - middle - 0.5) * large;
        if (zoom > 0.98 && Math.abs(i - middle) > 3) continue;
        const spot = table(i);
        // Frames that are far from the one that matters leave a little earlier.
        const z = ease(clamp(zoom * 1.35 - (Math.abs(i - BROKE) / N) * 0.35));
        frame(
          i,
          f => {
            const big = gate(start + f * large);
            const lift = Math.sin(z * Math.PI) * D * 0.12 * chance(i + 60);
            return {
              p: [mix(spot.x + f * little, x0 + big.x, z), mix(spot.y, y0, z), big.z * z + lift],
              up: [0, mix(little, large, z) / RATIO / 2, 0],
              face: [Math.sin(big.turn * z), 0, Math.cos(big.turn * z)]
            };
          },
          late(i),
          own(i)
        );
      }
      const drawn = part(t, 2.76, 3);
      const shown = drawn * (1 - part(t, 3.2, 3.34)) * clamp(1 - Math.abs(pulled) * 3);
      ring.style.opacity = shown;
      ring.style.visibility = shown > 0.01 ? 'visible' : 'hidden';
      const [rw, rh] = [((large * CELL.pw) / CELL.w) * 1.09, ((large * CELL.ph) / CELL.w) * 1.15];
      if (room.ring !== rw) {
        room.ring = rw;
        ring.setAttribute('viewBox', `0 0 ${rw} ${rh}`);
        ring.style.width = `${rw}px`;
        ring.style.height = `${rh}px`;
        let turn = 0;
        ring.firstElementChild.setAttribute(
          'd',
          RING.replace(/\d+/g, n => (n * (turn++ % 2 ? rh / 96 : rw / 140)).toFixed(1))
        );
      }
      ring.firstElementChild.style.strokeDashoffset = 1 - drawn;
      ring.style.transform = `translate(${W / 2 + x0 - rw / 2}px, ${H / 2 - y0 - rh / 2}px)`;
    }
    if (!flat) now.big = 0;
    if (!flat) ring.style.visibility = 'hidden';

    if (empty > 0.004) {
      const taken = new Set(ROLL.map(r => r.at));
      for (let i = 0; i < COMMITS; i++) {
        const c = cell(i);
        const mine = clamp(empty * 1.5 - chance(i + 400) * 0.5);
        if (!taken.has(i)) square(c.x, c.y, c.size * (0.6 + 0.4 * mine), [0.2, 0.185, 0.165, mine]);
      }
    }

    gl.clearColor(0.0627, 0.0588, 0.0549, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (fresh) {
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, roll);
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      fresh = false;
    }
    const lean = 1 - (flat ? zoom * 0.75 : 0);
    const views = u => {
      gl.uniform3f(u.view, W, H, D);
      gl.uniform2f(u.lean, mouse.sx * 0.09 * lean, mouse.sy * 0.06 * lean);
    };
    gl.useProgram(strip.it);
    views(strip.u);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, sharp[0]);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, sharp[1]);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, roll);
    gl.uniform1i(strip.u.roll, 0);
    gl.uniform1iv(strip.u.sharp, [1, 2]);
    gl.uniform1f(strip.u.close, flat && sharp.every(s => s.ready) ? clamp(zoom * 3 - 1.6) : 0);
    gl.uniform1f(strip.u.grid, G);
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    frames.draw();
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);

    gl.useProgram(plain.it);
    views(plain.u);
    squares.draw();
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
  addEventListener(
    'scroll',
    () => {
      if (Math.abs(scrollY - before) > 1) going = Math.sign(scrollY - before);
      before = scrollY;
      clearTimeout(waiting);
      waiting = setTimeout(settle, 130);
    },
    { passive: true }
  );
  for (const kind of ['wheel', 'touchstart', 'pointerdown', 'keydown']) addEventListener(kind, stop, { passive: true });
  addEventListener('touchstart', () => (touched = true), { passive: true });
  for (const kind of ['touchend', 'touchcancel'])
    addEventListener(kind, () => {
      touched = false;
      clearTimeout(waiting);
      waiting = setTimeout(settle, 130);
    });
  cue.addEventListener('click', e => {
    e.preventDefault();
    const i = Math.min(LAST, Math.round(moment()));
    glide(i < LAST ? place(i + 1) : story.getBoundingClientRect().bottom + scrollY, 1100);
  });

  measure();
  let width = innerWidth;
  addEventListener('resize', () => {
    // On phones the bar of the browser comes and goes while people scroll. That is no reason to begin again.
    if (innerWidth === width && Math.abs(stage.clientHeight - room.H) < 2) return;
    width = innerWidth;
    measure();
  });
  let last = 0;
  let running = 0;
  const step = ms => {
    running = requestAnimationFrame(step);
    const dt = Math.min(0.05, (ms - last) / 1000);
    last = ms;
    draw(ms / 1000, dt);
  };
  new IntersectionObserver(seen => {
    const here = seen.some(s => s.isIntersecting);
    if (here && !running) running = requestAnimationFrame(step);
    else if (!here && running) {
      cancelAnimationFrame(running);
      running = 0;
    }
  }).observe(stage);
  canvas.addEventListener('webglcontextlost', () => {
    cancelAnimationFrame(running);
    root.classList.remove('live', 'tall');
    story.append(list);
    hero.append(cue);
    for (const el of [...say, cue, cue.lastElementChild]) el.removeAttribute('style');
  });
}
