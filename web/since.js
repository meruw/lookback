/* What happened since somebody was here: the app of then next to the one of now, what is broken since, and
   how it got there. */
{
  const L = window.lookback,
    { $, esc, count, day } = L,
    LABEL = { gone: 'Gone', new: 'New', changed: 'Changed' };
  let D = null,
    from = 'visit',
    fresh = 0,
    busy = false;
  const vs = () => L.data.versions,
    size = n => (n >= 999_500 ? `${(n / 1e6).toFixed(1)}\u00a0MB` : `${Math.max(1, Math.round(n / 1000))}\u00a0KB`);
  const name = i => {
    const all = L.data.views,
      v = all[i];
    return [
      new Set(all.map(o => o.name)).size > 1 && v.name,
      new Set(all.map(o => o.screen)).size > 1 && `on a ${v.screen}`
    ]
      .filter(Boolean)
      .join(', ');
  };
  async function ask(what = from) {
    if (busy) return;
    busy = true;
    const got = await fetch(`/api/since?from=${what}${document.hidden ? '' : '&here'}`)
      .then(r => r.json())
      .catch(() => ({ why: 'Lookback did not answer.' }));
    busy = false;
    if (got.why) {
      D ??= { problem: got.why };
      return L.redraw();
    }
    // Without an earlier visit, a week is a good beginning.
    D = got;
    from = what === 'visit' && !got.visit ? 'week' : what;
    if (what === 'visit') fresh = got.visit ? got.versions.length : 0;
    L.redraw();
  }
  /* Whoever comes back to this tab after a while is here again. */
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && D && !D.problem) void ask();
  });
  function card({ view, changes, differs, was, is }) {
    const V = L.data.views[view],
      then = was === null ? null : vs()[was],
      now = is === null ? null : vs()[is],
      one = then ?? now,
      where = name(view);
    return `<article class="card${V.screen === 'phone' ? ' slim' : ''}" data-w="${view}"><div class="pic" style="--r:${V.width / V.height}">${
      then && now
        ? L.pair(
            { src: L.shot(then, view), rest: L.rest(then, view), tall: L.tall(then, view) },
            { src: L.shot(now, view), rest: L.rest(now, view), tall: L.tall(now, view), alt: 'The app now' },
            V,
            'Slide to see the app of then',
            changes
              .filter(c => c.type !== 'gone')
              .flatMap(c => L.spots(c, 1e6))
              .slice(0, 12)
          )
        : `<div class="paper" style="--p:${V.width / L.tall(one, view)};--f:${(V.height / L.tall(one, view)) * 100}%"><img src="${L.shot(one, view)}" alt="${then ? 'The page that is gone' : 'The new page'}">${L.rest(one, view) ? `<img class="rest" loading="lazy" src="${L.rest(one, view)}" alt="">` : ''}</div>`
    }</div>
    ${where ? `<h3>${esc(where)}</h3>` : ''}${
      changes.length
        ? `<ul>${changes
            .slice(0, 9)
            .map(c => `<li class="${c.loud ? 'loud' : ''}"><b>${LABEL[c.type]}</b><span>${esc(c.text)}</span></li>`)
            .join('')}${changes.length > 9 ? `<li><b></b><span>And ${changes.length - 9} more</span></li>` : ''}</ul>`
        : `<p>The same content, but ${Math.max(1, Math.round(differs * 100))}% of the picture looks different.</p>`
    }</article>`;
  }
  function draw() {
    if (!D || D.problem)
      return L.put(
        `<h1>Catch up</h1><p class="lead">${D?.problem ? esc(D.problem) : 'Comparing your app with the one you knew…'}</p>`
      );
    const n = D.versions.length,
      then = from === 'start' && !D.cut ? 'the first version' : day(D),
      list = (title, all) => (all.length ? `<div><h2>${title}</h2><ul>${all.join('')}</ul></div>` : ''),
      trouble = t =>
        `<li><button data-since="${t.view} ${t.since}"><span>${day(t.began)}</span>${esc(t.text)}</button></li>`;
    const once = all => [...new Map(all.map(t => [t.text, t])).values()],
      options = [
        ...(D.visit ? [['visit', `Since you were here, ${day({ date: D.visit })}`]] : []),
        ['week', 'The last 7 days'],
        ['month', 'The last 30 days'],
        ['start', 'Since the first version']
      ];
    const unknown = D.failed.length + D.blind.length,
      lead =
        (D.cut
          ? 'There are older commits that Lookback did not read, so this begins with the oldest version it knows. '
          : '') +
        (D.closed
          ? `Since ${day(D.closed)}, with “${D.closed.title}”, your app cannot be shown: ${D.closed.why}`
          : D.from === null
            ? 'There was no app to see before that, so all of it is new.'
            : !n
              ? D.commits > 0
                ? `${count(D.commits, 'commit', 'commits')} came in, and ${unknown ? 'nothing you could see changed, as far as they could be shown' : 'none of them changed anything you can see'}.`
                : 'No commits came in.'
              : !D.views.length
                ? D.blind.length
                  ? 'Some of it did not open, so nobody knows whether it is different.'
                  : 'In the end, your app looks as it did before.'
                : 'This is what is different in the end. Drag over a picture to see the app of then.');
    L.put(
      `<h1>${n ? `${count(n, 'new version', 'new versions')} since ${then}` : `Nothing new since ${then}`}</h1><p class="lead">${esc(lead)}</p>
    <p class="when"><label for="sfrom" class="mute">What to compare with</label><select id="sfrom">${options.map(([id, text]) => `<option value="${id}"${id === from ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select></p>
    ${D.views.length ? `<div class="cards">${D.views.map(card).join('')}</div>` : ''}
    <div class="lists">${list(
      'What must stay and does not',
      D.torn.map(p => `<li><p class="bad">${esc(`${p.text}: ${p.why}`)}</p></li>`)
    )}${list(
      'Must stay, and is not right for longer',
      D.open.map(p => `<li><p>${esc(`${p.text}: ${p.why}`)}</p></li>`)
    )}${list('Did not open in the end', D.closed ? [] : D.blind.map(i => `<li><p>${esc(name(i) || 'The page')}</p></li>`))}${list('Could not be shown', D.closed ? [] : D.failed.slice(0, 12).map(f => `<li><p>${esc(`${f.title}: ${f.why}`)}</p></li>`))}${list('Not right since then', once(D.broke).map(trouble))}${list('Put right', once(D.mended).map(trouble))}${D.weight ? list(D.weight.is > D.weight.was ? 'Heavier' : 'Lighter', [`<li><p>People download ${size(D.weight.is)} before they see the first screen. It was ${size(D.weight.was)}.</p></li>`]) : ''}
    ${list(
      'How it got there',
      D.versions
        .toReversed()
        .slice(0, 30)
        .map(
          i => `<li><button data-since="${L.view} ${i}"><span>${day(vs()[i])}</span>${esc(vs()[i].title)}</button></li>`
        )
    )}
    ${list(
      'Waiting for you',
      D.waiting.map(
        p =>
          `<li>${L.data.tryouts ? `<button data-room="tryouts"><span>#${p.number}</span>${esc(p.title)}</button>` : `<p>#${p.number} ${esc(p.title)}</p>`}</li>`
      )
    )}</div>`,
      () => {
        /* What is different further down is shown at once. */
        for (const el of document.querySelectorAll('#room .card .pic')) {
          const { view, changes } = D.views.find(v => v.view === +el.parentNode.dataset.w),
            V = L.data.views[view],
            all = changes.flatMap(c => L.spots(c, 1e6)),
            first = Math.min(...all.map(b => b[1]));
          if (all.length && first >= V.height) el.scrollTop = ((first - V.height * 0.25) / V.width) * el.clientWidth;
        }
      }
    );
  }
  document.addEventListener('change', e => {
    if (e.target.id === 'sfrom') {
      from = e.target.value;
      void ask();
    }
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-since]');
    if (!b) return;
    const [view, i] = b.dataset.since.split(' ').map(Number);
    L.enter('history');
    L.go(view, vs()[i]);
  });
  L.room({
    name: 'since',
    title: 'Catch up',
    after: 'history',
    plain: true,
    has: D => D.ledger,
    count: () => fresh,
    load: () => void ask(),
    enter: () => {
      if (!D) void ask();
    },
    draw
  });
}
