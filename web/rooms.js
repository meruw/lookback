/* The rooms next to the history, only in the local app: Check-up says what is wrong and since when,
   Try-outs shows the app as it would look with each branch, and Wishes turns "make this bigger" into
   an issue. The history lends its tools through window.lookback. */
{
  const L = window.lookback,
    { $, esc, count, day } = L,
    LABEL = { gone: 'Gone', new: 'New', changed: 'Changed' };
  document.querySelector('main').insertAdjacentHTML('afterend', '<section id="room" hidden></section>');
  $('also').insertAdjacentHTML('beforebegin', '<ul id="chk" hidden></ul>');
  document.body.insertAdjacentHTML(
    'beforeend',
    `<dialog id="keep" aria-labelledby="keept"><h2 id="keept"></h2><p id="keepn"></p><p class="warn" id="keepv" hidden></p><p class="warn" id="keepd">This also changes the database setup. Files change, saved data does not, so check with whoever takes care of the data first.</p><p>Your app of now and this change are put together. It becomes a new version on GitHub, and you can take it back.</p><p class="mute">If the project publishes itself from GitHub, visitors will see it in a few minutes.</p><form method="dialog"><button value="no" autofocus>Cancel</button><button value="yes" class="main">Keep it</button></form></dialog>
<dialog id="wish" aria-labelledby="wisht"><h2 id="wisht">Ask for a change</h2><form method="dialog"><div class="in"><div><div id="wpic"><div class="paper"><img id="wimg" alt=""><img id="wrest" class="rest" alt=""><svg id="wsvg" aria-hidden="true"></svg></div></div><p class="mute" id="wwhat" role="status"></p></div><div><label for="wtext">What should be different?</label><textarea id="wtext" maxlength="2000" placeholder="Make this button bigger, so that people see it first."></textarea><p class="mute" id="wnote"></p></div></div><div class="end"><button value="no" formnovalidate>Cancel</button><button type="button" data-wish="copy">Copy for my agent</button><button type="button" class="main" data-wish="github">Save on GitHub</button></div></form></dialog>
<dialog id="again" aria-labelledby="againt"><h2 id="againt">What is still not right?</h2><form method="dialog" style="display:block;margin:0"><textarea id="atext" aria-labelledby="againt" maxlength="2000" style="display:block;width:100%;min-height:110px;padding:10px 12px;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:var(--ink);font:inherit"></textarea><p class="mute" style="margin:8px 0 0">The issue opens again on GitHub, with this as a comment.</p><div style="display:flex;justify-content:flex-end;gap:8px;margin-top:18px"><button value="no">Cancel</button><button value="yes" class="main">Open it again</button></div></form></dialog>`
  );

  let room = 'history',
    troubles = null,
    tries = null,
    wishes = null,
    key = '';
  const vs = () => L.data.versions,
    wrong = () => (troubles ?? []).filter(t => t.until === null);
  const get = url =>
    fetch(url, { headers: { 'x-lookback-key': L.data.key } })
      .then(r => r.json())
      .catch(() => ({ why: 'Lookback did not answer.' }));
  const off = () =>
    L.data.yours === false
      ? 'This is not your project, so you can only look.'
      : L.data.home
        ? 'Changes are off. Allow them in the settings of this project.'
        : 'Changes are off. Start Lookback with --restore to allow them.';

  /* ---- Moving between rooms ---- */
  /* Rooms that live in files of their own: name, title, whether this project has it, a number to show,
   what to do when somebody comes in, and how to draw it. */
  const more = [];
  function nav() {
    const D = L.data,
      own = r => more.filter(m => m.after === r && m.has(D)).map(m => [m.name, m.title]),
      all = [
        ['history', 'History'],
        ...own('history'),
        ['checkup', 'Check-up'],
        ...own('checkup'),
        ...(D.tryouts ? [['tryouts', 'Try-outs']] : []),
        ...(D.wishes ? [['wishes', 'Wishes']] : []),
        ...own('wishes'),
        ...own('news')
      ];
    const torn = L.promises?.broken() ?? 0,
      loud = torn > 0 || wrong().some(t => t.loud),
      n = {
        checkup: torn + gather(wrong()).reduce((n, t) => n + t.parts.length, 0),
        tryouts: tries?.ideas.length,
        wishes: wishes?.filter(w => w.state === 'open').length,
        ...Object.fromEntries(more.map(m => [m.name, m.count?.()]))
      };
    const html = all
      .map(
        ([id, name]) =>
          `<button data-room="${id}" aria-current="${id === (more.find(m => m.name === room)?.under ?? room)}">${name}${n[id] ? `<i class="${(id === 'checkup' && loud) || more.find(m => m.name === id)?.loud?.() ? 'loud' : ''}">${n[id]}</i>` : ''}</button>`
      )
      .join('');
    $('rooms').hidden = !D.ready || !vs().length;
    if ($('rooms').dataset.is !== html) {
      $('rooms').dataset.is = html;
      $('rooms').innerHTML = html;
    }
    if (D.home && !$('brand').firstElementChild) {
      const at = D.home;
      $('brand').innerHTML = `<a href="${at}" title="All your projects">Lookback</a>`;
      $('reel').insertAdjacentHTML(
        'beforebegin',
        `<a href="${at}#settings=${encodeURIComponent(D.repo)}">Settings of this project</a>`
      );
    }
    // Without a start page, the way to build is an option of the command, and that is what it says.
    if (D.home && D.ready && !vs().length && /--build/.test(D.failed[0]?.why ?? '')) {
      $('wait').firstElementChild.textContent = 'This app has to be built first';
      $('why').innerHTML =
        `That runs its code on this computer, so do it only if you trust the project.</p><p><a class="btn main" href="${D.home}#settings=${encodeURIComponent(D.repo)}&build">Build it here</a>`;
    }
  }
  function enter(name) {
    room = name;
    $('room').dataset.is = '';
    document.querySelector('main').hidden = name !== 'history';
    $('room').hidden = name === 'history';
    /* The map shows every screen as it is, not one that somebody chose. */
    $('views').classList.toggle(
      'off',
      more.some(m => m.name === name && m.plain)
    );
    if (name === 'tryouts') ask();
    if (name === 'wishes') read();
    more.find(m => m.name === name)?.enter?.();
    nav();
    show();
    $('rooms').querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }
  const show = () => {
    if (room === 'checkup') checkup();
    else if (room === 'tryouts') tryouts();
    else if (room === 'wishes') wishlist();
    else more.find(m => m.name === room)?.draw();
  };
  /* Writes a room only when something in it changed, so that nothing jumps while people read. Whoever was
   on a button or in a field stays there. */
  function put(html, then) {
    if ($('room').dataset.is === html) return;
    const on = $('room').contains(document.activeElement) ? document.activeElement : null,
      name =
        on &&
        (on.id
          ? `#${CSS.escape(on.id)}`
          : [...on.attributes]
              .filter(a => a.name.startsWith('data-'))
              .map(a => `[${a.name}="${CSS.escape(a.value)}"]`)
              .join('')),
      at = on && 'selectionStart' in on ? [on.selectionStart, on.selectionEnd] : null;
    $('room').dataset.is = html;
    $('room').innerHTML = html;
    const same = name && $('room').querySelector(name);
    if (same) {
      same.focus({ preventScroll: true });
      if (at?.[0] != null)
        try {
          same.setSelectionRange(...at);
        } catch {
          /* Not every field has letters to mark. */
        }
    }
    then?.();
  }

  /* The picture below the first screen, when this version has one. A commit that is no version of its own
   looks like the version it belongs to. */
  const below = (sha, view, high) => (high ? `/shots/${view}/${sha}.rest.png` : null);
  /* A piece of a picture with what is around it, and a ring around the thing. `end` is how far down the
   pictures of that page go. */
  async function piece(canvas, sha, view, box, end, high = 118, wide = 230, least = 260) {
    const V = L.data.views[view],
      all = Math.max(end ?? 0, V.height),
      [x, y, w, h] = box,
      W = Math.min(V.width, Math.max(w + 60, least)),
      H = Math.min(all, Math.max(Math.min(h, V.height) + 40, (W * high) / wide)),
      clamp = (n, most) => Math.max(0, Math.min(n, most));
    const X = clamp(x + w / 2 - W / 2, V.width - W),
      Y = clamp(y + Math.min(h, V.height) / 2 - H / 2, all - H),
      s = Math.min(2, devicePixelRatio) * Math.min(wide / W, high / H),
      off = new OffscreenCanvas(Math.max(1, W * s), Math.max(1, H * s)),
      c = off.getContext('2d');
    if (
      !(await L.paint(c, `/shots/${view}/${sha}.png`, below(sha, view, all > V.height), V, [X, Y, W, H], W * s)) ||
      !canvas.isConnected
    )
      return;
    c.scale(s, s);
    c.translate(-X, -Y);
    c.strokeStyle = '#e0301a';
    c.lineWidth = Math.max(3, 3 / s);
    c.beginPath();
    c.roundRect(x - 6, y - 6, w + 12, h + 12, 10);
    c.stroke();
    canvas.width = off.width;
    canvas.height = off.height;
    canvas.style.width = Math.min(wide, (W * high) / H) + 'px';
    canvas.getContext('2d').drawImage(off, 0, 0);
  }
  const endOf = (version, view) => vs()[version]?.looks[view]?.tall ?? L.data.views[view].height,
    seen = (box, view, version) => box && box[1] + box[3] / 2 < endOf(version, view);

  /* ---- Check-up ---- */
  async function examine() {
    const D = L.data,
      all = await Promise.all(
        D.views.map((_, i) =>
          fetch(`/api/checkup?view=${i}`)
            .then(r => r.json())
            .catch(() => [])
        )
      );
    troubles = all.flatMap((list, view) => list.map(t => ({ ...t, view })));
  }
  /* Many problems of one kind that began together are one problem for a person, and so is one that
   shows on a computer and on a phone. */
  function gather(list) {
    const groups = new Map(),
      one = new Map(),
      when = t => `${t.began.sha} ${t.ended?.sha ?? ''}`;
    /* In another language a link has another name, but it leads to the same place. */
    const twin = t => {
      const { of } = L.data.views[t.view];
      return of !== undefined && t.note
        ? [...one.values()].find(
            o =>
              o.kind === t.kind &&
              o.note === t.note &&
              when(o) === when(t) &&
              o.views.includes(of) &&
              !o.views.includes(t.view)
          )
        : null;
    };
    for (const t of list) {
      const k = `${t.text} ${when(t)}`,
        o = one.get(k) ?? twin(t);
      if (o) o.views.push(t.view);
      else one.set(k, { ...t, views: [t.view] });
    }
    for (const t of one.values()) {
      const k = `${t.views} ${t.kind} ${when(t)}`;
      groups.set(k, [...(groups.get(k) ?? []), t]);
    }
    const MANY = {
      hard: 'texts are hard to read',
      link: 'links lead to pages that do not exist',
      anchor: 'links lead to parts of the page that do not exist',
      picture: 'pictures do not load',
      cut: 'things are cut off at the edge of the screen',
      tiny: 'buttons are too small for a finger',
      mute: 'buttons have no name, so people who listen to the page cannot know what they do',
      file: 'files of the app are missing',
      heavy: 'pictures are so heavy that they take long on a phone',
      error: 'errors are reported by the page',
      same: 'texts are not translated',
      dead: 'buttons do nothing when people press them',
      nowhere: 'links lead nowhere'
    };
    return [...groups.values()]
      .flatMap(g =>
        g.length > 3 && MANY[g[0].kind]
          ? [{ ...g[0], text: `${g.length} ${MANY[g[0].kind]}`, parts: g }]
          : g.map(t => ({ ...t, parts: [t] }))
      )
      .sort((a, b) => b.loud - a.loud || new Date(b.began.date) - new Date(a.began.date));
  }
  /* "Home, on a computer and on a phone". Said only when there is more than one view. */
  function places(views) {
    const all = L.data.views,
      names = [...new Set(views.map(i => all[i].name))],
      many = new Set(all.map(v => v.name)).size > 1,
      screens = new Set(all.map(v => v.screen)).size > 1;
    return names
      .map(n =>
        [
          many && n,
          screens &&
            views
              .filter(i => all[i].name === n)
              .map(i => `on a ${all[i].screen}`)
              .join(' and ')
        ]
          .filter(Boolean)
          .join(', ')
      )
      .filter(Boolean)
      .join('; ');
  }
  function since(t) {
    const v = vs()[t.since],
      from = t.since === 0 && t.began.sha === v.sha,
      at = places(t.views),
      text = [
        at,
        from
          ? 'like this from the start'
          : `since ${day(t.began)}, with “${t.began.title}”${t.began.sha === v.sha ? '' : ', a commit too small to be a version of its own'}`,
        t.ended && `right again since ${day(t.ended)}, with “${t.ended.title}”`
      ]
        .filter(Boolean)
        .join('. ')
        .replace(/(^|\. )(\w)/g, (_, dot, c) => dot + c.toUpperCase());
    return `${text}.`;
  }
  function checkup() {
    if (!troubles) return put('<h1>Check-up</h1><p class="lead">Looking at every version…</p>');
    const now = gather(wrong()),
      sum = now.reduce((n, t) => n + t.parts.length, 0),
      old = gather(troubles.filter(t => t.until !== null)),
      row = (t, n, list) =>
        `<li class="${t.loud ? 'loud' : ''}"><div class="see">${t.parts.flatMap(p => p.boxes.slice(-1)).some(([v, b]) => seen(b, t.view, v)) ? `<canvas data-of="${list} ${n}"></canvas>` : t.parts.some(p => p.boxes.at(-1)[1]) ? 'Further down the page' : 'The whole page'}</div><div><b>${esc(t.text)}</b><p>${esc(since(t))}</p>${t.parts.length > 1 ? `<details><summary class="mute">Which ones</summary><p>${t.parts.map(p => esc(p.text)).join('<br>')}</p></details>` : ''}</div><div class="do"><button data-began="${list} ${n}">See where it began</button>${list === 'now' && L.data.wishes ? `<button data-fix="${n}">Ask for a fix</button>` : ''}</div></li>`;
    const lists = (checkup.lists = { now, old });
    const torn = L.promises?.broken() ?? 0;
    put(
      `<h1>${now.length || torn ? `${count(sum + torn, 'thing is', 'things are')} not right today` : 'Everything Lookback can check is fine'}</h1><p class="lead">${now.length ? 'The app opens, but people will run into this. Lookback found when each one began.' : torn ? 'Something that you wanted to stay is not there. Everything else that Lookback can check is fine.' : 'Pictures load, links lead somewhere, and words can be read.'} It checks ${L.data.views.length > 1 ? 'the pages it follows' : 'the page it follows'}, not the whole app.</p>${L.promises?.html() ?? ''}${L.promises && now.length ? '<h2>What people run into</h2>' : ''}
    ${now.length ? `<ul class="rows">${now.map((t, n) => row(t, n, 'now')).join('')}</ul>` : ''}
    ${old.length ? `<details><summary>${count(old.length, 'problem that is', 'problems that are')} solved</summary><ul class="rows">${old.map((t, n) => row(t, n, 'old')).join('')}</ul></details>` : ''}${L.broke?.html() ?? ''}${L.heavy?.html() ?? ''}`,
      () => {
        L.heavy?.ready();
        L.promises?.ready();
        for (const c of document.querySelectorAll('#room canvas[data-of]')) {
          const [list, n] = c.dataset.of.split(' '),
            t = lists[list][n],
            [v, box, sha] = t.parts.map(p => p.boxes.at(-1)).find(([v, b]) => seen(b, t.view, v));
          void piece(c, sha, t.view, box, endOf(v, t.view));
        }
      }
    );
  }
  /* Words of the app and of commits, on their way into an issue. They must not call anybody or become a
   link there. What splits them is invisible, so the person reads the same. */
  const quiet = s =>
    s
      .replace(/[@#&\]!<`]/g, c => c + '\u200b')
      .replace(/:\/\//g, ':\u200b//')
      .replace(/\bwww\./gi, w => w.slice(0, 3) + '\u200b.');
  /* In the history, every version says what began to be wrong with it, and what ended. */
  function inHistory() {
    const i = vs().indexOf(L.shown),
      here = gather((troubles ?? []).filter(t => t.view === L.view && (t.since === i || t.until === i))),
      html =
        $('tip').textContent && !$('chg').hidden
          ? here
              .map(
                t =>
                  `<li class="${t.until === i ? '' : t.loud ? 'loud' : ''}"><b>${t.until === i ? 'Right' : 'Wrong'}</b><span>${esc(t.until === i ? `No longer: ${t.text}` : t.text)}</span></li>`
              )
              .join('')
          : '';
    $('chk').hidden = !html;
    if ($('chk').dataset.is !== html) {
      $('chk').dataset.is = html;
      $('chk').innerHTML = html;
    }
  }

  /* Two pictures of the same page, one over the other. A slider takes the upper one away. `rings` are places
   on the upper one. */
  function pair(base, top, V, label, rings = []) {
    const high = Math.max(base.tall ?? V.height, top.tall ?? V.height),
      img = (o, alt) =>
        `<img src="${o.src}" alt="${esc(alt)}">${o.rest ? `<img class="rest" loading="lazy" src="${o.rest}" alt="">` : ''}`;
    return `<div class="paper" style="--p:${V.width / high};--f:${(V.height / high) * 100}%">${img(base, '')}<i class="top">${img(top, top.alt)}${rings.length ? `<svg viewBox="0 0 ${V.width} ${high}" aria-hidden="true">${rings.map(b => L.ring(b)).join('')}</svg>` : ''}</i><div class="hand"><input type="range" min="0" max="100" value="0" aria-label="${label}"><i class="cut"></i></div></div>`;
  }

  /* ---- Try-outs ---- */
  let asking = false;
  /* Where the pictures of a try-out were put on GitHub. */
  const posted = new Map();
  let posting = false;
  async function post(t) {
    if (posting) return;
    posting = true;
    show();
    L.say('Putting the pictures on the pull request…', false, true);
    const got = await L.post('/api/restore', { post: t.shown, head: tries.head });
    posting = false;
    show();
    if (got.why) return L.say(got.why);
    posted.set(t.shown, got.url ?? null);
    show();
    L.say(
      got.url
        ? 'Everybody who opens the pull request sees the pictures now.'
        : 'Nothing you can see changes, so nothing was written.'
    );
  }
  async function ask(again) {
    if (asking) return;
    asking = true;
    try {
      for (let first = again; room === 'tryouts'; first = false) {
        const got = await get(`/api/tryouts${first ? '?again=1' : ''}`);
        if (got.why) {
          tries = { ideas: [], read: true, problem: got.why };
          nav();
          show();
          break;
        }
        tries = got;
        nav();
        show();
        if (!got.busy) break;
        await new Promise(done => setTimeout(done, 900));
      }
    } finally {
      asking = false;
    }
  }
  function tryouts() {
    const D = L.data,
      V = D.views[L.view],
      tall = V.screen === 'phone',
      lead =
        'Work that is not in your app yet. Each picture shows your app of today with that change in it. Drag over a picture to compare.';
    if (!tries?.read)
      return put(
        `<h1>Try-outs</h1><p class="lead">${tries?.problem ? esc(tries.problem) : 'Looking for branches and pull requests…'}</p>`
      );
    const card = (t, n) => {
      const l = t.looks[L.view],
        shown = !!l?.picture,
        late = !t.made,
        list = late ? [] : (l?.changes ?? []),
        others = late ? [] : L.elsewhere(t.looks),
        from = [
          t.pull ? `Pull request #${t.pull}` : `Branch ${t.branch}`,
          count(t.commits, 'commit', 'commits'),
          day(t),
          t.author
        ].join(', ');
      return `<article class="card${t.state === 'waiting' ? ' busy' : ''}" data-n="${n}"><div class="pic">${shown ? pair({ src: L.shot(L.last), rest: L.rest(L.last), tall: L.tall(L.last) }, { src: `/shots/${L.view}/${t.shown}.png`, rest: l.tall ? `/shots/${L.view}/${t.shown}.rest.png` : null, tall: l.tall, alt: `The app with “${t.title}”` }, V, 'Slide to see the app of now') : `<p class="none">${t.state === 'waiting' ? 'Taking its picture' : t.state === 'ready' ? 'It does not have this page.' : t.state === 'clash' ? 'It cannot be shown.' : esc(t.why ?? '')}</p>`}</div>
      <h3>${esc(t.title)}</h3><p class="mute">${esc(from)}</p>${t.state === 'clash' ? `<p>${shown ? 'This is how it looks without your newest changes. ' : ''}${esc(t.why)} Ask whoever made it to bring it up to date.</p>` : ''}
      ${
        list.length
          ? `<ul>${list
              .slice(0, 5)
              .map(c => `<li class="${c.loud ? 'loud' : ''}"><b>${LABEL[c.type]}</b><span>${esc(c.text)}</span></li>`)
              .join('')}${list.length > 5 ? `<li><b></b><span>And ${list.length - 5} more</span></li>` : ''}</ul>`
          : ''
      }
      ${others.length ? `<p class="mute">Also different ${others.map(i => `<button class="link" data-view="${i}">${esc(places([i]))}</button>`).join(', ')}</p>` : ''}
      ${(t.lost ?? []).map(o => `<p class="bad">${esc(places([o.view]) || 'This page')} could not be shown with it: ${esc(o.why)}</p>`).join('')}${(
        t.vows ?? []
      )
        .filter(o => /breaks|repairs/.test(o.does))
        .map(o =>
          o.does === 'breaks'
            ? `<p class="bad">This must stay: ${esc(o.text)}. With this, ${esc(o.why)}.</p>`
            : `<p class="mute">Back again, as promised: ${esc(o.text)}</p>`
        )
        .join('')}${(t.verdict ?? [])
        .filter(o => o.view === L.view)
        .map(
          o =>
            `<p class="${o.fixed ? 'mute' : o.loud ? 'bad' : ''}">${o.fixed ? 'Solved' : 'Not right with it'}: ${esc(o.text)}</p>`
        )
        .join('')}
      ${/ready|same|clash/.test(t.state) && (t.made || l?.open) ? `<div class="do">${D.restores && t.made ? '<button class="main" data-keep>Keep this one</button>' : ''}${l?.open ? `<a class="btn" target="_blank" rel="noopener" href="${esc(l.open)}">Open it</a>` : ''}</div>` : ''}${D.restores && D.posts && t.pull && t.state !== 'waiting' ? (posted.has(t.shown) ? `<p class="mute">${posted.get(t.shown) ? `These pictures are <a target="_blank" rel="noopener" href="${esc(posted.get(t.shown))}">on the pull request</a>.` : 'Nothing you can see changes, so there was nothing to say there.'}</p>` : /--build\b/.test(t.broken ?? '') ? '' : `<button class="link" data-post${posting ? ' disabled' : ''}>${t.looks.length ? 'Put these pictures on the pull request' : 'Say this on the pull request'}</button>`) : ''}</article>`;
    };
    const notes = [
      tries.strangers &&
        `${count(tries.strangers, 'pull request comes', 'pull requests come')} from other people's copies of the project. Lookback does not run their code here, so look at them on GitHub.`,
      tries.more && `${count(tries.more, 'older branch is', 'older branches are')} not shown.`,
      tries.ideas.length && !D.restores && off()
    ].filter(Boolean);
    put(
      `<h1>${tries.ideas.length ? `${count(tries.ideas.length, 'try-out', 'try-outs')} to choose from` : 'No try-outs now'}</h1><p class="lead">${tries.problem ? esc(tries.problem) : tries.ideas.length ? lead : 'When you or an agent work on a branch, it shows up here with a picture of how your app would look. Ask your agent to try two or three ways, each on its own branch.'}</p>
    ${tries.ideas.length ? `<div class="cards${tall ? ' tall' : ''}" style="--r:${V.width / V.height}"><article class="card now"><div class="pic"><div class="paper" style="--p:${V.width / L.tall(L.last)};--f:${(V.height / L.tall(L.last)) * 100}%"><img src="${L.shot(L.last)}" alt="The app now">${L.rest(L.last) ? `<img class="rest" loading="lazy" src="${L.rest(L.last)}" alt="">` : ''}</div></div><h3>Now</h3><p class="mute">${esc(L.last.title)}, ${day(L.last)}</p></article>${tries.ideas.map(card).join('')}</div>` : ''}
    ${notes.map(n => `<p class="mute" style="margin-top:22px">${esc(n)}</p>`).join('')}<p style="margin-top:22px"><button data-look${tries.busy ? ' disabled' : ''}>Look again</button></p>`,
      () => {
        /* What changes further down is shown at once. */
        for (const el of document.querySelectorAll('.card[data-n] .pic')) {
          const list = (tries.ideas[el.parentNode.dataset.n].looks[L.view]?.changes ?? []).flatMap(c =>
              L.spots(c, 1e6)
            ),
            first = Math.min(...list.map(b => b[1]));
          if (list.length && first >= V.height) el.scrollTop = ((first - V.height * 0.25) / V.width) * el.clientWidth;
        }
      }
    );
  }
  function keep(t) {
    const head = tries.head;
    $('keept').textContent = `Keep “${t.title}”?`;
    $('keepn').textContent = `${count(t.files, 'file changes', 'files change')} in ${L.data.repo}.`;
    $('keepd').hidden = !t.database;
    const torn = (t.vows ?? []).filter(o => o.does === 'breaks');
    $('keepv').hidden = !torn.length;
    $('keepv').textContent = torn.length
      ? `You said that this must stay: ${torn.map(o => `${o.text}. With this, ${o.why}`).join('. ')}.`
      : '';
    $('keep').returnValue = 'no';
    $('keep').showModal();
    $('keep').onclose = async () => {
      if ($('keep').returnValue !== 'yes') return;
      enter('history');
      L.say('Adding it to your app…', false, true);
      await L.change({ keep: t.made, head }, `“${t.title}” is part of your app now.`);
      tries = null;
      nav();
    };
  }

  /* ---- Wishes ---- */
  async function read() {
    const got = await get('/api/wishes');
    wishes = got.wishes ?? wishes ?? [];
    read.problem = got.why ?? null;
    nav();
    show();
    // Where the thing is by now. A button that moved is still the same button.
    for (const w of wishes)
      if (w.state === 'done' && w.box && w.view !== null && w.seen !== null && !w.now) {
        const things = await fetch(`/api/things?view=${w.view}`)
            .then(r => r.json())
            .catch(() => []),
          t = things.find(t => t.seen.some(s => s[0] === w.seen && w.box.every((n, i) => n === s[i + 1])));
        w.now = t?.seen.find(s => s[0] === vs().length - 1)?.slice(1, 5) ?? w.box;
      }
    $('room').dataset.is = '';
    show();
  }
  function wishlist() {
    if (!wishes) return put('<h1>Wishes</h1><p class="lead">Reading the issues…</p>');
    const open = wishes.filter(w => w.state === 'open'),
      rest = wishes.filter(w => w.state !== 'open');
    const row = w => {
      const can = w.view !== null && w.seen !== null && vs()[w.seen].looks[w.view]?.picture,
        two = can && w.state === 'done' && L.last.looks[w.view]?.picture,
        state =
          w.state === 'done'
            ? `Done${w.done !== null ? ` with “${vs()[w.done].title}”` : ''}`
            : w.state === 'dropped'
              ? 'Not planned'
              : w.mentioned !== null
                ? `Being worked on: “${vs()[w.mentioned].title}”`
                : 'Waiting';
      return `<li class="${two ? 'wide' : ''}"><div class="see${two ? ' two' : ''}">${two ? `<div><canvas data-w="${w.number}"></canvas><span>Then</span></div><div><canvas data-w="${w.number}" data-now></canvas><span>Now</span></div>` : can ? `<canvas data-w="${w.number}"></canvas>` : 'No picture'}</div><div><b>${esc(w.text.length > 220 ? w.text.slice(0, 219) + '…' : w.text)}</b><p>${esc([w.what, w.where, day(w)].filter(Boolean).join(', '))}</p><p>${esc(state)}</p></div><div class="do"><a class="btn" target="_blank" rel="noopener" href="${esc(w.url)}">Issue #${w.number}</a>${w.state === 'done' && L.data.restores ? `<button data-again="${w.number}">Not right yet</button>` : ''}</div></li>`;
    };
    put(
      `<h1>${open.length ? `${count(open.length, 'wish', 'wishes')} open` : 'No open wishes'}</h1><p class="lead">${read.problem ? esc(read.problem) : `Point at something in your app and say what should be different. ${L.data.restores ? 'It becomes an issue on GitHub with a picture, ready for a person or an agent.' : 'Copy it for your agent, with a picture of what you mean.'} When it is done, you see it here, before and after.`}</p><p><button class="main" data-new>New wish</button></p>
    ${open.length ? `<h2>Open</h2><ul class="rows">${open.map(row).join('')}</ul>` : ''}${rest.length ? `<h2>Closed</h2><ul class="rows">${rest.map(row).join('')}</ul>` : ''}`,
      () => {
        for (const c of document.querySelectorAll('#room canvas[data-w]')) {
          const w = wishes.find(w => w.number === +c.dataset.w),
            V = L.data.views[w.view],
            two = !!c.closest('.two'),
            now = c.hasAttribute('data-now');
          void piece(
            c,
            (now ? L.last : vs()[w.seen]).sha,
            w.view,
            (now ? (w.now ?? w.box) : w.box) ?? [0, 0, V.width, V.height],
            endOf(now ? vs().length - 1 : w.seen, w.view),
            two ? 158 : 118,
            two ? 252 : 230,
            two ? 430 : 300
          );
        }
      }
    );
  }

  /* The dialog where a wish is made: click on what you mean, and say it. */
  let mine = null;
  async function wish({ v, shot, box, kind, name, text = '', view = L.view }) {
    const V = L.data.views[view],
      high = L.tall(v, view),
      paper = $('wpic').firstElementChild;
    mine = {
      v,
      shot,
      view,
      box,
      kind,
      name,
      high,
      over: null,
      things: await fetch(`/api/things?view=${view}`)
        .then(r => r.json())
        .catch(() => [])
    };
    $('wish').classList.toggle('tall', V.screen === 'phone');
    $('wpic').style.setProperty('--r', V.width / V.height);
    $('wsvg').setAttribute('viewBox', `0 0 ${V.width} ${high}`);
    paper.style.setProperty('--p', V.width / high);
    paper.style.setProperty('--f', (V.height / high) * 100 + '%');
    $('wrest').hidden = high === V.height;
    if (high > V.height) $('wrest').src = `/shots/${view}/${shot ?? v.sha}.rest.png`;
    else $('wrest').removeAttribute('src');
    $('wimg').src = shot ? `/shots/${view}/${shot}.png` : L.shot(v, view);
    $('wimg').alt = 'The app. Click on what you mean.';
    $('wtext').value = text;
    $('wnote').textContent = L.data.restores
      ? L.data.hidden
        ? `Saved as an issue in ${L.data.repo}, with this picture. Only people who can open the project see it.`
        : `Saved as an issue in ${L.data.repo}, with this picture. The project is public, so everybody can read it.`
      : `${off()} You can still copy the wish.`;
    document.querySelector('[data-wish=github]').hidden = !L.data.restores;
    point();
    $('wish').showModal();
    $('wtext').focus({ preventScroll: true });
    $('wpic').scrollTop =
      box && box[1] + box[3] > V.height ? ((box[1] - V.height * 0.3) / V.width) * $('wpic').clientWidth : 0;
  }
  function point() {
    const { box, over, kind, name } = mine,
      W = { button: 'Button', field: 'Field', heading: 'Title', link: 'Link', picture: 'Picture', text: 'Text' };
    $('wsvg').innerHTML =
      (over ? `<rect class="over" x="${over[0]}" y="${over[1]}" width="${over[2]}" height="${over[3]}" rx="4"/>` : '') +
      (box ? L.ring(box) : '');
    $('wwhat').textContent = box
      ? `About: ${kind ? `${W[kind]}${name ? ` “${name.length > 70 ? name.slice(0, 69) + '…' : name}”` : ''}` : 'what is inside the ring'}. Click it again to mean the whole page.`
      : 'About the whole page. Click on something in the picture to mean only that.';
  }
  function under(e) {
    const r = $('wpic').firstElementChild.getBoundingClientRect(),
      V = L.data.views[mine.view],
      x = ((e.clientX - r.left) / r.width) * V.width,
      y = ((e.clientY - r.top) / r.height) * mine.high,
      i = vs().indexOf(mine.v);
    let best = null;
    for (const t of mine.things)
      for (const s of t.seen)
        if (
          s[0] === i &&
          x >= s[1] &&
          y >= s[2] &&
          x <= s[1] + s[3] &&
          y <= s[2] + s[4] &&
          (!best || s[3] * s[4] < best.box[2] * best.box[3])
        )
          best = {
            box: s.slice(1, 5),
            kind: t.kind,
            name: t.seen.filter(o => o[0] <= i && o[5] !== undefined).at(-1)?.[5] ?? t.name
          };
    return (
      best ?? {
        box: [
          Math.round(Math.max(0, Math.min(x - 60, V.width - 120))),
          Math.round(Math.max(0, Math.min(y - 40, mine.high - 80))),
          120,
          80
        ],
        kind: null,
        name: '',
        loose: true
      }
    );
  }
  $('wpic').addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') return;
    const u = under(e),
      box = u.loose ? null : u.box;
    if (String(box) !== String(mine.over)) {
      mine.over = box;
      point();
    }
  });
  $('wpic').addEventListener('pointerleave', () => {
    if (mine) {
      mine.over = null;
      point();
    }
  });
  $('wpic').addEventListener('click', e => {
    const u = under(e),
      same = mine.box && (String(u.box) === String(mine.box) || (u.loose && !mine.kind));
    Object.assign(mine, same ? { box: null, kind: null, name: '' } : { box: u.box, kind: u.kind, name: u.name });
    point();
  });
  async function send(how) {
    const text = $('wtext').value.trim();
    if (!text) {
      $('wtext').focus();
      return L.say('Say what should be different.');
    }
    const buttons = document.querySelectorAll('[data-wish]');
    for (const b of buttons) b.disabled = true;
    const got = await L.post('/api/wish', {
      how,
      text,
      sha: mine.v.sha,
      ...(mine.shot && { shot: mine.shot }),
      view: mine.view,
      box: mine.box,
      kind: mine.kind,
      name: mine.name
    });
    for (const b of buttons) b.disabled = false;
    if (got.why) {
      $('wnote').textContent = got.why;
      return;
    }
    if (how === 'copy') {
      const copied = await navigator.clipboard.writeText(got.text).then(
        () => true,
        () => false
      );
      if (!copied) {
        $('wtext').value = got.text;
        $('wtext').select();
        $('wnote').textContent = 'Your browser did not let Lookback copy it. It is selected above: press Ctrl+C.';
        return;
      }
      $('wish').close();
      return L.say('Copied. Paste it into the chat with your agent.');
    }
    $('wish').close();
    L.say(`It is issue #${got.number} now.`);
    wishes = null;
    enter('wishes');
  }

  document.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.room) return enter(d.room);
    if (d.began) {
      const [list, n] = d.began.split(' '),
        t = checkup.lists[list][n];
      enter('history');
      return L.go(
        t.view,
        vs()[t.since],
        t.parts
          .map(p => p.boxes[0])
          .filter(([v, box]) => v === t.since && box)
          .map(([, box]) => box)
      );
    }
    if (d.fix) {
      const t = checkup.lists.now[d.fix],
        [, one, shot] = t.parts.length === 1 ? t.parts[0].boxes.at(-1) : [0, null, t.parts[0].boxes.at(-1)[2]];
      return wish({
        v: L.last,
        shot,
        view: t.view,
        box: seen(one, t.view, vs().length - 1) ? one : null,
        kind: null,
        name: '',
        text: quiet(
          `Fix this: ${t.parts.length > 5 ? `${t.text}, such as these. ` : ''}${t.parts
            .slice(0, 5)
            .map(p => p.text)
            .join(
              '. '
            )}.\nIt began on ${day(t.began)} with “${t.began.title.slice(0, 200)}” (${t.began.sha.slice(0, 7)}).`
        )
      });
    }
    if ('look' in d) return ask(true);
    if ('post' in d) return post(tries.ideas[b.closest('.card').dataset.n]);
    if ('keep' in d) return keep(tries.ideas[b.closest('.card').dataset.n]);
    if ('new' in d) return wish({ v: L.last, box: null, kind: null, name: '' });
    if (d.wish) return send(d.wish);
    if (d.again) {
      $('atext').value = '';
      $('again').returnValue = 'no';
      $('again').showModal();
      $('again').onclose = async () => {
        if ($('again').returnValue !== 'yes') return;
        const got = await L.post('/api/wish', { again: +d.again, text: $('atext').value });
        L.say(got.why ?? `Issue #${d.again} is open again.`);
        await read();
      };
    }
  });
  document.addEventListener('input', e => {
    const pic = e.target.closest('.card .pic');
    if (pic) pic.style.setProperty('--x', e.target.value + '%');
  });

  /* The history calls these after it drew itself, and after it heard from Lookback. */
  L.room = r => {
    more.push(r);
  };
  Object.assign(L, {
    quiet,
    pair,
    wish,
    put,
    get,
    off,
    piece,
    endOf,
    enter,
    redraw: () => {
      nav();
      show();
    },
    now: () => room
  });
  L.look = () => {
    inHistory();
    if (room === 'tryouts') show();
    if (room === 'checkup' && L.heavy?.moved()) show();
  };
  L.wish = wish;
  L.refresh = async () => {
    const D = L.data;
    nav();
    if (!D.ready || !vs().length) return;
    const now = `${D.commits.at(-1)} ${D.views.length}`;
    if (now === key) return;
    key = now;
    for (const m of more) if (m.has(D)) void m.load?.();
    await Promise.all([examine(), L.heavy?.load(), D.promises && L.promises?.load()]);
    inHistory();
    nav();
    if (room === 'checkup') show();
    if (room === 'tryouts') void ask();
    if (room === 'wishes') void read();
    more.find(m => m.name === room)?.enter?.();
  };
}
