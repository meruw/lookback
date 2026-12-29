/* GitHub Action: what GitHub can do by itself with Lookback, and a button for each. */
{
  const L = window.lookback,
    { $, esc } = L,
    TEXT = {
      looks: [
        'Screenshots on pull requests',
        'Each pull request gets a comment with before and after screenshots. A check fails if it removes a required element.'
      ],
      week: [
        'Weekly summary',
        'Every Monday, an issue lists what changed. GitHub emails it to everyone who watches the repo. Weeks without visible changes are skipped.'
      ],
      picture: [
        'README screenshot',
        'Every push updates a screenshot of your app on a branch called lookback. The line for your README is in the ⋯ menu, under README screenshot.'
      ]
    };
  let all = null,
    problem = null,
    busy = false;
  document.body.insertAdjacentHTML(
    'beforeend',
    `<dialog id="duty" aria-labelledby="dutyt"><h2 id="dutyt"></h2><p id="dutyn"></p><details id="dutyd"><summary>Show the file</summary><pre id="dutyf" tabindex="0"></pre></details><p class="mute" id="dutym"></p><form method="dialog"><button value="no" autofocus>Cancel</button><button value="yes" class="main" id="dutyy"></button></form></dialog>`
  );
  async function load() {
    const got = await L.get('/api/duties');
    problem = got.why ?? null;
    all = got.duties ?? all;
    L.redraw();
  }
  function draw() {
    if (!all)
      return L.put(`<h1>GitHub Action</h1><p class="lead">${problem ? esc(problem) : 'Reading your workflows…'}</p>`);
    const can = L.data.restores;
    L.put(
      `<h1>GitHub Action</h1><p class="lead">GitHub can run Lookback for you, also when your computer is off.</p>
    <ul class="rows plain">${all
      .map(d => {
        const [title, text] = TEXT[d.id];
        return `<li><div><b>${title}</b><p>${text}</p>${d.path ? `<p class="mute">On, in <a target="_blank" rel="noopener" href="${esc(d.url)}">${esc(d.path)}</a></p>` : ''}</div><div class="do">${
          d.path && !d.ours
            ? ''
            : `<button data-duty="${d.id}"${can && !busy ? '' : ' disabled'} aria-label="Turn ${d.path ? 'off' : 'on'}: ${title}">Turn ${d.path ? 'off' : 'on'}</button>`
        }</div></li>`;
      })
      .join('')}</ul>
    <p class="mute" style="margin-top:22px">${can ? '' : `${esc(L.off())} `}${L.data.hidden ? 'In a private repo, this uses your GitHub Actions minutes. ' : ''}<a target="_blank" rel="noopener" href="https://lookback.meruw.dev/guide/action/">More options</a></p>`
    );
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-duty]'),
      d = b && all.find(d => d.id === b.dataset.duty);
    if (!d || busy) return;
    const on = !d.path,
      title = TEXT[d.id][0],
      head = L.data.commits.at(-1);
    $('dutyt').textContent = `Turn ${on ? 'on' : 'off'} “${title}”?`;
    $('dutyn').textContent = on
      ? `This adds a file to ${L.data.branch} in ${L.data.repo}. You can turn it off again.`
      : `This removes ${d.path} from ${L.data.branch}.`;
    $('dutyd').hidden = !on;
    $('dutyd').open = false;
    $('dutyf').textContent = d.file;
    $('dutym').textContent = 'If the repo deploys automatically, your live site will deploy again without changes.';
    $('dutyy').textContent = `Turn ${on ? 'on' : 'off'}`;
    $('duty').returnValue = 'no';
    $('duty').showModal();
    $('duty').onclose = async () => {
      if ($('duty').returnValue !== 'yes') return;
      busy = true;
      L.redraw();
      L.say(on ? 'Turning it on…' : 'Turning it off…', false, true);
      const got = await L.post('/api/duties', { id: d.id, on, head });
      busy = false;
      L.say(got.why ?? (on ? `${title}: on.` : `${title}: off.`));
      if (!got.why) await L.reload();
      void load();
    };
  });
  L.room({
    name: 'duties',
    title: 'GitHub Action',
    after: 'news',
    plain: true,
    has: D => D.duties,
    load: () => void load(),
    draw
  });
}
