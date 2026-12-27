/* What's new: the versions since the last release, told in the words of the person, with pictures. They
   become a draft of a release on GitHub. */
{
  const L = window.lookback,
    { $, esc, count, day } = L;
  let N = null,
    from = null,
    told = null,
    name = '',
    tag = '',
    saved = null,
    busy = false;
  const vs = () => L.data.versions,
    out = () => N?.flags.filter(f => f.version !== null).sort((a, b) => b.version - a.version) ?? [];

  /* "feat(shop): add a basket (#12)" is what a program calls it. People say "Add a basket". */
  function said(title) {
    const text =
      title
        .replace(/^\w+(\([^)]*\))?!?:\s*/, m =>
          /^(feat|fix|perf|style|refactor|docs?|chore|build|ci|test|revert|ui|ux)\b/i.test(m) ? '' : m
        )
        .replace(/\s*\((#\d+(,\s*)?)+\)\s*$/, '')
        .replace(/[\s,;:.(]*\b(fix(es|ed)?|close[sd]?|resolve[sd]?)\s+#\d+\)?\s*$/i, '')
        .trim() || title;
    return L.quiet(text[0].toUpperCase() + text.slice(1));
  }
  /* The page where most of it can be seen, and the place on it. */
  function best(v) {
    const all = v.looks
      .map((l, view) => ({
        view,
        l,
        n: l?.picture
          ? l.changes.filter(c => c.type !== 'gone').length * 2 + l.changes.length + (l.differs >= 0.002) / 2
          : -1
      }))
      .filter(o => o.n >= 0)
      .sort((a, b) => b.n - a.n || a.view - b.view)[0];
    if (!all) return { view: null, box: null };
    const c = all.l.changes
      .filter(c => c.type !== 'gone')
      .flatMap(c => L.spots(c, all.l.tall ?? L.data.views[all.view].height))[0];
    return { view: all.view, box: c ? c.map(Math.round) : null };
  }
  /* What was taken back later is no news, and neither is taking it back. */
  const undone = (v, later) =>
    /^(undo|take back|go back to|revert)\b/i.test(v.title) ||
    later.some(o => /^(undo|take back|revert)\b/i.test(o.title) && o.title.includes(v.title.slice(0, 60)));
  function fill() {
    const list = vs().slice(from),
      before = new Map((told ?? []).map(t => [t.v.sha, t]));
    told = list
      .map(
        (v, i) =>
          before.get(v.sha) ?? { v, on: !undone(v, list.slice(i + 1)), text: said(v.title), picture: true, ...best(v) }
      )
      .reverse();
  }
  async function load() {
    const got = await L.get('/api/news');
    if (got.why) {
      N = { flags: [], next: '', ...N, problem: got.why };
      return L.redraw();
    }
    const first = !told;
    N = got;
    L.flags.clear();
    for (const f of [...out()].reverse()) L.flags.set(vs()[f.version].sha, f.tag);
    L.film();
    L.look();
    if (first || !tag) tag = got.next;
    if (from === null) {
      const [last] = out();
      from = last ? last.version + 1 : Math.max(0, vs().length - 8);
    }
    fill();
    L.redraw();
  }
  /* By the name of their commit, because a new version may arrive while somebody writes. */
  const chosen = () => told.filter(t => t.on),
    of = sha => told.find(t => t.v.sha === sha);
  function draw() {
    if (!told)
      return L.put(
        `<h1>Release notes</h1><p class="lead">${N?.problem ? esc(N.problem) : 'Loading the last release…'}</p>${N?.problem ? '<p><button data-news="again">Try again</button></p>' : ''}`
      );
    const flags = out(),
      last = flags.find(f => f.version === from - 1),
      draft = N.flags.find(f => f.draft),
      can = L.data.restores;
    const options = [
      ...flags.filter(f => f.version < vs().length).map(f => [f.version + 1, `${f.tag}, ${day(f)}`]),
      ...vs()
        .map((v, i) => [i, `From ${day(v)}: ${v.title.slice(0, 50)}`])
        .reverse()
        .filter(([i]) => !flags.some(f => f.version + 1 === i))
    ];
    const facts = v =>
      [
        ...new Set(
          v.looks
            .flatMap((l, n) => (L.repeats(v.looks, n) ? [] : (l?.changes ?? [])))
            .map(c => `${{ gone: 'Removed', new: 'Added', changed: 'Changed' }[c.type]}: ${c.text}`)
        )
      ]
        .slice(0, 3)
        .join('. ');
    L.put(
      `<h1>Release notes</h1><p class="lead">Pick the changes to mention and save them as a draft release on GitHub.</p>
    ${N.problem ? `<p class="lead">${esc(N.problem)}</p>` : ''}${saved ? `<p class="done"><b>Draft saved.</b> <a target="_blank" rel="noopener" href="${esc(saved)}">Open it on GitHub</a></p>` : draft ? `<p class="done">Existing draft: <a target="_blank" rel="noopener" href="${esc(draft.url)}">${esc(draft.name)}</a></p>` : ''}
    <div class="news"><div><label for="nfrom">Changes since</label><select id="nfrom">${options.map(([i, text]) => `<option value="${i}"${i === from ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select>
    ${
      told.length
        ? `<ul class="tell">${told
            .map(t => {
              const n = t.v.sha;
              return `<li class="${t.on ? '' : 'out'}"><input type="checkbox" data-on="${n}" aria-label="Include"${t.on ? ' checked' : ''}><canvas data-p="${n}"${t.view === null || !t.picture ? ' hidden' : ''}></canvas><div><textarea data-t="${n}" rows="2" maxlength="600" aria-label="Text">${esc(t.text)}</textarea><p class="mute">${esc([day(t.v), facts(t.v)].filter(Boolean).join('. '))}</p>${t.view === null ? '' : `<label class="mute"><input type="checkbox" data-pic="${n}"${t.picture ? ' checked' : ''}>Include screenshot</label>`}</div></li>`;
            })
            .join('')}</ul>`
        : `<p class="lead" style="margin-top:16px">No visible changes since ${last ? esc(last.tag) : 'then'}.</p>`
    }</div>
    <div class="end"><label for="nname">Title</label><input id="nname" maxlength="200" placeholder="${esc(tag)}" value="${esc(name)}"><label for="ntag">Tag</label><input id="ntag" maxlength="60" spellcheck="false" value="${esc(tag)}"><p class="mute">${flags[0] ? `Last one: ${esc(flags[0].tag)}` : 'This is your first release.'}</p>
      <button class="main" data-news="save"${!can || busy || !chosen().length ? ' disabled' : ''}>${busy ? 'Saving…' : 'Save draft'}</button><button data-news="copy"${chosen().length ? '' : ' disabled'}>Copy text</button>
      <p class="mute">${!can ? `${L.off()} You can still copy the text.` : `${count(chosen().length, 'change', 'changes')} selected.`}</p></div></div>`,
      () => {
        for (const c of document.querySelectorAll('#room canvas[data-p]')) if (!c.hidden) void show(c, of(c.dataset.p));
      }
    );
  }
  /* The same part of the page that will be in the picture. */
  async function show(canvas, t) {
    const V = L.data.views[t.view],
      l = t.v.looks[t.view],
      end = l.tall ?? V.height,
      y =
        t.box && t.box[1] + t.box[3] > V.height
          ? Math.max(0, Math.min(t.box[1] + t.box[3] / 2 - V.height / 2, end - V.height))
          : 0,
      W = V.screen === 'phone' ? 150 : 300,
      s = Math.min(2, devicePixelRatio),
      off = new OffscreenCanvas(W * s, Math.round((W * s * V.height) / V.width));
    await L.paint(off.getContext('2d'), L.shot(t.v, t.view), L.rest(t.v, t.view), V, [0, y, V.width, V.height], W * s);
    if (canvas.isConnected) {
      canvas.style.width = `${W}px`;
      canvas.width = off.width;
      canvas.height = off.height;
      canvas.getContext('2d').drawImage(off, 0, 0);
    }
  }
  async function save() {
    busy = true;
    saved = null;
    L.redraw();
    L.say('Saving the draft…', false, true);
    const got = await L.post('/api/news', {
      tag,
      name: name || tag,
      told: chosen().map(t => ({ sha: t.v.sha, text: t.text, view: t.picture ? t.view : null, box: t.box }))
    });
    busy = false;
    if (got.why) {
      L.redraw();
      return L.say(got.why);
    }
    saved = got.url;
    L.redraw();
    L.say('Draft saved on GitHub.');
    $('room').scrollIntoView();
    void load();
  }
  const inRoom = e => e.target.closest('#room .news');
  document.addEventListener('input', e => {
    if (!inRoom(e)) return;
    const d = e.target.dataset;
    if (d.t) of(d.t).text = e.target.value;
    else if (e.target.id === 'nname') name = e.target.value;
    else if (e.target.id === 'ntag') tag = e.target.value.trim();
  });
  document.addEventListener('change', e => {
    if (!inRoom(e)) return;
    const d = e.target.dataset;
    if (d.on) of(d.on).on = e.target.checked;
    else if (d.pic) of(d.pic).picture = e.target.checked;
    else if (e.target.id === 'nfrom') {
      from = +e.target.value;
      fill();
    } else return;
    L.redraw();
  });
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-news]');
    if (!b) return;
    if (b.dataset.news === 'save') return save();
    if (b.dataset.news === 'again') return load();
    const text = `${name || tag}\n\n${chosen()
      .map(t => `• ${t.text.trim().replaceAll('\u200b', '')}`)
      .join('\n')}`;
    L.say(
      await navigator.clipboard.writeText(text).then(
        () => 'Copied.',
        () => 'Copying was blocked by the browser.'
      )
    );
  });
  L.room({
    name: 'news',
    title: 'Release notes',
    after: 'wishes',
    plain: true,
    has: D => D.news,
    load,
    draw,
    enter: () => {
      if (N?.problem) void load();
    }
  });
}
