/* Online: what visitors see right now, next to the newest version, and what became of the last try to
   publish it. */
{
  const L = window.lookback,
    { $, esc, count, day } = L;
  let O = null,
    asking = false,
    timer = 0,
    next = '';
  const vs = () => L.data.versions,
    views = () => L.data.views;

  async function ask(how = '') {
    if (asking) {
      next ||= how;
      return;
    }
    asking = true;
    clearTimeout(timer);
    try {
      for (let first = how; ; first = '') {
        const got = await L.get(`/api/online${first}`);
        O = got.why ? { seen: [], read: true, problem: got.why } : got;
        L.redraw();
        if (!got.busy) break;
        await new Promise(done => setTimeout(done, 700));
      }
    } finally {
      asking = false;
    }
    // Somebody wanted to see more than was asked for at first.
    if (next) {
      const more = next;
      next = '';
      return ask(more);
    }
    // While something is being published, the news change by themselves.
    if (O?.last?.state === 'running' && L.now() === 'online') timer = setTimeout(() => ask('?news'), 12000);
  }
  const behind = () => O?.live?.behind ?? 0,
    failed = () => O?.last?.state === 'failed';

  /* What happened when somebody tried to publish. Only a failure needs many words. */
  function news() {
    const t = O.last;
    if (!t) return '';
    const when = `${day(t)}${t.title ? `, with “${esc(t.title)}”` : ''}`,
      link = t.url ? `<a class="btn" target="_blank" rel="noopener" href="${esc(t.url)}">See it on GitHub</a>` : '';
    if (t.state === 'running')
      return `<div class="done"><b>It is being published now.</b> <span class="mute">${when}. This page tells you when it is done.</span></div>`;
    if (t.state === 'done') return '';
    return `<div class="done bad"><b>The last try to publish it failed</b><p>${when}. ${behind() || !O.live ? 'So visitors do not have it yet.' : ''}</p>${t.step ? `<p>It stopped at “${esc(t.step)}”${t.why ? `: ${esc(t.why)}` : '.'}</p>` : ''}<div class="do">${t.run && L.data.restores ? '<button class="main" data-online="again">Try again</button>' : ''}${L.data.wishes ? '<button data-online="fix">Ask for a fix</button>' : ''}${link}</div></div>`;
  }
  function card(s) {
    const V = views()[s.view],
      many = views().length > 1,
      where = [
        views().some(v => v.name !== V.name) && V.name,
        many && (V.screen === 'phone' ? 'on a phone' : 'on a computer')
      ]
        .filter(Boolean)
        .join(', '),
      LABEL = { gone: 'Missing', new: 'Only there', changed: 'Different' },
      say = t => t.replace(/ now (says|reads) (?=[“…])/, behind() ? ' still $1 ' : ' there $1 ');
    return `<article class="card"><div class="pic" style="--r:${V.width / V.height}">${s.state === 'failed' ? `<p class="none">It could not be opened. ${esc(s.why ?? '')}</p>` : L.pair({ src: L.shot(L.last, s.view), rest: L.rest(L.last, s.view), tall: L.tall(L.last, s.view) }, { src: `/online/${s.view}.png?${O.visits}`, rest: s.tall ? `/online/${s.view}.rest.png?${O.visits}` : null, tall: s.tall, alt: 'What visitors see' }, V, 'Slide to see the newest version')}</div>
    <h3>${s.state === 'same' ? 'The same as your newest version' : s.state === 'differs' ? (s.data ? 'It shows other data' : 'Not the same as your newest version') : 'No picture'}</h3>${s.state === 'differs' && s.data ? `<p class="mute">Your website gets its data from a server. The picture of your newest version has ${L.last.looks[s.view]?.alone ? 'none' : 'what you recorded'}, so they look different for that reason alone.</p>` : ''}${where ? `<p class="mute">${esc(where)}</p>` : ''}${
      s.changes.length
        ? `<ul>${s.changes
            .slice(0, 7)
            .map(
              c => `<li class="${c.loud ? 'loud' : ''}"><b>${LABEL[c.type]}</b><span>${esc(say(c.text))}</span></li>`
            )
            .join(
              ''
            )}${s.changes.length > 7 ? `<li><b></b><span>And ${s.changes.length - 7} more</span></li>` : ''}</ul>`
        : ''
    }</article>`;
  }
  function draw() {
    if (!O?.read) return L.put('<h1>Online</h1><p class="lead">Asking GitHub, and visiting your app…</p>');
    const n = behind(),
      l = O.live,
      v = l?.version == null ? null : vs()[l.version],
      same = O.seen.length && O.seen.every(s => s.state === 'same');
    if (O.problem && !O.url && !O.last)
      return L.put(
        `<h1>Online</h1><p class="lead">${esc(O.problem)}</p><p><button data-online="look"${O.busy ? ' disabled' : ''}>Look again</button></p>`
      );
    const title = !O.url
      ? 'Your app has no address yet'
      : n
        ? `Visitors are ${count(n, 'version', 'versions')} behind`
        : (l?.behind === 0 && !(O.seen.length && O.seen.every(s => s.state === 'differs' && !s.data))) || same
          ? 'Visitors have your newest version'
          : 'What visitors see';
    const lead = !O.url
      ? 'GitHub does not know where this app is online. If it is, write its address here. Lookback remembers it on this computer.'
      : `${v ? `They have the version of ${day(v)}, “${esc(v.title)}”.` : 'This is your app as it is online right now.'} Drag over a picture to compare it with your newest version.`;
    L.put(
      `<h1>${title}</h1><p class="lead">${lead}${O.url ? ` <a target="_blank" rel="noopener" href="${esc(O.url)}">${esc(O.url.replace(/^https?:\/\/|\/$/g, ''))}</a>&nbsp;<button class="link mute" data-online="move">Is this the wrong address?</button>` : ''}</p>${O.problem ? `<p class="lead">${esc(O.problem)}</p>` : ''}${news()}
    ${O.seen.length ? `<div class="cards">${O.seen.map(card).join('')}</div>` : O.busy && O.url ? '<p class="mute">Visiting your app…</p>' : ''}
    ${O.url ? '' : '<form id="where-is"><input id="oaddr" type="text" inputmode="url" autocomplete="off" spellcheck="false" aria-label="Address of your app" placeholder="https://your-app.com"><button class="main">Look there</button></form>'}
    <p style="margin-top:22px"${O.url ? '' : ' hidden'}><button data-online="look"${O.busy ? ' disabled' : ''}>Look again</button></p>`,
      () => {
        for (const [i, el] of document.querySelectorAll('#room .card .pic').entries()) {
          const s = O.seen[i],
            V = views()[s.view],
            places = s.changes.flatMap(c => L.spots(c, 1e6)),
            first = Math.min(...places.map(b => b[1]));
          if (places.length && first >= V.height) el.scrollTop = ((first - V.height * 0.25) / V.width) * el.clientWidth;
        }
      }
    );
  }
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-online]');
    if (!b) return;
    const t = O.last;
    if (b.dataset.online === 'look') return ask('?again');
    if (b.dataset.online === 'move') {
      O = { ...O, url: null, seen: [] };
      L.redraw();
      return $('oaddr').focus();
    }
    if (b.dataset.online === 'fix')
      return L.wish({
        v: L.last,
        box: null,
        kind: null,
        name: '',
        text: L.quiet(
          `Publishing the app fails, so visitors do not get the newest version.\nIt stopped at “${t.step ?? 'an unknown step'}”${t.why ? `: ${t.why}` : ''} (${t.sha.slice(0, 7)}).`
        )
      });
    b.disabled = true;
    const got = await L.post('/api/online', { again: t.run });
    if (got.why) {
      b.disabled = false;
      return L.say(got.why);
    }
    L.say('GitHub is trying it once more.');
    void ask('?news');
  });
  document.addEventListener('submit', async e => {
    if (e.target.id !== 'where-is') return;
    e.preventDefault();
    const got = await L.post('/api/online', { address: $('oaddr').value });
    if (got.why) return L.say(got.why);
    O = { ...O, read: false };
    L.redraw();
    void ask('?again');
  });
  L.room({
    name: 'online',
    title: 'Online',
    after: 'news',
    plain: true,
    has: D => D.online,
    count: () => (failed() ? '!' : behind()),
    loud: failed,
    load: () => void ask('?news'),
    enter: () => void ask(O?.seen.length ? '' : '?again'),
    draw
  });
}
