/* How heavy the app is: one bar for every version, the ones that made it heavier in red, and what weighs
   most today. It is a part of the check-up. */
{
  const L = window.lookback,
    { $, esc, day, count } = L;
  let all = [],
    drawn = -1;
  const vs = () => L.data.versions,
    size = n =>
      n >= 999_500
        ? `${(n / 1e6).toFixed(n >= 9_950_000 ? 0 : 1)}\u00a0MB`
        : `${Math.max(1, Math.round(n / 1000))}\u00a0KB`;
  /* A slow phone connection brings 1.6 megabits in a second. It is what tools for websites reckon with. */
  const wait = n => {
    const s = (n * 8) / 1.6e6;
    return s < 1 ? 'less than a second' : count(Math.round(s), 'second', 'seconds');
  };
  /* Round numbers for the lines behind the bars. */
  function steps(most) {
    const raw = most / 3,
      tens = 10 ** Math.floor(Math.log10(raw)),
      step = [1, 2, 2.5, 5, 10].map(k => k * tens).find(s => s >= raw);
    return Array.from({ length: Math.ceil(most / step) }, (_, i) => (i + 1) * step);
  }
  const KIND = { code: 'code', picture: 'image', font: 'font', other: 'other' };

  function html() {
    const S = all[L.view],
      now = S?.versions.findLast(Boolean);
    drawn = L.view;
    if (!now) return '';
    const list = S.versions,
      first = list.find(Boolean),
      most = Math.max(...list.map(w => w?.total ?? 0)),
      lines = steps(most),
      top = lines.at(-1),
      told = [...S.jumps]
        .sort((a, b) => Math.abs(b.by) - Math.abs(a.by))
        .slice(0, 5)
        .sort((a, b) => new Date(b.date) - new Date(a.date)),
      up = told.filter(j => j.by > 0).sort((a, b) => b.by - a.by),
      red = new Map(up.map(j => [j.version, j])),
      pc = n => (n / top) * 100,
      /* One line through all versions. It goes up or down at once, because a commit does too. */
      curve = list
        .map((w, i) => {
          if (!w) return '';
          const [x, y] = [i + 0.5, 100 - pc(w.total)],
            was = list[i - 1];
          return was ? `H${i}V${y}H${x}` : `M${x} ${y}`;
        })
        .join(''),
      runs = curve.split(/(?=M)/).filter(Boolean),
      under = runs
        .map(r => {
          const n = r.match(/-?[\d.]+/g);
          return `${r}V100H${n[0]}Z`;
        })
        .join('');
    const say = up[0],
      change =
        vs().length < 2
          ? ''
          : Math.abs(now.total - first.total) < now.total / 10
            ? ' About the same as in the first version.'
            : ` The first version was ${size(first.total)}.`;
    const story = j =>
      `${size(Math.abs(j.by))} ${j.by > 0 ? 'more' : 'less'}${j.file ? `, ${j.by > 0 ? (j.fresh ? 'from' : 'from a larger') : 'from a smaller'} ${j.file === 'The page itself' ? 'HTML' : j.file}` : ''}${j.unsure ? '. It may also come from the previous commit, which couldn’t be opened' : ''}`;
    return `<section class="heavy"><h2>Page weight</h2><p class="hero">${size(now.total)}</p><p class="lead">Download size of the first page.${change} About ${wait(now.total)} on a slow phone connection.${now.from === 'built' ? ' This build isn’t minified, so your live site is a bit smaller.' : ''}${S.mixed ? ' Some versions were measured on their deployment and others here, so only compare neighbors.' : ''}</p>
    ${vs().length > 1 ? `<div class="plot" role="group" aria-label="Page weight per version">${lines.map(n => `<i style="bottom:${pc(n)}%"><span>${size(n)}</span></i>`).join('')}<svg viewBox="0 0 ${list.length} 100" preserveAspectRatio="none" aria-hidden="true"><path class="area" d="${under}"/><path d="${curve}"/></svg><div class="bars">${list.map((w, i) => (w ? `<button data-bar="${i}" class="${red.has(i) ? 'red' : ''}" aria-label="${esc(`${day(vs()[i])}, ${vs()[i].title}: ${size(w.total)}`)}"><b style="height:${Math.max(0.8, pc(w.total))}%">${red.get(i) === say && say ? `<em>+${size(say.by)}</em>` : i === list.length - 1 && !red.has(i) ? `<em>${size(w.total)}</em>` : ''}</b></button>` : '<span></span>')).join('')}</div><div class="tip" hidden></div></div><p class="mute ends"><span>${day(vs()[0])}</span><span>${day(vs().at(-1))}</span></p>` : ''}
    ${told.length ? `<h3>Biggest changes</h3><ul class="jumps">${told.map(j => `<li><button data-jump="${j.version}"><span>${day(j)}</span><b>${esc(story(j))}</b><span>${esc(j.title)}</span></button></li>`).join('')}</ul>` : ''}
    <h3>Largest files</h3><ul class="files">${now.files.map(([name, n, kind]) => `<li><span>${esc(name === 'The page itself' ? 'HTML' : name)}</span><span class="mute">${KIND[kind]}</span><i><b style="width:${Math.max(1, (n / now.files[0][1]) * 100)}%"></b></i><span>${size(n)}</span></li>`).join('')}</ul>
    ${
      vs().length > 1
        ? `<details><summary>Show as table</summary><table><thead><tr><th>Date</th><th>Version</th><th>Weight</th><th>Files</th></tr></thead><tbody>${list
            .map((w, i) =>
              w
                ? `<tr><td>${day(vs()[i])}</td><td>${esc(vs()[i].title)}</td><td>${size(w.total)}</td><td>${w.count}</td></tr>`
                : ''
            )
            .reverse()
            .join('')}</tbody></table></details>`
        : ''
    }</section>`;
  }
  /* The words next to a bar, for those who point at it or walk there with the keyboard. */
  function tell(bar) {
    const tip = document.querySelector('.heavy .tip'),
      plot = tip?.parentNode;
    if (!tip) return;
    if (!bar) {
      tip.hidden = true;
      return;
    }
    const i = +bar.dataset.bar,
      w = all[L.view].versions[i],
      b = document.createElement('b'),
      p = document.createElement('span'),
      q = document.createElement('span');
    b.textContent = size(w.total);
    p.textContent = `${day(vs()[i])}: ${vs()[i].title}`;
    q.textContent = `Largest: ${w.files
      .slice(0, 2)
      .map(f => `${f[0]} (${size(f[1])})`)
      .join(', ')}`;
    tip.replaceChildren(b, p, q);
    tip.hidden = false;
    const r = plot.getBoundingClientRect(),
      at = bar.getBoundingClientRect(),
      x = at.left + at.width / 2 - r.left;
    tip.style.left = `${Math.max(0, Math.min(x - tip.offsetWidth / 2, r.width - tip.offsetWidth))}px`;
  }
  const bar = e => e.target.closest?.('[data-bar]');
  document.addEventListener('pointerover', e => {
    if (bar(e)) tell(bar(e));
    else if (e.target.closest?.('.plot') === null) tell(null);
  });
  document.addEventListener('focusin', e => tell(bar(e)));
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-bar],[data-jump]');
    if (!b) return;
    const v = vs()[b.dataset.bar ?? b.dataset.jump];
    L.enter('history');
    L.go(L.view, v);
  });
  L.heavy = {
    html,
    ready() {},
    moved: () => drawn !== L.view,
    async load() {
      all = await Promise.all(
        L.data.views.map((_, i) =>
          fetch(`/api/weight?view=${i}`)
            .then(r => r.json())
            .catch(() => null)
        )
      );
    }
  };
}
