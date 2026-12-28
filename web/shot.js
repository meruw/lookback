/* A before and after to show to others: one picture, or a short GIF that goes from one to the other. It is drawn here,
   from the screenshots that are on the page already, and nothing leaves this computer. */
{
  const L = window.lookback,
    { $ } = L;
  document.body.insertAdjacentHTML(
    'beforeend',
    `<dialog id="shot" aria-labelledby="shott"><h2 id="shott">Share before and after</h2>
  <div id="shotp"><img id="shoti" alt="Preview of the image"></div>
  <form method="dialog" style="display:block;margin:0"><div class="shotf"><div class="seg" role="group" aria-label="Format"><button type="button" data-shape="image" aria-pressed="true">Image</button><button type="button" data-shape="gif" aria-pressed="false">GIF</button></div>
  <label><input type="checkbox" id="shotc" checked>Show changes</label><label><input type="checkbox" id="shotm" checked>“Made with Lookback”</label></div>
  <label for="shotn" class="mute">Title</label><input id="shotn" maxlength="90" autocomplete="off">
  <p class="mute" id="shotw" role="status"></p>
  <div class="ends2"><button value="no" formnovalidate>Close</button><button type="button" id="shoty">Copy</button><a class="btn main" id="shotd">Download</a></div></form></dialog>`
  );
  const KIND = { gone: '#e2321b', new: '#1b9c47', changed: '#2f74ee' },
    FONT = "Archivo, 'Helvetica Neue', Arial, sans-serif",
    INK = '#fff',
    SOFT = '#b9b9b9';
  let mine = null,
    turn = null;

  /* The button under two versions that are compared. The history asks for it when it draws itself. */
  L.shares = () => {
    const p = L.compared;
    return p && p.list && L.lookOf(p.first)?.picture && L.lookOf(p.second)?.picture
      ? '<button data-shot>Share before and after</button>'
      : '';
  };

  /* Which part of both pages is shown: the top, unless everything that changed is further down. */
  function part({ first, second, list }, ratio) {
    const V = L.data.views[L.view],
      high = Math.min(V.width * ratio, Math.max(V.height, L.tall(first), L.tall(second))),
      seen = list.map(c => L.sides(c)).filter(s => s.some(b => b.length)),
      deep = seen.length > 0 && !seen.some(s => s.some(b => b.some(b => b[1] + b[3] / 2 < high)));
    return {
      V,
      high,
      top: [first, second].map((v, side) => {
        const boxes = deep ? (seen.find(s => s[side].length)?.[side] ?? []) : [];
        return boxes.length
          ? Math.max(0, Math.min(Math.min(...boxes.map(b => b[1])) - high * 0.25, L.tall(v) - high))
          : 0;
      })
    };
  }
  const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  /* One page as it goes into the picture, with a number on every change. */
  async function screen(p, side, { V, high, top }, wide, marks) {
    const v = side ? p.second : p.first,
      k = wide / V.width,
      c = canvas(wide, Math.round(high * k)),
      g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    await L.paint(g, L.shot(v), L.rest(v), V, [0, top[side], V.width, high], wide);
    if (!marks) return c;
    const taken = [];
    g.setTransform(k, 0, 0, k, 0, -top[side] * k);
    for (const [n, change] of p.list.slice(0, 24).entries()) {
      const boxes = L.sides(change)
        [side].filter(
          b => b[1] < top[side] + high - 8 && b[1] + b[3] > top[side] && b[2] * b[3] < V.width * V.height * 0.75
        )
        .slice(0, 9);
      if (!boxes.length) continue;
      const away = (change.type === 'gone' && side === 1) || (change.type === 'new' && side === 0);
      for (const b of boxes) {
        const path = new Path2D(L.loop(b, 6 / k));
        g.lineCap = 'round';
        g.setLineDash([]);
        g.strokeStyle = '#fffd';
        g.lineWidth = 6.5 / k;
        g.stroke(path);
        g.strokeStyle = KIND[change.type];
        g.lineWidth = 3 / k;
        if (away) g.setLineDash([9 / k, 7 / k]);
        g.stroke(path);
      }
      const r = 13 / k,
        at = [
          Math.max(r * 1.2, Math.min(boxes[0][0] - 6 / k - r, V.width - 1.2 * r)),
          Math.max(top[side] + r * 1.2, Math.min(boxes[0][1] - 6 / k, top[side] + high - 1.2 * r))
        ];
      while (taken.some(([a, b]) => Math.hypot(a - at[0], b - at[1]) < 2 * r)) at[0] += 2.2 * r;
      taken.push(at);
      g.setLineDash([]);
      g.beginPath();
      g.arc(...at, r, 0, 7);
      g.fillStyle = KIND[change.type];
      g.fill();
      g.strokeStyle = '#fff';
      g.lineWidth = 2 / k;
      g.stroke();
      g.fillStyle = '#fff';
      g.font = `700 ${15 / k}px ${FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(n + 1, at[0], at[1] + 0.5 / k);
    }
    return c;
  }
  function words(g, text, x, y, size, { weight = 700, color = INK, most = 1e9, align = 'left' } = {}) {
    g.font = `${weight} ${size}px ${FONT}`;
    g.fillStyle = color;
    g.textAlign = align;
    g.textBaseline = 'alphabetic';
    let t = text;
    while (t.length > 1 && g.measureText(t).width > most) t = `${t.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
    g.fillText(t, x, y);
  }
  /* A strip of film, as on the page itself. */
  function ground(g, w, h, hole) {
    g.fillStyle = '#121212';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff';
    const many = Math.floor(w / hole / 2);
    for (let n = 0; n < many; n++)
      for (const y of [hole * 0.7, h - hole * 1.35])
        g.fillRect((w - (2 * many - 1) * hole) / 2 + n * 2 * hole, y, hole, hole * 0.65);
  }
  function put(g, c, x, y, round = 6) {
    g.save();
    g.beginPath();
    g.roundRect(x, y, c.width, c.height, round);
    g.clip();
    g.drawImage(c, x, y);
    g.restore();
  }

  /* Both next to each other, in the shape that chats and social networks show in full. */
  async function image(p, { title, marks, sign }) {
    const W = 1600,
      V = L.data.views[L.view],
      tall = V.height > V.width,
      gap = 40,
      side = 56,
      top = title ? 178 : 130,
      room = 900 - top - 84,
      wide = Math.floor(Math.min((W - 2 * side - gap) / 2, tall ? (room * V.width) / V.height : 1e9)),
      at = part(p, room / wide),
      both = await Promise.all([0, 1].map(s => screen(p, s, at, wide, marks))),
      H = Math.max(tall ? 900 : 800, top + both[0].height + 84),
      c = canvas(W, H),
      g = c.getContext('2d'),
      left = (W - 2 * wide - gap) / 2,
      down = top + (H - top - 84 - both[0].height) / 2;
    ground(g, W, H, 24);
    if (title) words(g, title, W / 2, 92, 40, { weight: 750, most: W - 2 * side, align: 'center' });
    for (const [n, s] of both.entries()) {
      const x = left + n * (wide + gap);
      words(g, n ? 'After' : 'Before', x, down - 18, 28);
      words(g, L.when(n ? p.second : p.first), x + wide, down - 18, 24, { weight: 500, color: SOFT, align: 'right' });
      put(g, s, x, down);
    }
    if (sign) words(g, 'Made with Lookback', W - side, H - 46, 20, { weight: 500, color: SOFT, align: 'right' });
    return { url: c.toDataURL('image/png'), canvas: c, type: 'png' };
  }

  /* One over the other: it stays on each of them, and wipes in between. */
  async function gif(p, { title, marks, sign }) {
    const V = L.data.views[L.view],
      tall = V.height > V.width,
      wide = tall ? 390 : 960,
      at = part(p, V.height / V.width),
      plain = await Promise.all([0, 1].map(s => screen(p, s, at, wide, false))),
      told = marks ? await Promise.all([0, 1].map(s => screen(p, s, at, wide, true))) : plain,
      side = 36,
      top = title ? 118 : 82,
      W = wide + 2 * side,
      H = top + plain[0].height + 62,
      c = canvas(W, H),
      g = c.getContext('2d', { willReadFrequently: true });
    const draw = (from, to, share) => {
      ground(g, W, H, 14);
      if (title) words(g, title, side, 62, 24, { weight: 750, most: W - 2 * side });
      const after = share > 0.5;
      words(g, after ? 'After' : 'Before', side, top - 12, 19);
      words(g, L.when(after ? p.second : p.first), W - side, top - 12, 17, {
        weight: 500,
        color: SOFT,
        align: 'right'
      });
      put(g, from, side, top);
      if (share > 0) {
        g.save();
        g.beginPath();
        g.rect(side, top, wide * share, to.height);
        g.clip();
        put(g, to, side, top);
        g.restore();
        if (share < 1) {
          g.fillStyle = KIND.gone;
          g.fillRect(side + wide * share - 2, top, 4, to.height);
        }
      }
      if (sign) words(g, 'Made with Lookback', W - side, H - 32, 14, { weight: 500, color: SOFT, align: 'right' });
    };
    const frames = [[plain[0], plain[1], 0, 900]];
    if (marks) frames.push([told[0], plain[1], 0, 1500]);
    const TURN = 10;
    for (let n = 1; n < TURN; n++) {
      const q = n / TURN;
      frames.push([plain[0], plain[1], q * q * (3 - 2 * q), 40]);
    }
    frames.push([plain[0], plain[1], 1, 900]);
    if (marks) frames.push([plain[0], told[1], 1, 1900]);

    const e = await L.engine(),
      film = e.film_new(W, H);
    try {
      for (const [from, to, share, ms] of frames) {
        draw(from, to, share);
        const { data } = g.getImageData(0, 0, W, H),
          at = e.reserve(data.length);
        new Uint8Array(e.memory.buffer, at, data.length).set(data);
        const frame = e.open_pixels(at, data.length, W, H);
        e.film_frame(film, frame, Math.round(ms / 10));
        e.close_picture(frame);
      }
      const size = e.film_end(film),
        bytes = new Uint8Array(e.memory.buffer, e.film_bytes(film), size).slice(),
        blob = new Blob([bytes], { type: 'image/gif' });
      return {
        url: await new Promise(done => {
          const r = new FileReader();
          r.onload = () => done(r.result);
          r.readAsDataURL(blob);
        }),
        type: 'gif'
      };
    } finally {
      e.film_close(film);
    }
  }

  async function draw() {
    const now = (turn = {}),
      shape = document.querySelector('[data-shape][aria-pressed=true]').dataset.shape,
      wish = { title: $('shotn').value.trim(), marks: $('shotc').checked, sign: $('shotm').checked };
    $('shotw').textContent = shape === 'gif' ? 'Creating the GIF…' : 'Creating the image…';
    $('shotd').removeAttribute('href');
    $('shoty').hidden = shape === 'gif';
    /* The words are drawn with the letters of the page, so those have to be here. */
    await document.fonts.ready;
    const made = await (shape === 'gif' ? gif : image)(mine.pair, wish).catch(() => null);
    if (turn !== now) return;
    mine.made = made;
    $('shotw').textContent = made ? '' : 'The image couldn’t be created.';
    if (!made) return;
    $('shoti').src = $('shotd').href = made.url;
    $('shotd').download = `${L.data.repo.split('/')[1]}-before-after.${made.type}`;
  }
  function open() {
    const pair = L.compared;
    mine = { pair: { ...pair, list: [...pair.list] }, made: null };
    $('shotn').value = pair.next ? pair.second.title : '';
    $('shoti').removeAttribute('src');
    $('shot').showModal();
    void draw();
  }
  document.addEventListener('click', e => {
    if (e.target.closest('[data-shot]')) return open();
    const b = e.target.closest('[data-shape]');
    if (!b) return;
    for (const o of document.querySelectorAll('[data-shape]')) o.setAttribute('aria-pressed', o === b);
    void draw();
  });
  for (const id of ['shotc', 'shotm']) $(id).addEventListener('change', () => void draw());
  $('shotn').addEventListener('input', () => {
    clearTimeout(draw.wait);
    draw.wait = setTimeout(() => void draw(), 350);
  });
  $('shotn').addEventListener('keydown', e => {
    if (e.key === 'Enter') e.preventDefault();
  });
  $('shoty').addEventListener('click', async () => {
    const blob = mine?.made?.canvas && (await new Promise(done => mine.made.canvas.toBlob(done, 'image/png')));
    $('shotw').textContent = await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]).then(
      () => 'Copied. You can paste it now.',
      () => 'Your browser didn’t allow copying. Download the image instead.'
    );
  });
}
