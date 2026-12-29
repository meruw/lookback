/* Uncommitted: how the app looks with what is in the folder on this computer, next to the newest version on
   GitHub. It looks again by itself while people, or their agents, save files. */
{
  const L = window.lookback,
    { $, esc, count } = L,
    LABEL = { gone: 'Removed', new: 'Added', changed: 'Changed' };
  let H = null,
    asking = false,
    timer = 0,
    moving = false;
  const views = () => L.data.views,
    inside = () => L.now() === 'here',
    /* On another screen the same change is no other change. */
    all = () => [
      ...new Map((H?.idea?.looks ?? []).flatMap(l => l?.changes ?? []).map(c => [c.type + c.text, c])).values()
    ],
    broken = () => (H?.idea?.verdict ?? []).filter(o => !o.fixed),
    torn = () => (H?.idea?.vows ?? []).filter(o => o.does === 'breaks'),
    unseen = () => H?.idea?.state === 'clash' || H?.idea?.state === 'failed';

  async function ask(how = '') {
    if (asking) return;
    asking = true;
    clearTimeout(timer);
    try {
      for (let first = how; ; first = first === '?news' ? first : '') {
        const got = await L.get(`/api/here${first}`);
        H = got.why ? { ...H, read: true, problem: got.why } : got;
        L.redraw();
        if (H.read && !H.busy) break;
        await new Promise(done => setTimeout(done, 500));
      }
    } finally {
      asking = false;
    }
    next();
  }
  /* A build is too much for every file that is saved, so then people say when. */
  const quick = () => (H?.slow ? '?news' : '');
  function next() {
    clearTimeout(timer);
    if (inside() && H?.root && !document.hidden) timer = setTimeout(() => inside() && ask(quick()), 2000);
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && inside() && H?.root) void ask(quick());
  });

  function name(i) {
    const V = views()[i],
      where = [
        views().some(v => v.name !== V.name) && V.name,
        views().some(v => v.screen !== V.screen) && `on a ${V.screen}`
      ]
        .filter(Boolean)
        .join(', ');
    return where && where[0].toUpperCase() + where.slice(1);
  }
  /* One page twice: as it is on GitHub, and as it is in the folder. What is gone is marked where it was. */
  function card(look, i, known) {
    const V = views()[i],
      late = H.idea.state === 'clash',
      changes = late ? [] : look.changes,
      fresh = changes.filter(c => !known.has(c.type + c.text)),
      where = name(i),
      high = Math.max(L.tall(L.last, i), look.tall ?? V.height),
      problems = broken().filter(o => o.view === i && !known.has(o.text)),
      mark = side =>
        changes
          .filter(c => (side === 'was' ? c.type !== 'new' : c.type !== 'gone'))
          .flatMap(c =>
            L.spots({ boxes: c[side] ?? (side === 'was' && c.type !== 'gone' ? [] : c.boxes) }, 1e6).map(b =>
              L.ring(b, c.type)
            )
          )
          .slice(0, 12)
          .join(''),
      page = (caption, src, rest, alt, side) =>
        `<figure><figcaption>${caption}</figcaption><div class="pic" tabindex="0" role="group" aria-label="${alt}" style="--r:${V.width / V.height}"><div class="paper" style="--p:${V.width / high};--f:${(V.height / high) * 100}%"><img src="${src}" alt="${alt}">${rest ? `<img class="rest" loading="lazy" src="${rest}" alt="">` : ''}<svg viewBox="0 0 ${V.width} ${high}" aria-hidden="true">${mark(side)}</svg></div></div></figure>`;
    for (const c of changes) known.add(c.type + c.text);
    for (const o of problems) known.add(o.text);
    return `<article class="twice${V.screen === 'phone' ? ' slim' : ''}" data-w="${i}">${where ? `<h2>${esc(where)}</h2>` : ''}<div class="two">${page('On GitHub', L.shot(L.last, i), L.rest(L.last, i), 'The version on GitHub', 'was')}${page('In your folder', `/shots/${i}/${H.idea.shown}.png`, look.tall ? `/shots/${i}/${H.idea.shown}.rest.png` : null, 'The app with your changes', 'now')}</div>${
      fresh.length
        ? `<ul>${fresh
            .slice(0, 14)
            .map(
              c =>
                `<li class="is-${c.type}${c.loud ? ' loud' : ''}"><b>${LABEL[c.type]}</b><span>${esc(c.text)}</span></li>`
            )
            .join('')}${fresh.length > 14 ? `<li><b></b><span>And ${fresh.length - 14} more</span></li>` : ''}</ul>`
        : late
          ? ''
          : `<p class="mute">${changes.length ? 'The same changes.' : `Same content, but ${Math.max(1, Math.round(look.differs * 100))}% of the screenshot is different.`}</p>`
    }${problems.length ? `<h3>New ${problems.length > 1 ? 'problems' : 'problem'}</h3><ul>${problems.map(o => `<li class="${o.loud ? 'bad' : ''}"><span>${esc(o.text)}</span></li>`).join('')}</ul>` : ''}</article>`;
  }
  const form = () =>
    `<form id="where-here"><input id="hfolder" type="text" autocomplete="off" spellcheck="false" aria-label="Folder of the project" placeholder="${/win/i.test(navigator.platform) ? 'C:\\projects\\my-app' : '~/projects/my-app'}"><button class="main">Open</button></form><p class="mute">Lookback only reads the folder. Nothing in it is changed or uploaded.</p>`;
  function draw() {
    if (!H?.read) return L.put('<h1>Uncommitted changes</h1><p class="lead">Looking for your changes…</p>');
    if (!H.root || moving)
      return L.put(
        `<h1>Uncommitted changes</h1><p class="lead">See how your app looks with your latest changes, before you commit them. Where is ${esc(L.data.repo)} on this computer?</p>${form()}`
      );
    const t = H.idea,
      place = `<p class="mute here">${esc(H.root)}${H.branch ? `, branch ${esc(H.branch)}` : ''} <button class="link mute" data-here="move">Change folder</button></p>`,
      files = [
        H.files && `${count(H.files, 'file isn’t', 'files aren’t')} committed`,
        H.ahead && `${count(H.ahead, 'commit isn’t', 'commits aren’t')} on GitHub yet`
      ]
        .filter(Boolean)
        .join(' and '),
      again = `<button data-here="look"${H.busy ? ' disabled' : ''}>Check now</button>`;
    if (H.problem)
      return L.put(`<h1>Uncommitted changes</h1><p class="lead">${esc(H.problem)}</p>${place}<p>${again}</p>`);
    if (!t)
      return L.put(
        H.stale || H.busy
          ? `<h1>${H.busy ? 'Taking a screenshot…' : 'Uncommitted changes'}</h1><p class="lead">${files}.${H.slow && !H.busy ? ' Your app needs a build, so it’s only checked when you ask.' : ''}</p>${place}${H.busy ? '' : `<p>${again}</p>`}`
          : `<h1>Nothing to commit</h1><p class="lead">Your folder is the same as the latest version on GitHub. When you save a file, the difference shows up here.</p>${place}`
      );
    const list = all(),
      title =
        t.state === 'failed'
          ? 'The app doesn’t open with your changes'
          : t.state === 'clash'
            ? 'GitHub has newer changes'
            : list.length
              ? count(list.length, 'visible change', 'visible changes')
              : t.lost.length
                ? 'A page doesn’t open with your changes'
                : 'No visible changes',
      lead =
        t.state === 'failed'
          ? (t.broken ?? t.why)
          : t.state === 'clash'
            ? `${t.why} This is your folder without them. Pull the latest version first.`
            : `${files}.`,
      seen = t.looks
        .map((l, i) => [l, i])
        .filter(([l]) => l?.picture && (t.state === 'clash' || l.changes.length || l.differs >= 0.002));
    const known = new Set(),
      open = t.looks.find(l => l?.open)?.open,
      acts = [
        (list.length || broken().length || t.state === 'failed') && '<button data-here="copy">Copy prompt</button>',
        open && `<a class="btn" target="_blank" rel="noopener" href="${esc(open)}">Open</a>`,
        H.slow && again,
        H.slow && H.stale && !H.busy && '<span class="mute">You saved more changes since this screenshot.</span>'
      ].filter(Boolean);
    L.put(
      `<h1>${H.busy ? 'Taking a screenshot…' : title}</h1><p class="lead">${esc(lead)}</p>${place}${acts.length ? `<p class="acts">${acts.join('')}</p>` : ''}
    ${torn()
      .map(
        o =>
          `<p class="bad">Removes a required element: ${esc(o.text)}. ${esc(o.why[0].toUpperCase() + o.why.slice(1))}.</p>`
      )
      .join(
        ''
      )}${t.lost.map(o => `<p class="bad">${esc(name(o.view) || 'The page')} couldn’t be opened: ${esc(o.why)}</p>`).join('')}
    ${seen.map(([l, i]) => card(l, i, known)).join('')}`,
      () => {
        /* Both begin where the first change is, and scroll together. */
        for (const el of document.querySelectorAll('#room .twice')) {
          const i = +el.dataset.w,
            V = views()[i],
            pics = [...el.querySelectorAll('.pic')],
            first = Math.min(...t.looks[i].changes.flatMap(c => L.spots(c, 1e6)).map(b => b[1])),
            from = Number.isFinite(first) && first >= V.height ? first - V.height * 0.25 : 0;
          for (const pic of pics) {
            pic.scrollTop = (from / V.width) * pic.clientWidth;
            pic.addEventListener(
              'scroll',
              () => {
                for (const o of pics) if (Math.abs(o.scrollTop - pic.scrollTop) > 1) o.scrollTop = pic.scrollTop;
              },
              { passive: true }
            );
          }
        }
      }
    );
  }
  /* What an agent needs to know. It has the code, so it only has to hear what a person would see. */
  function prompt() {
    const t = H.idea,
      lines = [
        ...all().map(c => `- ${LABEL[c.type]}: ${c.text}`),
        ...broken().map(o => `- New problem: ${o.text}`),
        ...torn().map(o => `- Removes a required element: ${o.text}`)
      ];
    return t.state === 'failed'
      ? `The app doesn’t open with the uncommitted changes in this repo: ${t.broken ?? t.why}\n\nFind the cause and fix it.`
      : `The uncommitted changes in this repo do this to the app, compared with the latest version on GitHub:\n\n${[...new Set(lines)].join('\n')}\n\nKeep what I asked for. If something was removed or broken by accident, put it back.`;
  }
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-here]');
    if (!b) return;
    if (b.dataset.here === 'look') return ask('?again');
    if (b.dataset.here === 'move') {
      moving = true;
      L.redraw();
      $('hfolder').value = H.root ?? '';
      return $('hfolder').focus();
    }
    await navigator.clipboard.writeText(prompt()).then(
      () => L.say('Copied. Paste it into your coding agent.'),
      () => L.say('Your browser didn’t allow copying.')
    );
  });
  document.addEventListener('submit', async e => {
    if (e.target.id !== 'where-here') return;
    e.preventDefault();
    const got = await L.post('/api/here', { folder: $('hfolder').value });
    if (got.why) return L.say(got.why);
    moving = false;
    H = null;
    L.redraw();
    void ask();
  });
  L.room({
    name: 'here',
    title: 'Uncommitted',
    after: 'history',
    plain: true,
    has: D => D.here,
    count: () => (unseen() ? '!' : all().length),
    loud: () =>
      unseen() || torn().length > 0 || all().some(c => c.type === 'gone' && c.loud) || broken().some(o => o.loud),
    load: () => void ask('?news').then(() => H?.stale && !H.slow && ask()),
    enter: () => void ask(quick()),
    draw
  });
}
