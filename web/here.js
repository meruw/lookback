/* Uncommitted: how the app looks with what is in the folder on this computer, next to the newest version on
   GitHub. It looks again by itself while people, or their agents, save files. When several agents work in a copy
   of the folder each, all of them are next to each other, and one opens with a click. */
{
  const L = window.lookback,
    { $, esc, count } = L,
    LABEL = { gone: 'Removed', new: 'Added', changed: 'Changed' };
  let H = null,
    asking = false,
    timer = 0,
    moving = false,
    /* The folder that people opened, when there are several. */
    chosen = null;
  const views = () => L.data.views,
    inside = () => L.now() === 'here',
    /* On another screen the same change is no other change. */
    all = f => [
      ...new Map((f?.idea?.looks ?? []).flatMap(l => l?.changes ?? []).map(c => [c.type + c.text, c])).values()
    ],
    broken = f => (f?.idea?.verdict ?? []).filter(o => !o.fixed),
    torn = f => (f?.idea?.vows ?? []).filter(o => o.does === 'breaks'),
    unseen = f => f?.idea?.state === 'clash' || f?.idea?.state === 'failed',
    bad = f =>
      unseen(f) ||
      !!f?.problem ||
      torn(f).length > 0 ||
      all(f).some(c => c.type === 'gone' && c.loud) ||
      broken(f).some(o => o.loud),
    /* Folders where something is different, and those where only files are. */
    seen = () => (H?.folders ?? []).filter(f => f.stale || f.problem || f.idea?.state !== 'same'),
    alike = () => (H?.folders ?? []).filter(f => !seen().includes(f)),
    /* The one folder to show, or nothing when people should see all of them. */
    one = () => {
      const some = seen(),
        there = chosen && [H.first, ...H.folders].find(f => f.root === chosen);
      if (there) return there;
      chosen = null;
      return some.length > 1 ? null : (some[0] ?? H?.first);
    };

  async function ask(how = '') {
    if (asking) return;
    asking = true;
    clearTimeout(timer);
    try {
      for (let next = how; ; next = how === '?news' ? how : quick()) {
        const got = await L.get(`/api/here${next}`);
        H = got.why ? { first: {}, folders: [], ...H, read: true, busy: false, why: got.why } : got;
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
    if (inside() && H?.first.root && !document.hidden) timer = setTimeout(() => inside() && ask(quick()), 2000);
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && inside() && H?.first.root) void ask(quick());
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
  function card(f, look, i, known) {
    const V = views()[i],
      late = f.idea.state === 'clash',
      changes = late ? [] : look.changes,
      fresh = changes.filter(c => !known.has(c.type + c.text)),
      where = name(i),
      high = Math.max(L.tall(L.last, i), look.tall ?? V.height),
      problems = broken(f).filter(o => o.view === i && !known.has(o.text)),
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
    return `<article class="twice${V.screen === 'phone' ? ' slim' : ''}" data-w="${i}">${where ? `<h2>${esc(where)}</h2>` : ''}<div class="two">${page('On GitHub', L.shot(L.last, i), L.rest(L.last, i), 'The version on GitHub', 'was')}${page(chosen ? esc(f.name) : 'In your folder', `/shots/${i}/${f.idea.shown}.png`, look.tall ? `/shots/${i}/${f.idea.shown}.rest.png` : null, 'The app with your changes', 'now')}</div>${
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
  /* What is not on GitHub yet, in numbers. */
  const files = f =>
    [
      f.files && `${count(f.files, 'file isn’t', 'files aren’t')} committed`,
      f.ahead &&
        `${count(f.ahead, 'commit isn’t', 'commits aren’t')} ${f.branch === L.data.branch ? 'on GitHub' : `in ${esc(L.data.branch)}`} yet`
    ]
      .filter(Boolean)
      .join(' and ');
  const again = f => `<button data-here="look" data-root="${esc(f.root)}"${H.busy ? ' disabled' : ''}>`;
  /* A page starts where its first change is. */
  function begin(pics, look, V) {
    const first = Math.min(...look.changes.flatMap(c => L.spots(c, 1e6)).map(b => b[1])),
      from = Number.isFinite(first) && first >= V.height ? first - V.height * 0.25 : 0;
    for (const pic of pics) pic.scrollTop = (from / V.width) * pic.clientWidth;
  }

  function draw() {
    if (!H?.read) return L.put('<h1>Uncommitted changes</h1><p class="lead">Looking for your changes…</p>');
    if (H.why)
      return L.put(
        `<h1>Uncommitted changes</h1><p class="lead">${esc(H.why)}</p><p><button data-here="look">Check now</button></p>`
      );
    if (!H.first.root || moving)
      return L.put(
        `<h1>Uncommitted changes</h1><p class="lead">See how your app looks with your latest changes, before you commit them. Where is ${esc(L.data.repo)} on this computer?</p>${form()}`
      );
    const f = one();
    return f ? drawOne(f) : drawAll();
  }

  /* ---- Several folders ---- */
  /* The page that says most about a folder: one with a change, and on a computer rather than on a phone. */
  function best(looks) {
    const order = looks
      .map((l, i) => i)
      .filter(i => looks[i]?.picture)
      .sort((a, b) => (views()[a].screen === 'phone') - (views()[b].screen === 'phone') || a - b);
    return order.find(i => looks[i].changes.length) ?? order.find(i => looks[i].differs >= 0.002) ?? order[0] ?? -1;
  }
  const paper = (i, high, src, rest, alt) => {
    const V = views()[i];
    return `<div class="paper" style="--p:${V.width / high};--f:${(V.height / high) * 100}%"><img src="${src}" alt="${alt}">${rest ? `<img class="rest" loading="lazy" src="${rest}" alt="">` : ''}</div>`;
  };
  const tile = (i, title, picture, below) => {
    const V = views()[Math.max(i, 0)];
    return `<article data-w="${i}"${V.screen === 'phone' ? ' class="slim"' : ''}><h2>${title}</h2><div class="pic" style="--r:${V.width / V.height}">${picture}</div>${below}</article>`;
  };
  function folder(f) {
    const t = f.idea,
      i = t ? best(t.looks) : -1,
      look = t?.looks[i],
      clash = t?.state === 'clash',
      changes = clash ? [] : all(f),
      wrong = [
        f.problem,
        t?.state === 'failed' && `The app doesn’t open. ${t.broken ?? ''}`,
        clash && `GitHub has newer changes. ${t.why}`,
        ...torn(f).map(o => `Removes a required element: ${o.text}`),
        ...(t?.lost ?? []).map(o => `A page couldn’t be opened: ${o.why}`),
        ...broken(f).map(o => o.text)
      ].filter(Boolean),
      where = i > 0 ? name(i) : '',
      ask = H.slow && f.stale && !H.busy,
      wait = !f.stale
        ? ''
        : !H.slow || f.busy
          ? 'Taking a screenshot…'
          : look
            ? 'You saved more changes since this screenshot.'
            : `${files(f)}.`,
      take = ask ? `${again(f)}Take screenshot</button>` : '';
    return tile(
      i,
      `<button class="link" data-folder="${esc(f.root)}">${esc(f.name)}</button>${where ? ` <span class="mute">${esc(where)}</span>` : ''}`,
      look
        ? paper(
            i,
            look.tall ?? views()[i].height,
            `/shots/${i}/${t.shown}.png`,
            look.tall && `/shots/${i}/${t.shown}.rest.png`,
            `The app with the changes in ${esc(f.name)}`
          )
        : `<p${take ? '' : ' class="mute"'}>${take || (f.stale ? '' : 'No screenshot')}</p>`,
      `<ul>${changes
        .slice(0, 5)
        .map(
          c =>
            `<li class="is-${c.type}${c.loud ? ' loud' : ''}"><b>${LABEL[c.type]}</b><span>${esc(c.text)}</span></li>`
        )
        .join('')}${changes.length > 5 ? `<li><b></b><span>And ${changes.length - 5} more</span></li>` : ''}${wrong
        .slice(0, 3)
        .map(w => `<li class="bad"><span>${esc(w)}</span></li>`)
        .join('')}</ul>${wait ? `<p class="mute">${wait}</p>` : ''}${look && take ? `<p>${take}</p>` : ''}`
    );
  }
  /* Folders that look like GitHub still have work in them. */
  const rest = () =>
    [
      alike().length &&
        `No visible changes in ${alike()
          .map(f => esc(f.name))
          .join(', ')}.`,
      H.more && `${count(H.more, 'older folder isn’t', 'older folders aren’t')} shown.`
    ]
      .filter(Boolean)
      .map(t => `<p class="mute here">${t}</p>`)
      .join('');
  function drawAll() {
    const some = seen(),
      i = best(L.last.looks.map(l => l && { ...l, changes: [], differs: 0 }));
    L.put(
      `<h1>${count(some.length, 'folder', 'folders')} with changes</h1><p class="lead">${H.slow ? 'Each one next to the latest version on GitHub. Your app needs a build, so a screenshot is only taken when you ask.' : 'Each one next to the latest version on GitHub. They update when you or your agents save files.'}</p>
    <div class="twice every">${tile(i, 'On GitHub', i < 0 ? '' : paper(i, L.tall(L.last, i), L.shot(L.last, i), L.rest(L.last, i), 'The version on GitHub'), `<p class="mute">${esc(L.last.title)}</p>`)}${some.map(folder).join('')}</div>${rest()}`,
      () => {
        const found = document.querySelectorAll('#room .every article');
        some.forEach((f, n) => {
          const el = found[n + 1],
            i = +el.dataset.w;
          if (i >= 0) begin([el.querySelector('.pic')], f.idea.looks[i], views()[i]);
        });
      }
    );
  }

  /* ---- One folder ---- */
  function drawOne(f) {
    const t = f.idea,
      back =
        chosen && seen().length > 1
          ? '<p class="back"><button class="link mute" data-here="all">All folders</button></p>'
          : '',
      place = `<p class="mute here">${esc(f.root)}${f.branch ? `, branch ${esc(f.branch)}` : ''} <button class="link mute" data-here="move">Change folder</button></p>`,
      check = `${again(f)}Check now</button>`;
    if (f.problem)
      return L.put(`${back}<h1>Uncommitted changes</h1><p class="lead">${esc(f.problem)}</p>${place}<p>${check}</p>`);
    if (!t)
      return L.put(
        f.stale || f.busy
          ? `${back}<h1>${f.busy || !H.slow ? 'Taking a screenshot…' : 'Uncommitted changes'}</h1><p class="lead">${files(f)}.${H.slow && !f.busy ? ' Your app needs a build, so it’s only checked when you ask.' : ''}</p>${place}${f.busy ? '' : `<p>${check}</p>`}`
          : `${back}<h1>Nothing to commit</h1><p class="lead">Your folder is the same as the latest version on GitHub. When you save a file, the difference shows up here.</p>${place}${rest()}`
      );
    const list = all(f),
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
          ? esc(t.broken ?? t.why)
          : t.state === 'clash'
            ? `${esc(t.why)} This is your folder without them. Pull the latest version first.`
            : `${files(f)}.`,
      shown = t.looks
        .map((l, i) => [l, i])
        .filter(([l]) => l?.picture && (t.state === 'clash' || l.changes.length || l.differs >= 0.002));
    const known = new Set(),
      open = t.looks.find(l => l?.open)?.open,
      acts = [
        (list.length || broken(f).length || t.state === 'failed') &&
          `<button data-here="copy" data-root="${esc(f.root)}">Copy prompt</button>`,
        open && `<a class="btn" target="_blank" rel="noopener" href="${esc(open)}">Open</a>`,
        H.slow && check,
        H.slow && f.stale && !f.busy && '<span class="mute">You saved more changes since this screenshot.</span>'
      ].filter(Boolean);
    L.put(
      `${back}<h1>${f.busy ? 'Taking a screenshot…' : title}</h1><p class="lead">${lead}</p>${place}${acts.length ? `<p class="acts">${acts.join('')}</p>` : ''}
    ${torn(f)
      .map(
        o =>
          `<p class="bad">Removes a required element: ${esc(o.text)}. ${esc(o.why[0].toUpperCase() + o.why.slice(1))}.</p>`
      )
      .join(
        ''
      )}${t.lost.map(o => `<p class="bad">${esc(name(o.view) || 'The page')} couldn’t be opened: ${esc(o.why)}</p>`).join('')}
    ${shown.map(([l, i]) => card(f, l, i, known)).join('')}${chosen ? '' : rest()}`,
      () => {
        /* Both begin where the first change is, and scroll together. */
        for (const el of document.querySelectorAll('#room .twice')) {
          const i = +el.dataset.w,
            pics = [...el.querySelectorAll('.pic')];
          begin(pics, t.looks[i], views()[i]);
          for (const pic of pics)
            pic.addEventListener(
              'scroll',
              () => {
                for (const o of pics) if (Math.abs(o.scrollTop - pic.scrollTop) > 1) o.scrollTop = pic.scrollTop;
              },
              { passive: true }
            );
        }
      }
    );
  }
  /* What an agent needs to know. It has the code, so it only has to hear what a person would see. */
  function prompt(f) {
    const t = f.idea,
      lines = [
        ...all(f).map(c => `- ${LABEL[c.type]}: ${c.text}`),
        ...broken(f).map(o => `- New problem: ${o.text}`),
        ...torn(f).map(o => `- Removes a required element: ${o.text}`)
      ];
    return t.state === 'failed'
      ? `The app doesn’t open with the uncommitted changes in this repo: ${t.broken ?? t.why}\n\nFind the cause and fix it.`
      : `The uncommitted changes in this repo do this to the app, compared with the latest version on GitHub:\n\n${[...new Set(lines)].join('\n')}\n\nKeep what I asked for. If something was removed or broken by accident, put it back.`;
  }
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-here], [data-folder]');
    if (!b) return;
    const { here, folder, root } = b.dataset;
    if (folder || here === 'all') {
      const before = chosen;
      chosen = folder ?? null;
      L.redraw();
      if (folder) scrollTo(0, 0);
      return document
        .querySelector(folder ? '#room [data-here=all]' : `#room [data-folder="${CSS.escape(before)}"]`)
        ?.focus({ preventScroll: !!folder });
    }
    if (here === 'look') return ask(`?again=${encodeURIComponent(root ?? '')}`);
    if (here === 'move') {
      moving = true;
      L.redraw();
      $('hfolder').value = H.first.root ?? '';
      return $('hfolder').focus();
    }
    await navigator.clipboard.writeText(prompt([H.first, ...H.folders].find(f => f.root === root))).then(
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
    H = chosen = null;
    L.redraw();
    void ask();
  });
  L.room({
    name: 'here',
    title: 'Uncommitted',
    after: 'history',
    plain: true,
    has: D => D.here,
    count: () => {
      const some = seen();
      return some.length > 1 ? some.length : unseen(some[0]) ? '!' : all(some[0]).length;
    },
    loud: () => seen().some(bad),
    load: () => void ask('?news').then(() => !H.slow && H.folders.some(f => f.stale) && ask()),
    enter: () => void ask(quick()),
    draw
  });
}
