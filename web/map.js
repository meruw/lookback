/* The map: every screen of the app as it is now, and how people get from one to the next. */
{
  const L = window.lookback,
    { $, esc, count } = L;
  let M = null,
    asking = false;
  document.body.insertAdjacentHTML(
    'beforeend',
    `<dialog id="spot" aria-labelledby="spott"><form method="dialog"><div class="in"><div id="spic" tabindex="0" role="region" aria-label="The whole page. Scroll to see more of it."></div><div><h2 id="spott"></h2><p class="mute" id="spath"></p><div id="sinfo"></div><div class="do" id="sdo"></div></div></div><div class="end"><button value="no">Close</button></div></form></dialog>`
  );

  async function ask(again) {
    if (asking) return;
    asking = true;
    try {
      for (let first = again; L.now() === 'map'; first = false) {
        const got = await L.get(`/api/map${first ? '?again=1' : ''}`);
        M = got.why ? { spots: [], read: true, problem: got.why } : got;
        L.redraw();
        if (!got.busy) break;
        await new Promise(done => setTimeout(done, 700));
      }
    } finally {
      asking = false;
    }
  }
  const wrong = s => s.problems.filter(p => p.loud).length,
    followed = s =>
      L.data.views.some(
        v => !v.steps.length && `/${v.page.replace(/^\/|\/$/g, '')}` === s.path.replace(/(.)\/$/, '$1')
      );
  const card = (s, n) =>
    `<button class="spot ${s.state}${n === 0 ? ' home' : ''}" data-spot="${n}"><span class="shot">${s.picture ? `<img loading="lazy" src="/map/${s.picture}.png" alt="">` : `<span>${s.state === 'waiting' ? 'Taking its picture' : s.state === 'missing' ? 'This page does not exist' : 'No picture'}</span>`}${wrong(s) ? `<em>${count(wrong(s), 'problem', 'problems')}</em>` : ''}</span><b>${esc(s.name || s.path)}</b><span class="mute">${esc(s.path)}</span>${s.more ? `<span class="mute">and ${s.more} more like it</span>` : ''}</button>`;

  /* A screen, and to its right everything that is first reached from there. Screens that lead nowhere new
   stand together in a box. */
  function branch(n) {
    const all = M.spots.map((s, i) => [s, i]).filter(([s]) => s.from === n),
      ends = all.filter(([, i]) => !M.spots.some(s => s.from === i)),
      ways = all.filter(a => !ends.includes(a));
    const box = ends.length
      ? `<div class="box${ends.length > 4 ? ' wide' : ''}">${ends.map(([s, i]) => card(s, i)).join('')}</div>`
      : '';
    return `<div class="branch">${card(M.spots[n], n)}${all.length ? `<div class="on">${box}${ways.map(([, i]) => branch(i)).join('')}</div>` : ''}</div>`;
  }
  /* The lines between them, drawn once everything has its place. */
  function lines() {
    const map = document.querySelector('#room .map'),
      svg = map?.querySelector('svg.lines');
    if (!svg) return;
    const m = map.getBoundingClientRect(),
      out = [];
    for (const on of map.querySelectorAll('.on')) {
      const a = on.previousElementSibling.querySelector('.shot').getBoundingClientRect();
      for (const kid of on.children) {
        const b = (kid.matches('.box') ? kid : kid.querySelector('.shot')).getBoundingClientRect(),
          x = a.right - m.left,
          y = a.top + a.height / 2 - m.top,
          X = b.left - m.left,
          Y = kid.matches('.box')
            ? Math.max(b.top + 26, Math.min(a.top + a.height / 2, b.bottom - 26)) - m.top
            : b.top + b.height / 2 - m.top,
          mid = (x + X) / 2;
        out.push(`<path d="M${x} ${y}C${mid} ${y} ${mid} ${Y} ${X} ${Y}"/><circle cx="${X}" cy="${Y}" r="4"/>`);
      }
    }
    svg.setAttribute('width', map.scrollWidth);
    svg.setAttribute('height', map.scrollHeight);
    svg.innerHTML = out.join('');
  }
  /* One problem is often on every screen, as with a link in a menu. That is one problem. */
  function gather() {
    const all = new Map();
    for (const [n, s] of M.spots.entries())
      for (const p of s.problems) {
        const o = all.get(p.text);
        if (o) o.at.push(n);
        else all.set(p.text, { ...p, at: [n] });
      }
    return [...all.values()].sort((a, b) => b.loud - a.loud || b.at.length - a.at.length);
  }
  function draw() {
    if (!M?.spots.length)
      return L.put(
        `<h1>Map</h1><p class="lead">${M?.problem ? esc(M.problem) : 'Opening your app…'}</p>${M?.problem ? '<p><button data-walk>Try again</button></p>' : ''}`
      );
    const S = M.spots,
      seen = S.filter(s => s.state === 'ready').length,
      lost = S.map((s, n) => [s, n]).filter(([s, n]) => s.from === null && n > 0),
      holes = new Set(S.filter(s => s.state === 'missing').map(s => s.path.replace(/^\/+|\/+$|\.html?$/g, ''))),
      list = gather().filter(p => {
        const to = /leads to a page that does not exist: (.*)$/.exec(p.text)?.[1];
        return to === undefined || ![...holes].some(h => to.replace(/\/+$|\.html?$/g, '').endsWith(`/${h}`));
      }),
      shut = S.map((s, n) => [s, n]).filter(([s]) => s.state === 'failed' && !s.leads),
      dead = S.map((s, n) => [s, n]).filter(([s]) => s.state === 'missing'),
      n = list.length + dead.length + shut.length;
    const name = i => S[i].name || S[i].path,
      where = at =>
        at.length === 1
          ? `On “${esc(name(at[0]))}”`
          : at.length === seen
            ? `On all ${seen} screens`
            : `On ${at.length} screens: ${at
                .slice(0, 4)
                .map(i => `“${esc(name(i))}”`)
                .join(', ')}${at.length > 4 ? ` and ${at.length - 4} more` : ''}`;
    L.put(
      `<h1>${M.busy ? `${count(seen, 'screen', 'screens')} so far` : `Your app has ${count(seen, 'screen', 'screens')}${M.left ? ' and more' : ''}`}</h1>
    <p class="lead">This is your app today. Lookback started at the home page and followed every link. ${M.busy ? 'It is still walking.' : 'Click on a screen to see all of it.'}</p>
    <div class="map"><svg class="lines" aria-hidden="true"></svg>${branch(0)}</div>
    ${lost.length ? `<h2>Lookback found no link to these</h2><p class="mute">They are among the files of your app. Unless a button leads there, people only get to them when they know the address.</p><div class="map"><div class="box wide">${lost.map(([s, n]) => card(s, n)).join('')}</div></div>` : ''}
    ${!M.busy ? (n ? `<h2>${count(n, 'thing is', 'things are')} not right in the whole app</h2><ul class="wrongs">${dead.map(([s, i]) => `<li class="loud"><b>${esc(`${s.by ? `“${s.by}”` : 'A link'} leads to a page that does not exist: ${s.path}`)}</b><p>${where([s.from ?? i])}</p></li>`).join('')}${shut.map(([s, i]) => `<li><b>${esc(`“${name(i)}” could not be shown`)}</b><p>${esc(s.why ?? '')}</p></li>`).join('')}${list.map(p => `<li class="${p.loud ? 'loud' : ''}"><b>${esc(p.text)}</b><p>${where(p.at)}${p.phone ? ', on a phone' : ''}</p></li>`).join('')}</ul>` : `<h2>Everything Lookback can check is fine${seen > 1 ? ' on all of them' : ''}</h2>`) : ''}
    ${!M.busy && S.length === 1 ? `<p class="mute" style="margin-top:14px">It follows links, not buttons. To see the history of a screen behind a button, write down the way there${L.data.home ? ' in the settings of this project' : ', such as <code>--page "/ > Start"</code>'}.</p>` : ''}
    ${M.left ? `<p class="mute">${count(M.left, 'more page was', 'more pages were')} found and not opened.</p>` : ''}
    <p style="margin-top:22px"><button data-walk${M.busy ? ' disabled' : ''}>Walk through it again</button></p>`,
      lines
    );
  }

  function open(n) {
    const s = M.spots[n],
      V = { width: 1280, height: 800 },
      high = s.tall ?? V.height,
      name = i => M.spots[i].name || M.spots[i].path,
      link = i => `<button class="link" type="button" data-spot="${i}">${esc(name(i))}</button>`,
      from = M.spots
        .map((o, i) => [o, i])
        .filter(([o, i]) => i !== n && o.to.includes(n))
        .map(([, i]) => i);
    $('spott').textContent = s.name || s.path;
    $('spath').textContent = s.path;
    $('spic').scrollTop = 0;
    $('spic').innerHTML = s.picture
      ? `<div class="paper" style="--p:${V.width / high};--f:${(V.height / high) * 100}%"><img src="/map/${s.picture}.png" alt="${esc(s.name)}">${s.tall ? `<img class="rest" src="/map/${s.picture}.rest.png" alt="">` : ''}</div>`
      : `<p class="none">${esc(s.state === 'missing' ? 'This page does not exist.' : (s.why ?? 'No picture yet.'))}</p>`;
    const few = (list, word) =>
      list.length
        ? `<p>${word} ${list.slice(0, 8).map(link).join(', ')}${list.length > 8 ? ` and ${list.length - 8} more` : ''}.</p>`
        : '';
    $('sinfo').innerHTML =
      `${n && s.from !== null ? few(from, 'People get here from') : n ? '<p>Lookback found no link that leads here.</p>' : ''}${few(s.to, 'From here they can go to')}${s.alone ? '<p class="mute">It asked for data from a server that is not running here, so it may look emptier than it is.</p>' : ''}${s.problems.length ? `<ul class="wrongs">${s.problems.map(p => `<li class="${p.loud ? 'loud' : ''}"><b>${esc(p.text)}</b>${p.phone ? '<p>On a phone</p>' : ''}</li>`).join('')}</ul>` : ''}`;
    const home = L.data.home,
      page = s.page.replace(/^\//, '') || '/';
    $('sdo').innerHTML =
      s.state !== 'ready'
        ? ''
        : `${M.open ? `<a class="btn" target="_blank" rel="noopener" href="${esc(M.open.replace(/\/?$/, '/') + (page === '/' ? '' : page))}">Open it</a>` : ''}${followed(s) ? '<p class="mute">Its history is already followed.</p>' : home ? `<a class="btn main" href="http://localhost:${home}/#settings=${encodeURIComponent(L.data.repo)}&page=${encodeURIComponent(page)}">See its history</a>` : `<p class="mute">To see its history, start Lookback with <code>--page "${esc(page)}"</code>.</p>`}`;
    if (!$('spot').open) $('spot').showModal();
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.spot) {
      e.preventDefault();
      open(+b.dataset.spot);
    }
    if ('walk' in b.dataset) ask(true);
  });
  addEventListener('resize', () => {
    if (L.now() === 'map') lines();
  });
  L.room({
    name: 'map',
    title: 'Map',
    after: 'history',
    plain: true,
    has: D => D.map,
    count: () => M?.spots.filter(s => s.state === 'ready').length,
    enter: () => void ask(),
    draw
  });
}
