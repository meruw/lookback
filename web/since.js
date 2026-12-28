/* What happened since somebody was here: the app of then next to the one of now, what is broken since, and
   how it got there. */
{
  const L = window.lookback,
    { $, esc, count, day } = L,
    LABEL = { gone: 'Removed', new: 'Added', changed: 'Changed' };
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
      .catch(() => ({ why: 'Lookback didn’t respond.' }));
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
            'Slide to see the earlier version',
            changes
              .filter(c => c.type !== 'gone')
              .flatMap(c => L.spots(c, 1e6).map(b => [b, c.type]))
              .slice(0, 12)
          )
        : `<div class="paper" style="--p:${V.width / L.tall(one, view)};--f:${(V.height / L.tall(one, view)) * 100}%"><img src="${L.shot(one, view)}" alt="${then ? 'The removed page' : 'The new page'}">${L.rest(one, view) ? `<img class="rest" loading="lazy" src="${L.rest(one, view)}" alt="">` : ''}</div>`
    }</div>
    ${where ? `<h3>${esc(where[0].toUpperCase() + where.slice(1))}</h3>` : ''}${
      changes.length
        ? `<ul>${changes
            .slice(0, 9)
            .map(
              c =>
                `<li class="is-${c.type}${c.loud ? ' loud' : ''}"><b>${LABEL[c.type]}</b><span>${esc(c.text)}</span></li>`
            )
            .join('')}${changes.length > 9 ? `<li><b></b><span>And ${changes.length - 9} more</span></li>` : ''}</ul>`
        : `<p>Same content, but ${Math.max(1, Math.round(differs * 100))}% of the screenshot is different.</p>`
    }</article>`;
  }
  function draw() {
    if (!D || D.problem)
      return L.put(
        `<h1>Since last visit</h1><p class="lead">${D?.problem ? esc(D.problem) : 'Comparing versions…'}</p>`
      );
    const n = D.versions.length,
      then = from === 'start' && !D.cut ? 'the first version' : day(D),
      list = (title, all) => (all.length ? `<div><h2>${title}</h2><ul>${all.join('')}</ul></div>` : ''),
      trouble = t =>
        `<li><button data-since="${t.view} ${t.since}"><span>${day(t.began)}</span>${esc(t.text)}</button></li>`;
    const once = all => [...new Map(all.map(t => [t.text, t])).values()],
      options = [
        ...(D.visit ? [['visit', `Your last visit, ${day({ date: D.visit })}`]] : []),
        ['week', '7 days ago'],
        ['month', '30 days ago'],
        ['start', 'First version']
      ];
    const unknown = D.failed.length + D.blind.length,
      lead =
        (D.cut ? 'Older commits aren’t loaded, so this starts with the oldest loaded version. ' : '') +
        (D.closed
          ? `Your app can’t be opened since ${day(D.closed)}, in “${D.closed.title}”: ${D.closed.why}`
          : D.from === null
            ? 'There was no app before that.'
            : !n
              ? D.commits > 0
                ? `${count(D.commits, 'commit', 'commits')} ${unknown ? 'without visible changes, but some couldn’t be opened' : 'without visible changes'}.`
                : 'No new commits.'
              : !D.views.length
                ? D.blind.length
                  ? 'Some versions couldn’t be opened.'
                  : 'Your app looks the same as before.'
                : 'Drag over a screenshot to see the earlier version.');
    L.put(
      `<h1>${n ? `${count(n, 'new version', 'new versions')} since ${then}` : `Nothing new since ${then}`}</h1><p class="lead">${esc(lead)}</p>
    <p class="when"><label for="sfrom" class="mute">Compare with</label><select id="sfrom">${options.map(([id, text]) => `<option value="${id}"${id === from ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select></p>
    ${D.views.length ? `<div class="cards">${D.views.map(card).join('')}</div>` : ''}
    <div class="lists">${list(
      'Missing required elements',
      D.torn.map(p => `<li><p class="bad">${esc(`${p.text}: ${p.why}`)}</p></li>`)
    )}${list(
      'Required elements missing for longer',
      D.open.map(p => `<li><p>${esc(`${p.text}: ${p.why}`)}</p></li>`)
    )}${list('Couldn’t be opened', D.closed ? [] : D.blind.map(i => `<li><p>${esc(name(i) || 'The page')}</p></li>`))}${list('Versions that couldn’t be opened', D.closed ? [] : D.failed.slice(0, 12).map(f => `<li><p>${esc(`${f.title}: ${f.why}`)}</p></li>`))}${list('New problems', once(D.broke).map(trouble))}${list('Fixed', once(D.mended).map(trouble))}${D.weight ? list(D.weight.is > D.weight.was ? 'Heavier' : 'Lighter', [`<li><p>The first page is ${size(D.weight.is)}. It was ${size(D.weight.was)}.</p></li>`]) : ''}
    ${list(
      'Versions',
      D.versions
        .toReversed()
        .slice(0, 30)
        .map(
          i => `<li><button data-since="${L.view} ${i}"><span>${day(vs()[i])}</span>${esc(vs()[i].title)}</button></li>`
        )
    )}
    ${list(
      'Open pull requests',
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
            all = changes.flatMap(c => L.spots(c, 1e6).map(b => [b, c.type])),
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
    title: 'Since last visit',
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
