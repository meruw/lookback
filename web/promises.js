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
    `<dialog id="vow" aria-labelledby="vowt"><h2 id="vowt"></h2><p>You’ll get a warning if a new version, a branch or a pull request removes it.</p>
  <form method="dialog" style="display:block;margin:0"><label class="opt" id="vowa"><input type="checkbox" id="vowtop"><b>Visible without scrolling</b></label><label class="opt"><input type="checkbox" id="vowwords"><b>Exact text</b><span>Otherwise the text can change.</span></label>
  <p class="mute" id="vown" style="margin:12px 0 0"></p><div style="display:flex;flex-direction:row-reverse;gap:8px;margin-top:18px"><button value="yes" class="main">Mark as required</button><button value="no" formnovalidate>Cancel</button></div></form></dialog>`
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
        ? ` It was “${esc(there.name.length > 40 ? `${there.name.slice(0, 39)}…` : there.name)}” then. <button class="link" data-vow="make ${esc(there.id)}">Use the new text</button>`
        : '';
    if (there)
      return {
        note: `<p class="mute" style="margin:0">${there.state === 'broken' ? 'This required element is missing.' : 'This element is required.'} <button class="link" data-vow="see">View in check-up</button>${anew}</p>`
      };
    return mine && L.data.restores ? { button: '<button data-vow="make">Mark as required</button>' } : null;
  }
  const WORD = { button: 'Button', field: 'Field', heading: 'Title', link: 'Link', picture: 'Image', text: 'Text' };
  function make(instead) {
    const V = L.data.views[mine.view],
      up = mine.box[1] + Math.min(mine.box[3], 40) <= V.height;
    $('vowt').textContent =
      `${WORD[mine.kind]} “${mine.name.length > 60 ? `${mine.name.slice(0, 59)}…` : mine.name}” is required`;
    $('vowtop').checked = up && /button|field/.test(mine.kind);
    $('vowtop').disabled = !up;
    $('vowa').classList.toggle('off', !up);
    $('vowwords').checked = false;
    $('vown').textContent =
      `Saved in ${L.data.repo} on GitHub, outside your branches.${new Set(L.data.views.map(v => v.screen)).size > 1 ? ' Applies to desktop and phone if it’s on both.' : ''}`;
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
      L.say('Marked as required.');
    };
  }
  async function load() {
    const got = await fetch('/api/promises')
      .then(r => r.json())
      .catch(() => ({ why: 'Lookback didn’t respond.' }));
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
            ? `Missing since ${day(p.since)}, in “${p.since.title}”: ${p.why}.`
            : p.state === 'unsure'
              ? p.why
              : p.back
                ? `Restored on ${day(p.back)}, in “${p.back.title}”.`
                : `In every version since ${day(p.from)}.`;
        return `<li class="${p.state === 'broken' ? 'loud' : ''}"><div class="see">${p.view !== null && p.box && p.shown !== null && p.box[1] + p.box[3] / 2 < L.endOf(p.shown, p.view) ? `<canvas data-pr="${n}"></canvas>` : 'No screenshot'}</div><div><b>${esc(p.text)}</b><p class="state">${esc(text)}</p>${p.says && p.state === 'kept' ? `<p>Current text: “${esc(p.says)}”</p>` : ''}</div><div class="do">${p.state === 'broken' ? `<button data-vow="where ${n}">View commit</button>${L.data.wishes ? `<button data-vow="fix ${n}">Request a fix</button>` : ''}` : ''}${can ? `<button data-vow="drop ${n}">Remove</button>` : ''}</div></li>`;
      };
    return `<section class="vows"><h2>Required elements</h2>${problem ? `<p class="mute">${esc(problem)}</p>` : ''}${P.length ? `<ul class="rows">${P.map(row).join('')}</ul>` : `<p class="mute">${can ? 'None yet. Click an element in the history and choose “Mark as required”.' : `None yet. ${esc(L.off())}`}</p>`}</section>`;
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
          `Bring this back: ${p.text}.\nIt’s a required element, but ${p.why} since “${p.since.title.slice(0, 200)}” (${p.since.sha.slice(0, 7)}).`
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
