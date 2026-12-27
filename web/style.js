/* What the app is dressed in: its colors, letters and buttons, what is almost the same as something else,
   and since when. */
{
  const L = window.lookback,
    { $, esc, count, day } = L;
  let T = null;
  const vs = () => L.data.versions,
    weight = n => (n >= 700 ? 'bold' : n >= 600 ? 'half bold' : n >= 500 ? 'medium' : n < 400 ? 'thin' : 'normal'),
    round = n => (n === 999 ? 'round ends' : n ? `corners of ${n} px` : 'square corners');
  /* White on white needs an edge, and words on a color have to be readable. */
  const light = hex => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    return 0.299 * r + 0.587 * g + 0.114 * b > 150;
  };
  const gray = hex => {
    const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    return Math.max(...c) - Math.min(...c) < 14;
  };
  const since = o => (o.always ? 'From the start' : `Since ${day(o.since)}`),
    came = o =>
      o.always ? 'It was there from the start.' : `The second one came on ${day(o.since)}, with “${o.since.title}”.`;
  const LIST = { color: 'colors', size: 'letters', button: 'buttons' },
    look = o => ({
      sha: L.last.sha,
      end: L.endOf(vs().length - 1, o.view),
      box: o.boxes.find(b => b[1] + b[3] / 2 < L.endOf(vs().length - 1, o.view))
    });
  const crop = (key, o) =>
    look(o).box ? `<canvas data-crop="${key}"></canvas>` : '<span class="mute">Further down the page</span>';
  const times = n => (n === 1 ? 'once' : `${n} times`);
  const uses = c =>
    [c.back > 0 && 'background', c.text > 0 && 'words', c.line > 0 && 'lines'].filter(Boolean).join(', ');

  function odd(o, n) {
    const [a, b] = o.pair.map(i => T[LIST[o.kind]][i]);
    const see =
      o.kind === 'color'
        ? `<div class="twins"><i style="background:${a.hex}"></i><i style="background:${b.hex}"></i></div>`
        : `<div class="twins two">${o.pair.map((i, k) => crop(`${LIST[o.kind]} ${i}`, k ? b : a)).join('')}</div>`;
    const used =
      o.kind === 'color'
        ? ` ${a.hex} is used ${times(a.n)}, ${b.hex} ${times(b.n)}${b.name ? `, ${b.n === 1 ? '' : 'such as '}in “${b.name.slice(0, 50)}”` : ''}.`
        : '';
    return `<li>${see}<div><b>${esc(o.text)}</b><p>${esc(came(b) + used)}</p></div><div class="do"><button data-style="${LIST[o.kind]} ${o.pair[1]}">Show me the second</button>${L.data.wishes ? `<button data-even="${n}">Ask for a fix</button>` : ''}</div></li>`;
  }
  /* How many there were in every version: three small pictures with the same time below them. */
  function growth() {
    const list = T.counts;
    if (vs().length < 3) return '';
    const row = (key, name) => {
      const all = list.map(c => c?.[key] ?? null),
        known = all.filter(n => n !== null),
        most = Math.max(...known);
      return `<div class="grow"><p><b>${known.at(-1)}</b> ${name}${known[0] === known.at(-1) ? '' : `, ${known[0]} in the first version`}</p><div class="bars">${all.map((n, i) => (n === null ? '<span></span>' : `<button data-at="${i}" title="${esc(`${day(vs()[i])}, ${vs()[i].title}: ${n}`)}" aria-label="${esc(`${day(vs()[i])}, ${vs()[i].title}: ${n} ${name}`)}"><b style="height:${(n / most) * 100}%"></b></button>`)).join('')}</div></div>`;
    };
    return `<h2>How it grew</h2><p class="mute">One bar for every version. Click on one to see it.</p><div class="grows">${row('colors', 'colors')}${row('sizes', 'sizes of letters')}${row('buttons', 'kinds of buttons')}</div>`;
  }
  function draw() {
    if (!T) return L.put('<h1>Style</h1><p class="lead">Looking at colors, letters and buttons…</p>');
    if (!T.colors.length) return L.put('<h1>Style</h1><p class="lead">There is no page to look at.</p>');
    const n = T.odd.length,
      sizes = new Set(T.letters.map(l => l.size)).size,
      fonts = [...Map.groupBy(T.letters, l => l.font)],
      loud = T.colors.map((c, i) => [c, i]);
    const swatch = ([c, i]) =>
        `<button class="swatch" data-style="colors ${i}"><i style="background:${c.hex};color:${light(c.hex) ? '#000' : '#fff'}">Aa</i><b>${c.hex}</b><span>${uses(c)}</span><span>${esc(since(c))}</span></button>`,
      set = (name, all) =>
        all.length
          ? `<h3>${name}</h3><div class="swatches">${all.slice(0, 24).map(swatch).join('')}</div>${all.length > 24 ? `<details><summary>${all.length - 24} more</summary><div class="swatches">${all.slice(24).map(swatch).join('')}</div></details>` : ''}`
          : '';
    L.put(
      `<h1>${n ? `${count(n, 'pair is', 'pairs are')} almost the same` : 'Everything fits together'}</h1><p class="lead">When an app is made one request at a time, it collects colors and buttons that nobody decided on. ${T.pages > 1 ? `The ${T.pages} pages Lookback follows use` : 'The page Lookback follows uses'} ${count(T.colors.length, 'color', 'colors')}, ${count(sizes, 'size', 'sizes')} of letters and ${count(T.buttons.length, 'kind', 'kinds')} of buttons.</p>
    ${n ? `<ul class="rows">${T.odd.slice(0, 12).map(odd).join('')}</ul>${n > 12 ? `<p class="mute" style="margin-top:10px">And ${n - 12} more.</p>` : ''}` : ''}
    <div class="dress"><h2>Colors</h2>${set(
      'With a color',
      loud.filter(([c]) => !gray(c.hex))
    )}${set(
      'Black, white and gray',
      loud.filter(([c]) => gray(c.hex))
    )}
    <h2>Letters</h2>${fonts
      .map(
        ([font, all]) =>
          `<h3>${esc(font)}</h3><ul class="faces">${all
            .map(l => [l, T.letters.indexOf(l)])
            .sort(([a], [b]) => b.size - a.size || b.bold - a.bold)
            .slice(0, 12)
            .map(
              ([l, i]) =>
                `<li><button data-style="letters ${i}"><span class="face">${crop(`letters ${i}`, l)}</span><b>${l.size} px, ${weight(l.bold)}</b><span class="mute">${esc(since(l))}</span></button></li>`
            )
            .join('')}</ul>${all.length > 12 ? `<p class="mute">And ${all.length - 12} more.</p>` : ''}`
      )
      .join('')}
    ${
      T.buttons.length
        ? `<h2>Buttons</h2><div class="cuts">${T.buttons
            .slice(0, 16)
            .map(
              (b, i) =>
                `<button data-style="buttons ${i}"><span class="face">${crop(`buttons ${i}`, b)}</span><b>Used ${times(b.n)}</b><span class="mute">${esc([b.back || b.line ? round(b.round) : 'without a frame', `letters of ${b.size} px`].join(', '))}</span><span class="mute">${esc(since(b))}</span></button>`
            )
            .join('')}</div>${T.buttons.length > 16 ? `<p class="mute">And ${T.buttons.length - 16} more.</p>` : ''}`
        : ''
    }
    ${growth()}</div>`,
      () => {
        for (const c of document.querySelectorAll('#room canvas[data-crop]')) {
          const [list, i] = c.dataset.crop.split(' '),
            o = T[list][i],
            { sha, end, box } = look(o);
          void bare(c, sha, o.view, box, end, !!c.closest('.twins'), list === 'letters');
        }
      }
    );
  }
  /* A thing as it is, with a little of what is around it. Letters are shown as large as they are, so that two
   sizes can be compared. Of a long text, the beginning is enough. */
  async function bare(canvas, sha, view, [x, y, w, h], end, small, words) {
    const V = L.data.views[view],
      wide = small ? 112 : 196,
      high = small ? 84 : 72,
      W = Math.min(V.width, Math.max(40, Math.min(w, words ? (h > high ? h * 2.6 : wide - 8) : 420) + 8)),
      H = Math.min(h + 8, ((W * high) / wide) * 1.6),
      X = Math.max(0, Math.min(x - 4, V.width - W)),
      Y = Math.max(0, Math.min(y - 4, end - H)),
      k = Math.min(wide / W, high / H, words ? 1 : 1.4),
      s = k * Math.min(2, devicePixelRatio),
      off = new OffscreenCanvas(Math.max(1, W * s), Math.max(1, H * s));
    if (
      !(await L.paint(
        off.getContext('2d'),
        `/shots/${view}/${sha}.png`,
        end > V.height ? `/shots/${view}/${sha}.rest.png` : null,
        V,
        [X, Y, W, H],
        W * s
      )) ||
      !canvas.isConnected
    )
      return;
    canvas.width = off.width;
    canvas.height = off.height;
    canvas.style.width = `${W * k}px`;
    canvas.getContext('2d').drawImage(off, 0, 0);
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-style],[data-even],[data-at]');
    if (!b || L.now() !== 'style') return;
    if (b.dataset.at) {
      const v = vs()[b.dataset.at];
      L.enter('history');
      return L.go(L.view, v);
    }
    if (b.dataset.style) {
      const [list, i] = b.dataset.style.split(' '),
        o = T[list][i];
      L.enter('history');
      return L.go(o.view, L.last, o.boxes);
    }
    const o = T.odd[b.dataset.even],
      thing = T[LIST[o.kind]][o.pair[1]];
    L.wish({
      v: L.last,
      view: thing.view,
      box: look(thing).box ?? null,
      kind: null,
      name: '',
      text: L.quiet(
        `${o.wish}\n${thing.always ? '' : `It came on ${day(thing.since)} with “${thing.since.title.slice(0, 200)}” (${thing.since.sha.slice(0, 7)}).`}`.trim()
      )
    });
  });
  L.room({
    name: 'style',
    title: 'Style',
    after: 'checkup',
    plain: true,
    has: () => true,
    count: () => T?.odd.length,
    load: async () => {
      T = await fetch('/api/style')
        .then(r => r.json())
        .catch(() => null);
      L.redraw();
    },
    draw
  });
}
