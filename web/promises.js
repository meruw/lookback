/* What must stay: a person points at a thing in the history and says that it must not get lost. The check-up
   shows what became of it. */
{
  const L = window.lookback,
    { $, esc, count, day } = L;
  let P = null,
    problem = null,
    mine = null;
  document.body.insertAdjacentHTML(
    'beforeend',
    `<dialog id="vow" aria-labelledby="vowt"><h2 id="vowt"></h2><p>Lookback looks for it in every new version, in every try-out and on every pull request, and says so when it would be lost.</p>
  <form method="dialog" style="display:block;margin:0"><label class="opt" id="vowa"><input type="checkbox" id="vowtop"><b>Without scrolling</b><span>It has to be on the first screen, with nothing in front of it.</span></label><label class="opt"><input type="checkbox" id="vowwords"><b>With exactly these words</b><span>Otherwise it may be reworded, as long as it is still the same thing.</span></label>
  <p class="mute" id="vown" style="margin:12px 0 0"></p><div style="display:flex;flex-direction:row-reverse;gap:8px;margin-top:18px"><button value="yes" class="main">It must stay</button><button value="no" formnovalidate>Cancel</button></div></form></dialog>`
  );
  const vs = () => L.data.versions,
    page = view => L.data.views[view].name,
    of = (kind, name, view) => {
      const here = P?.filter(p => p.kind === kind && p.page === page(view)) ?? [];
      return here.find(p => p.name === name) ?? here.find(p => p.says === name);
    };

  /* The buttons under the life of a thing. The history asks for them whenever it draws itself. */
  function buttons(life, i) {
    if (!P || !life?.kind || life.kind === 'words' || !life.name || !L.data.ready || L.compares()) return null;
    const name = life.at.slice(0, i + 1).findLast(p => p?.name !== undefined)?.name ?? life.name,
      there = of(life.kind, name, L.view),
      box = life.at[i];
    mine = box && { sha: vs()[i].sha, view: L.view, box: [...box], name, kind: life.kind };
    /* It has other words now. People can say that those are the right ones. */
    const anew =
      there && there.name !== name && mine && L.data.restores
        ? ` It was called “${esc(there.name.length > 40 ? `${there.name.slice(0, 39)}…` : there.name)}” then. <button class="link" data-vow="make ${esc(there.id)}">Keep the new words</button>`
        : '';
    if (there)
      return {
        note: `<p class="mute" style="margin:0">${there.state === 'broken' ? 'You said that this must stay, and it did not.' : 'You said that this must stay.'} <button class="link" data-vow="see">See it in the check-up</button>${anew}</p>`
      };
    return mine && L.data.restores ? { button: '<button data-vow="make">This must stay</button>' } : null;
  }
  const WORD = { button: 'Button', field: 'Field', heading: 'Title', link: 'Link', picture: 'Picture', text: 'Text' };
  function make(instead) {
    const V = L.data.views[mine.view],
      up = mine.box[1] + Math.min(mine.box[3], 40) <= V.height;
    $('vowt').textContent =
      `${WORD[mine.kind]} “${mine.name.length > 60 ? `${mine.name.slice(0, 59)}…` : mine.name}” must stay`;
    $('vowtop').checked = up && /button|field/.test(mine.kind);
    $('vowtop').disabled = !up;
    $('vowa').classList.toggle('off', !up);
    $('vowwords').checked = false;
    $('vown').textContent =
      `It is kept on GitHub with ${L.data.repo}, away from the code.${new Set(L.data.views.map(v => v.screen)).size > 1 ? ' If it is there on a computer and on a phone, it has to stay on both, and without scrolling where that is so today.' : ''}`;
    $('vow').returnValue = 'no';
    $('vow').showModal();
    $('vow').onclose = async () => {
      if ($('vow').returnValue !== 'yes') return;
      const got = await L.post('/api/promises', {
        sha: mine.sha,
        view: mine.view,
        box: mine.box,
        top: $('vowtop').checked,
        words: $('vowwords').checked,
        ...(instead && { instead })
      });
      if (got.why) return L.say(got.why);
      await load();
      L.history();
      L.redraw();
      L.say('Lookback keeps an eye on it from now on.');
    };
  }
  async function load() {
    const got = await fetch('/api/promises')
      .then(r => r.json())
      .catch(() => ({ why: 'Lookback did not answer.' }));
    const first = !P;
    P = got.promises ?? P ?? [];
    problem = got.why ?? null;
    if (first) L.history();
  }

  function html() {
    if (!P) return '';
    const can = L.data.restores,
      row = (p, n) => {
        const text =
          p.state === 'broken'
            ? `Not since ${day(p.since)}, with “${p.since.title}”: ${p.why}.`
            : p.state === 'unsure'
              ? p.why
              : p.back
                ? `There again since ${day(p.back)}, with “${p.back.title}”.`
                : `In every version since ${day(p.from)}.`;
        return `<li class="${p.state === 'broken' ? 'loud' : ''}"><div class="see">${p.view !== null && p.box && p.shown !== null && p.box[1] + p.box[3] / 2 < L.endOf(p.shown, p.view) ? `<canvas data-pr="${n}"></canvas>` : 'No picture'}</div><div><b>${esc(p.text)}</b><p class="state">${esc(text)}</p>${p.says && p.state === 'kept' ? `<p>It says “${esc(p.says)}” now.</p>` : ''}</div><div class="do">${p.state === 'broken' ? `<button data-vow="where ${n}">See where it was lost</button>${L.data.wishes ? `<button data-vow="fix ${n}">Ask for a fix</button>` : ''}` : ''}${can ? `<button data-vow="drop ${n}">It may go</button>` : ''}</div></li>`;
      };
    return `<section class="vows"><h2>What must stay</h2>${problem ? `<p class="mute">${esc(problem)}</p>` : ''}${P.length ? `<ul class="rows">${P.map(row).join('')}</ul>` : `<p class="mute">${can ? 'Nothing yet. In the history, click on a button that people cannot do without, and choose “This must stay”. When an agent takes it away, you see it here, and GitHub shows it on the pull request.' : `Nothing yet. ${esc(L.off())}`}</p>`}</section>`;
  }
  function ready() {
    for (const c of document.querySelectorAll('#room canvas[data-pr]')) {
      const p = P[c.dataset.pr];
      void L.piece(c, vs()[p.shown].sha, p.view, p.box, L.endOf(p.shown, p.view));
    }
  }
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-vow]');
    if (!b) return;
    const [what, n] = b.dataset.vow.split(' '),
      p = P[n];
    if (what === 'make') return make(n);
    if (what === 'see') return L.enter('checkup');
    if (what === 'where') {
      L.enter('history');
      return L.go(p.view, vs()[p.version]);
    }
    if (what === 'fix')
      return L.wish({
        v: vs()[p.shown],
        view: p.view,
        box: p.box,
        kind: p.kind,
        name: p.says ?? p.name,
        text: L.quiet(
          `Bring this back: ${p.text}.\nIt must stay, but ${p.why} since “${p.since.title.slice(0, 200)}” (${p.since.sha.slice(0, 7)}).`
        )
      });
    b.disabled = true;
    const got = await L.post('/api/promises', { forget: p.id });
    if (got.why) L.say(got.why);
    await load();
    L.redraw();
  });
  L.vow = buttons;
  L.promises = { html, ready, load, broken: () => P?.filter(p => p.state === 'broken').length ?? 0 };
}
