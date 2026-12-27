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
    visitors: 'Everybody who opens your app can read it',
    everybody: 'Everybody can read it on GitHub',
    members: 'Everybody who can open the project on GitHub can read it'
  };
  const LEVEL = { critical: 'Very dangerous', high: 'Dangerous', medium: 'Less dangerous', low: 'Hardly dangerous' };
  const steps = l => [
    `Make a new key${l.renew ? ` <a target="_blank" rel="noopener" href="${esc(l.renew)}">here</a>` : ''}, and delete this one there. Until then it works for everybody who saw it.`,
    l.reach === 'visitors'
      ? 'Do not put the new one in the app. Whatever the app has, its visitors have too. A small server has to keep it and ask the service.'
      : 'Put the new one in the settings of your host, not in a file of the project.',
    l.past
      ? 'Then nothing else is left to do. The old one stays in the history, and opens nothing.'
      : 'Then ask your agent to take the old one out of the code.'
  ];
  /* This goes to an agent on this computer, and never into an issue: that would show everybody where to look. */
  const brief = l =>
    `A secret key is where people can read it: ${l.what} (${l.mask}), in ${l.file}${l.branch ? ` on the branch ${l.branch}` : ''}. ${REACH[l.reach]}.\n${l.past ? 'It is only in older commits by now.' : `Take it out of the code. ${l.reach === 'visitors' ? 'Call the service from a server function that reads the key from an environment variable, and let the app ask that function instead.' : 'Read it from an environment variable, and add files with such settings to .gitignore.'}`}\nI make a new key and delete this one myself. Do not write any key into a file of the project.`;
  const patch = p =>
    `${p.name} has a known security problem: ${p.what}. ${p.fixed ? `Update it to ${p.fixed} or newer, and check that the app still builds and works.` : 'There is no version yet that puts it right. Say whether the app can do without it.'}\n${p.url}`;
  function draw() {
    if (!G?.read)
      return L.put(
        '<h1>Safety</h1><p class="lead">Reading the code, its history and your website. This can take a minute…</p>'
      );
    const D = L.data,
      { leaks, settings, parts, keys } = G,
      names = settings.reduce((n, s) => n + s.names.length, 0),
      bad = leaks.filter(l => l.loud).length + (D.hidden ? 0 : names),
      inside = leaks.length + names,
      repo = `https://github.com/${esc(D.repo)}`;
    const leak = (l, i) =>
      `<li class="${l.loud ? 'loud' : ''}"><div><b>${esc(l.what)} <code>${esc(l.mask)}</code></b><p class="state">${esc(l.past ? (D.hidden ? `It is still in the history${l.gone ? `, although it was taken out on ${day(l.gone)}` : ''}` : `${REACH[l.reach]}, in the history${l.gone ? `, although it was taken out on ${day(l.gone)}` : ''}`) : REACH[l.reach])}.</p><p>Whoever has it can ${esc(l.can)}. It is in ${esc(l.file)}${l.branch ? `, on the branch “${esc(l.branch)}”` : ''}${l.since ? `, since ${day(l.since)}, with “${esc(l.since.title)}”` : ''}.</p><details><summary>What to do</summary><ol>${steps(
        l
      )
        .map(s => `<li>${s}</li>`)
        .join(
          ''
        )}</ol></details></div><div class="do"><button data-guard="leak ${i}">Copy for my agent</button></div></li>`;
    const part = (p, i) =>
      `<li class="${p.loud ? 'loud' : ''}"><div><b>${esc(p.name)}</b><p class="state">${LEVEL[p.level] ?? 'Dangerous'}${p.making ? ', but only used while the app is made. Visitors do not get it' : ''}.</p><p>${esc(p.what)}${p.more ? `. And ${p.more} more` : ''}. ${p.fixed ? `Version ${esc(p.fixed)} puts it right.` : 'Nobody has put it right yet.'}</p></div><div class="do">${p.pull ? `<button data-room="tryouts">See your app with the fix</button>` : `<button data-guard="part ${i}">Copy for my agent</button>`}<a class="btn" target="_blank" rel="noopener" href="${esc(p.url)}">Read more</a></div></li>`;
    const off = what =>
      `<p class="mute">GitHub could look for ${what} by itself, and it is turned off for this project. <a target="_blank" rel="noopener" href="${repo}/settings/security_analysis">Turn it on</a>, it costs nothing.</p>`;
    L.put(`<h1>${bad ? `Everybody can read ${count(bad, 'secret', 'secrets')}` : inside ? `${count(inside, 'secret is', 'secrets are')} in the code or its history` : parts.all.length ? `${count(parts.all.length, 'part has', 'parts have')} a known hole` : G.problem || G.blind.length ? 'Not everything could be read' : 'Nothing dangerous found'}</h1><p class="lead">${
      G.problem
        ? esc(G.problem)
        : `Lookback read ${[
            G.online && 'what your website sends to its visitors',
            !G.blind.includes('the code') && 'the code of today',
            !G.blind.includes('the history') && 'everything that was ever in it'
          ]
            .filter(Boolean)
            .join(', ')
            .replace(/, ([^,]*)$/, ' and $1')}.`
    } It knows the keys of the most common services, so this is no promise that nothing else is there. The keys stay on your computer, and you only see their beginning.${G.blind.length ? ` <b>It could not read ${esc(G.blind.join(', ').replace(/, ([^,]*)$/, ' and $1'))}</b>, so something may be there.` : ''}</p>
    ${leaks.length ? `<h2>Keys</h2><ul class="rows plain">${leaks.map(leak).join('')}</ul>` : ''}
    ${settings.length ? `<h2>Settings that belong nowhere near the code</h2><ul class="rows plain">${settings.map((s, i) => `<li><div><b>${esc(s.file)}</b><p>${D.hidden ? 'Everybody who can open the project can read' : 'Everybody can read'} ${esc(s.names.slice(0, 6).join(', '))}${s.names.length > 6 ? ` and ${s.names.length - 6} more` : ''}${s.since ? `, since ${day(s.since)}, with “${esc(s.since.title)}”` : ''}. Files like this one stay on your computer. Whatever is in it needs a new password or key.</p></div><div class="do"><button data-guard="file ${i}">Copy for my agent</button></div></li>`).join('')}</ul>` : ''}
    <h2>Parts with known holes</h2>${parts.state === 'off' ? off('holes in the parts your app is made of') : parts.state === 'closed' ? '<p class="mute">Only people who look after the project on GitHub can see these.</p>' : parts.all.length ? `<p class="mute">An app is made of many parts that others wrote. GitHub knows which ones have a problem.</p><ul class="rows plain">${parts.all.map(part).join('')}</ul>` : '<p class="mute">GitHub knows of none.</p>'}
    ${keys.state === 'on' && keys.all.length ? `<h2>Keys that GitHub found</h2><ul class="rows plain">${keys.all.map(k => `<li><div><b>${esc(k.name)}</b><p>Found on ${day(k)}.</p></div><div class="do"><a class="btn" target="_blank" rel="noopener" href="${esc(k.url)}">See it on GitHub</a></div></li>`).join('')}</ul>` : keys.state === 'off' && !D.hidden ? off('keys') : ''}
    <p style="margin-top:26px"><button data-guard="again"${G.busy ? ' disabled' : ''}>Look again</button></p>`);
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
            : `The file ${s.file} is in the project, and it has secrets in it: ${s.names.join(', ')}. Take it out of git without deleting it from my computer, add it to .gitignore, and add a file .env.example with the same names and no values.\nI change these passwords and keys myself, because the old ones stay in the history.`;
    L.say(
      await navigator.clipboard.writeText(text).then(
        () => 'Copied. Paste it into the chat with your agent. The key itself is not in it.',
        () => 'Your browser did not let Lookback copy it.'
      )
    );
  });
  L.room({
    name: 'guard',
    title: 'Safety',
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
