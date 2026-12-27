/* What strangers could do harm with: keys that people can read, and parts of the app with known holes. */
{
  const L = window.lookback,
    { esc, count, day } = L;
  let G = null,
    asking = false;
  async function ask(again) {
    if (asking) return;
    asking = true;
    try {
      for (let first = again; ; first = false) {
        const got = await L.get(`/api/guard${first ? '?again=1' : ''}`);
        if (got.why) {
          G ??= {
            read: true,
            problem: got.why,
            leaks: [],
            settings: [],
            parts: { state: 'closed', all: [] },
            keys: { state: 'closed', all: [] },
            blind: []
          };
          L.redraw();
          break;
        }
        G = got;
        L.redraw();
        if (!got.busy) break;
        await new Promise(done => setTimeout(done, 900));
      }
    } finally {
      asking = false;
    }
  }
  const REACH = {
    visitors: 'Visible to anyone who opens your app',
    everybody: 'Public on GitHub',
    members: 'Visible to anyone with access to the repo'
  };
  const LEVEL = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' };
  const steps = l => [
    `Create a new key${l.renew ? ` <a target="_blank" rel="noopener" href="${esc(l.renew)}">here</a>` : ''} and delete this one.`,
    l.reach === 'visitors'
      ? 'Don’t put the new key in the app. Call the service from a server instead.'
      : 'Add the new key to your host’s environment variables, not to a file in the repo.',
    l.past ? 'That’s all. The old key stays in the history but no longer works.' : 'Remove the old key from the code.'
  ];
  /* This goes to an agent on this computer, and never into an issue: that would show everybody where to look. */
  const brief = l =>
    `A secret key is exposed: ${l.what} (${l.mask}), in ${l.file}${l.branch ? ` on the branch ${l.branch}` : ''}. ${REACH[l.reach]}.\n${l.past ? 'It’s only in older commits now.' : `Remove it from the code. ${l.reach === 'visitors' ? 'Call the service from a server function that reads the key from an environment variable, and let the app ask that function instead.' : 'Read it from an environment variable, and add files with such settings to .gitignore.'}`}\nI make a new key and delete this one myself. Do not write any key into a file of the project.`;
  const patch = p =>
    `${p.name} has a known security problem: ${p.what}. ${p.fixed ? `Update it to ${p.fixed} or newer, and check that the app still builds and works.` : 'There’s no fixed version yet. Check if the app can work without it.'}\n${p.url}`;
  function draw() {
    if (!G?.read)
      return L.put(
        '<h1>Security</h1><p class="lead">Checking the code, its history and your live site. This can take a minute…</p>'
      );
    const D = L.data,
      { leaks, settings, parts, keys } = G,
      names = settings.reduce((n, s) => n + s.names.length, 0),
      bad = leaks.filter(l => l.loud).length + (D.hidden ? 0 : names),
      inside = leaks.length + names,
      repo = `https://github.com/${esc(D.repo)}`;
    const leak = (l, i) =>
      `<li class="${l.loud ? 'loud' : ''}"><div><b>${esc(l.what)} <code>${esc(l.mask)}</code></b><p class="state">${esc(l.past ? (D.hidden ? `In the history${l.gone ? `, removed from the code on ${day(l.gone)}` : ''}` : `${REACH[l.reach]}, in the history${l.gone ? `, removed from the code on ${day(l.gone)}` : ''}`) : REACH[l.reach])}.</p><p>Anyone who finds it can ${esc(l.can)}. Found in ${esc(l.file)}${l.branch ? `, on the branch “${esc(l.branch)}”` : ''}${l.since ? `, since ${day(l.since)}, in “${esc(l.since.title)}”` : ''}.</p><details><summary>What to do</summary><ol>${steps(
        l
      )
        .map(s => `<li>${s}</li>`)
        .join('')}</ol></details></div><div class="do"><button data-guard="leak ${i}">Copy prompt</button></div></li>`;
    const part = (p, i) =>
      `<li class="${p.loud ? 'loud' : ''}"><div><b>${esc(p.name)}</b><p class="state">${LEVEL[p.level] ?? 'High'} severity${p.making ? ', only used during development' : ''}.</p><p>${esc(p.what)}${p.more ? `. And ${p.more} more` : ''}. ${p.fixed ? `Fixed in ${esc(p.fixed)}.` : 'No fix yet.'}</p></div><div class="do">${p.pull ? `<button data-room="tryouts">Preview the fix</button>` : `<button data-guard="part ${i}">Copy prompt</button>`}<a class="btn" target="_blank" rel="noopener" href="${esc(p.url)}">Read more</a></div></li>`;
    const off = what =>
      `<p class="mute">GitHub can also check for ${what}, but it’s off for this repo. <a target="_blank" rel="noopener" href="${repo}/settings/security_analysis">Turn it on</a> for free.</p>`;
    L.put(`<h1>${bad ? `${count(bad, 'exposed secret', 'exposed secrets')}` : inside ? `${count(inside, 'secret', 'secrets')} in the code or its history` : parts.all.length ? count(parts.all.length, 'vulnerable package', 'vulnerable packages') : G.problem || G.blind.length ? 'Not everything could be checked' : 'No problems found'}</h1><p class="lead">${
      G.problem
        ? esc(G.problem)
        : `Checked ${[
            G.online && 'your live site',
            !G.blind.includes('the code') && 'the code',
            !G.blind.includes('the history') && 'the full history'
          ]
            .filter(Boolean)
            .join(', ')
            .replace(/, ([^,]*)$/, ' and $1')}.`
    } Only keys from common services are recognized. Keys never leave your computer.${G.blind.length ? ` <b>Couldn’t check ${esc(G.blind.join(', ').replace(/, ([^,]*)$/, ' and $1'))}</b>.` : ''}</p>
    ${leaks.length ? `<h2>Keys</h2><ul class="rows plain">${leaks.map(leak).join('')}</ul>` : ''}
    ${settings.length ? `<h2>Settings files</h2><ul class="rows plain">${settings.map((s, i) => `<li><div><b>${esc(s.file)}</b><p>${D.hidden ? 'Anyone with access to the repo can read' : 'Anyone can read'} ${esc(s.names.slice(0, 6).join(', '))}${s.names.length > 6 ? ` and ${s.names.length - 6} more` : ''}${s.since ? `, since ${day(s.since)}, in “${esc(s.since.title)}”` : ''}. Remove the file from git and replace these passwords and keys.</p></div><div class="do"><button data-guard="file ${i}">Copy prompt</button></div></li>`).join('')}</ul>` : ''}
    <h2>Vulnerable packages</h2>${parts.state === 'off' ? off('vulnerable packages') : parts.state === 'closed' ? '<p class="mute">Only maintainers can see these.</p>' : parts.all.length ? `<ul class="rows plain">${parts.all.map(part).join('')}</ul>` : '<p class="mute">None found by GitHub.</p>'}
    ${keys.state === 'on' && keys.all.length ? `<h2>Found by GitHub</h2><ul class="rows plain">${keys.all.map(k => `<li><div><b>${esc(k.name)}</b><p>Found on ${day(k)}.</p></div><div class="do"><a class="btn" target="_blank" rel="noopener" href="${esc(k.url)}">View on GitHub</a></div></li>`).join('')}</ul>` : keys.state === 'off' && !D.hidden ? off('keys') : ''}
    <p style="margin-top:26px"><button data-guard="again"${G.busy ? ' disabled' : ''}>Check again</button></p>`);
  }
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-guard]');
    if (!b) return;
    const [what, n] = b.dataset.guard.split(' ');
    if (what === 'again') return void ask(true);
    const s = G.settings[n],
      text =
        what === 'leak'
          ? brief(G.leaks[n])
          : what === 'part'
            ? patch(G.parts.all[n])
            : `The file ${s.file} is in the repo and contains secrets: ${s.names.join(', ')}. Remove it from git without deleting it from my computer, add it to .gitignore, and add a file .env.example with the same names and no values.\nI’ll replace these passwords and keys myself, because the old ones stay in the history.`;
    L.say(
      await navigator.clipboard.writeText(text).then(
        () => 'Copied without the key. Paste it into your agent’s chat.',
        () => 'Copying was blocked by the browser.'
      )
    );
  });
  L.room({
    name: 'guard',
    title: 'Security',
    after: 'checkup',
    plain: true,
    has: D => D.guard,
    count: () =>
      G ? G.leaks.filter(l => l.loud).length + G.parts.all.filter(p => p.loud).length + G.settings.length : 0,
    loud: () => G?.leaks.some(l => l.loud) || G?.parts.all.some(p => p.loud),
    load: () => void ask(),
    enter: () => {
      if (!G?.read) void ask();
    },
    draw
  });
}
