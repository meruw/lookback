/* When did it break? People try a few versions and say whether it works there, and what is left in the end is
   the commit that did it. Halving what is left finds one among a hundred in seven steps. */
{
  const L = window.lookback,
    { $, esc, count, day } = L;
  let S = null,
    what = '',
    marks = new Map(),
    at = null,
    problem = null,
    past = [];
  const vs = () => L.data.versions,
    can = i => S[i]?.open && !marks.has(i),
    last = () => S.length - 1;
  /* The newest one where it was fine, or not there yet, and the oldest one after it where it is broken. Today it
   is broken, or nobody would ask. */
  const edges = () => {
    let hi = last();
    for (const [i, m] of marks) if (m === 'broken' && i < hi) hi = i;
    let lo = -1;
    for (const [i, m] of marks) if ((m === 'works' || m === 'absent') && i < hi && i > lo) lo = i;
    return [lo, hi];
  };
  function next() {
    const [lo, hi] = edges(),
      all = [];
    for (let i = lo + 1; i < hi; i++) if (can(i)) all.push(i);
    const middle = (lo + hi) / 2;
    return all.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0] ?? null;
  }
  const left = () => {
    const [lo, hi] = edges();
    let n = 0;
    for (let i = lo + 1; i < hi; i++) if (can(i)) n++;
    return n;
  };
  async function start() {
    what = $('brokew')?.value.trim() ?? what;
    marks = new Map();
    past = [];
    at = null;
    problem = null;
    if (!S) {
      L.put('<h1>When did it break?</h1><p class="lead">Preparing the versions…</p>');
      const got = await L.get('/api/steps');
      S = got.steps ?? null;
      problem = got.why ?? null;
    }
    if (S) at = next() ?? -1;
    $('room').dataset.is = '';
    draw();
  }
  function say(mark) {
    past.push(new Map(marks));
    marks.set(at, mark);
    at = next() ?? -1;
    draw();
  }
  function strip() {
    const [lo, hi] = edges();
    return `<ol class="tries" aria-label="The versions that were tried">${S.map((s, i) => {
      const m =
        i === last() && !marks.has(i)
          ? 'broken'
          : (marks.get(i) ?? (!s.open ? 'shut' : i > lo && i < hi ? 'open' : i <= lo ? 'fine' : 'bad'));
      return `<li class="${m}${i === at ? ' here' : ''}" title="${esc(`${day(s)}: ${s.title}`)}"></li>`;
    }).join('')}</ol><p class="ends3"><span>${day(S[0])}</span><span>Now</span></p>`;
  }
  function draw() {
    if (S?.length > 1 && !S.some((s, i) => s.open && i < last()))
      problem = `Old versions of this app cannot be opened on this computer, so there is nothing to try.${L.data.failed.some(f => /--build/.test(f.why)) ? ' They have to be built first.' : ''}`;
    if (problem || (S && S.length < 2))
      return L.put(
        `<h1>When did it break?</h1><p class="lead">${esc(problem ?? 'There is only one version of the app, so there is nothing to compare.')}</p>`
      );
    if (at === null)
      return L.put(
        `<h1>When did it break?</h1><p class="lead">Lookback sees what is on a page, but not whether a button does the right thing. You do. Try your app at a few moments of its past, say whether it works there, and you know which change broke it.</p><p><label for="brokew" style="display:block;font-weight:650;margin-bottom:6px">What does not work?</label><input id="brokew" maxlength="200" autocomplete="off" placeholder="When I press Book, nothing happens" value="${esc(what)}"></p><p style="margin-top:14px"><button class="main" data-broke="start">Start</button></p>`,
        () => {
          $('brokew').focus({ preventScroll: true });
        }
      );
    if (at < 0) return result();
    const s = S[at],
      V = L.data.views[0],
      n = left(),
      local = /^http:\/\/v[0-9a-f]{40}\.localhost:/.test(s.open);
    L.put(
      `<h1>Does it work here?</h1><p class="lead">${what ? `“${esc(what)}”. ` : ''}Try it in the app below, as it was on ${esc(day(s))}, and choose an answer. ${n > 1 ? `About ${Math.ceil(Math.log2(n + 1))} more to go.` : 'This is the last one.'}</p>
    <div class="trial"><div class="stage2" style="--w:${V.width};--h:${V.height}">${local ? `<iframe title="The app on ${esc(day(s))}" src="${esc(s.open)}" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"></iframe>` : `<img src="${L.shot(vs()[s.version], 0)}" alt="The app on ${esc(day(s))}"><p>This version is on a website of its own. <a class="btn main" target="_blank" rel="noopener" href="${esc(s.open)}">Open it</a></p>`}</div>
    <div class="ask"><p class="mute">${esc(day(s))}, commit ${s.sha.slice(0, 7)}</p><p><b>${esc(s.title)}</b></p><button data-broke="works">It works</button><button data-broke="broken">It is broken</button><button data-broke="absent">It was not there yet</button><button data-broke="skip">I cannot tell</button><p class="mute">${local ? `<a target="_blank" rel="noopener" href="${esc(s.open)}">Open it in a tab of its own</a>` : ''}${past.length ? `${local ? '<br>' : ''}<button class="link" data-broke="undo">Take back the last answer</button>` : ''}</p></div></div>${strip()}`,
      fit
    );
  }
  /* The app is as wide as on a computer, and made smaller to fit. */
  function fit() {
    const box = document.querySelector('.stage2'),
      frame = box?.querySelector('iframe');
    if (frame) frame.style.scale = box.clientWidth / +getComputedStyle(box).getPropertyValue('--w');
  }
  addEventListener('resize', fit);
  function result() {
    const [lo, hi] = edges(),
      all = S.slice(lo + 1, hi + 1),
      s = S[hi],
      one = all.length === 1,
      never = lo < 0,
      absent = marks.get(lo) === 'absent',
      before = lo >= 0 ? S[lo] : null,
      D = L.data,
      V = D.views[0],
      a = before && vs()[before.version],
      b = vs()[s.version];
    const title =
      !one && never
        ? `It was already broken on ${day(s)}`
        : !one
          ? `It broke with one of ${all.length} changes`
          : never
            ? 'It never worked'
            : absent
              ? 'It was broken from the start'
              : `It broke on ${day(s)}`;
    const lead =
      !one && never
        ? 'Older versions could not be tried, or you could not tell. So nobody knows whether it ever worked.'
        : !one
          ? 'The others could not be tried, or you could not tell. It is one of these.'
          : never
            ? `It is broken in the oldest version that Lookback knows, from ${day(s)}.`
            : absent
              ? `It came on ${day(s)}, and it did not work then either.`
              : `It worked until “${before.title}”, and with this change it did not any more.`;
    const row = c =>
      `<li><div class="see">${vs()[c.version]?.looks[0]?.picture ? `<img src="${L.shot(vs()[c.version], 0)}" alt="">` : 'No picture'}</div><div><b>${esc(c.title)}</b><p>${esc([day(c), c.author, `commit ${c.sha.slice(0, 7)}`].filter(Boolean).join(', '))}</p>${c.quiet ? `<p>${count(c.quiet, 'later commit', 'later commits')} left the app as it was.</p>` : ''}</div><div class="do">${D.restores && D.drafts && c.sha !== S[0].sha ? `<button class="main" data-broke="revert ${S.indexOf(c)}">Undo only this change</button>` : ''}${D.wishes ? `<button data-broke="fix ${S.indexOf(c)}">Ask for a fix</button>` : ''}<a class="btn" target="_blank" rel="noopener" href="https://github.com/${esc(D.repo)}/commit/${c.sha}">See it on GitHub</a></div></li>`;
    L.put(`<h1>${esc(title)}</h1><p class="lead">${what ? `“${esc(what)}”. ` : ''}${esc(lead)}</p><ul class="rows">${(never ? [s] : all.toReversed()).map(row).join('')}</ul>
    ${one && a && b && a !== b && a.looks[0]?.picture && b.looks[0]?.picture ? `<div class="cards" style="--r:${V.width / V.height};margin-top:26px"><article class="card"><div class="pic">${L.pair({ src: L.shot(a, 0), rest: L.rest(a, 0), tall: L.tall(a, 0) }, { src: L.shot(b, 0), rest: L.rest(b, 0), tall: L.tall(b, 0), alt: 'The app with this change' }, V, 'Slide to see the app before it')}</div><p class="mute">Drag to see the app before it.</p></article></div>` : one && a ? '<p class="mute" style="margin-top:16px">Nothing that a picture shows changed with it. That is why nobody noticed.</p>' : ''}
    ${strip()}<p style="margin-top:18px"><button data-broke="again">Look for something else</button> <button class="link" data-broke="undo">Take back the last answer</button></p>`);
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-broke]');
    if (!b) return;
    const [what2, n] = b.dataset.broke.split(' '),
      s = S?.[n];
    if (what2 === 'open') {
      at = null;
      return L.enter('broke');
    }
    if (what2 === 'start') return void start();
    if (what2 === 'again') {
      at = null;
      what = '';
      return draw();
    }
    if (what2 === 'undo') {
      marks = past.pop() ?? new Map();
      at = next() ?? -1;
      return draw();
    }
    if (what2 === 'revert') return void L.undo(s);
    if (what2 === 'fix') {
      const [lo] = edges(),
        was = S[lo];
      return L.wish({
        v: L.last,
        view: 0,
        box: null,
        kind: null,
        name: '',
        text: L.quiet(
          `${what || 'Something does not work any more. Say what it is.'}\n${was && marks.get(lo) === 'works' ? `It worked until “${was.title.slice(0, 200)}” (${was.sha.slice(0, 7)}). ` : ''}It is broken since “${s.title.slice(0, 200)}” (${s.sha.slice(0, 7)}).`
        )
      });
    }
    say(what2);
  });
  document.addEventListener('keydown', e => {
    if (e.target.id === 'brokew' && e.key === 'Enter') {
      e.preventDefault();
      void start();
    }
  });
  L.broke = {
    html: () =>
      !L.data.steps || vs().length < 2
        ? ''
        : '<section class="vows else"><h2>Something else does not work?</h2><p class="mute">Lookback cannot know whether a button does the right thing. Try a few versions, and find the change that broke it.</p><p style="margin-top:10px"><button data-broke="open">Find when it broke</button></p></section>'
  };
  L.room({
    name: 'broke',
    title: 'When did it break?',
    after: 'none',
    under: 'checkup',
    plain: true,
    has: D => D.steps,
    load: () => {
      if (L.now() !== 'broke' || at === null) S = null;
    },
    draw
  });
}
