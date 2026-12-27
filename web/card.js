/* How people meet the app before they open it: in a tab, on Google, in a chat and on the screen of a phone. */
{
  const L = window.lookback,
    { $, esc, count, day } = L;
  let C = null,
    address = null,
    problem = null,
    which = 0,
    busy = false,
    made = null;
  const vs = () => L.data.versions,
    host = url => {
      try {
        return new URL(url).host.replace(/^www\./, '');
      } catch {
        return null;
      }
    },
    short = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
  const GLOBE =
    '<svg viewBox="0 0 16 16" class="globe" aria-hidden="true"><circle cx="8" cy="8" r="6.500"/><path d="M1.500 8h13M8 1.500c4 4 4 9 0 13M8 1.500c-4 4-4 9 0 13"/></svg>';
  async function load() {
    const got = await fetch('/api/cards')
      .then(r => r.json())
      .catch(() => ({ why: 'Lookback did not answer.' }));
    C = got.cards ?? C ?? [];
    address = got.address ?? null;
    problem = got.why ?? null;
    which = Math.min(which, Math.max(0, C.length - 1));
    L.redraw();
  }
  document.body.insertAdjacentHTML(
    'beforeend',
    `<dialog id="call" aria-labelledby="callt"><h2 id="callt"></h2><form method="dialog" style="display:block;margin:0"><label for="calli" class="mute" id="calll"></label><textarea id="calli" maxlength="300" rows="2"></textarea><img id="callp" alt="The picture that chats would show" hidden><p class="mute" id="calln" role="status"></p><div class="ends2"><button value="no" formnovalidate>Cancel</button><button type="button" class="main" id="cally">Show me</button></div></form></dialog>`
  );
  let what = 'title';
  async function open(next) {
    what = next;
    const { card, view } = C[which],
      input = what !== 'picture';
    $('callt').textContent = {
      title: 'What is it called?',
      about: 'What is it, in a sentence or two?',
      picture: 'A picture for chats'
    }[what];
    $('calll').textContent = {
      title: 'This is what people see in the tab, on Google and in chats',
      about: 'This is what Google and chats show below the name',
      picture: 'This is what a link to your app would show'
    }[what];
    $('calli').hidden = !input;
    $('callp').hidden = input;
    $('callp').removeAttribute('src');
    $('cally').disabled = !input;
    made = null;
    $('calli').value = what === 'title' ? card.tab || card.title : card.about || card.share.about;
    hint();
    $('call').returnValue = 'no';
    $('call').showModal();
    if (input) {
      $('calli').focus();
      $('calli').select();
      return;
    }
    $('calln').textContent = 'Drawing it…';
    const r = await fetch(`/api/banner.jpg?view=${view}`, { headers: { 'x-lookback-key': L.data.key } }).catch(
      () => null
    );
    if (!r?.ok) {
      $('calln').textContent = 'The picture could not be drawn.';
      return;
    }
    const file = new FileReader();
    file.onload = () => {
      made = file.result;
      $('callp').src = made;
      $('cally').disabled = false;
      $('calln').textContent = 'It is added to your app as share.jpg, and the page tells chats where it is.';
    };
    file.readAsDataURL(await r.blob());
  }
  /* Google cuts what is longer, more or less at these lengths. */
  function hint() {
    if (what === 'picture') return;
    const n = $('calli').value.trim().length,
      most = what === 'title' ? 60 : 155;
    $('calln').textContent =
      n > most
        ? `${n} letters. Google shows about ${most} and cuts off the rest.`
        : `${count(n, 'letter', 'letters')} of about ${most} that Google shows.`;
  }
  $('calli').addEventListener('input', hint);
  $('cally').addEventListener('click', async () => {
    const text = $('calli').value.replace(/\s+/g, ' ').trim(),
      at = L.data.commits.at(-1),
      c = C[which];
    if (busy || (what !== 'picture' && !text)) return;
    busy = true;
    $('cally').disabled = true;
    $('calln').textContent = 'Changing it on a copy, and looking at the result…';
    const got = await L.post('/api/edit', {
      what,
      view: c.view,
      head: at,
      ...(what === 'picture' ? { data: made } : { text })
    });
    busy = false;
    $('cally').disabled = false;
    if (got.why) {
      $('calln').textContent = got.why;
      return;
    }
    $('call').close();
    const now = { ...c.card, share: { ...c.card.share } },
      images = { ...c.images };
    if (what === 'title') {
      now.tab = now.title = text;
      now.share.title &&= text;
    } else if (what === 'about') {
      now.about = text;
      now.share.about &&= text;
    } else {
      now.share.picture = { url: 'share.jpg', here: 'share.jpg' };
      images.picture = made;
    }
    L.offer(got, at, {
      view: c.view,
      title: `${got.title}?`,
      yes: 'Keep it',
      alt: '',
      done: 'People see it as soon as your app is published. Chats may remember the old one for some days.',
      instead: `<div class="meets small">${tab(now, images)}${chat(now, images)}</div>`
    });
  });
  const icon = (images, card) => (images.icon && card.icon ? `<img src="${esc(images.icon)}" alt="">` : GLOBE);
  const tab = (card, images) =>
    `<figure><div class="browser"><span class="t">${icon(images, card)}<b>${esc(short(card.tab || card.title || host(address) || 'index.html', 30))}</b><i>×</i></span><span class="t off"></span></div><figcaption>In a tab</figcaption></figure>`;
  const google = (card, images) =>
    `<figure><div class="google">${card.hidden ? '<p class="mute">Google is asked to leave this page out.</p>' : `<span class="who">${icon(images, card)}<span>${esc(host(address) ?? 'your-app.com')}</span></span><b>${esc(short(card.title || card.tab || host(address) || 'Untitled', 60))}</b><p>${card.about ? esc(short(card.about, 155)) : '<em>Google picks some words of the page.</em>'}</p>`}</div><figcaption>On Google</figcaption></figure>`;
  function chat(card, images) {
    const p = card.share.picture,
      name = card.share.title || card.title,
      about = card.share.about || card.about;
    return `<figure><div class="chat"><div class="bubble">${p ? (images.picture ? `<img src="${esc(images.picture)}" alt="The picture of the link">` : `<div class="no">${p.here === null && host(p.url) && host(p.url) !== host(address) && !/^(localhost|127\.)/.test(host(p.url)) ? `A picture from ${esc(host(p.url))}` : 'No picture arrives'}</div>`) : ''}<div class="about"><b>${esc(short(name || host(address) || 'your-app.com', 65))}</b>${about ? `<p>${esc(short(about, 110))}</p>` : ''}<span>${esc(host(address) ?? 'your-app.com')}</span></div><a>${esc(address ?? 'https://your-app.com')}</a></div></div><figcaption>In a chat</figcaption></figure>`;
  }
  const phone = (card, images) => {
    const name = card.name || card.tab || card.title || 'App',
      at = images.touch ?? images.icon;
    return `<figure><div class="home"><span class="app">${at ? `<img src="${esc(at)}" alt="">` : `<i>${esc(name.slice(0, 1).toUpperCase())}</i>`}<b>${esc(short(name, 12))}</b></span><span class="app ghost"></span><span class="app ghost"></span><span class="app ghost"></span></div><figcaption>On the screen of a phone</figcaption></figure>`;
  };
  const HAND = {
    title: 'title',
    tool: 'title',
    late: 'title',
    about: 'about',
    picture: 'picture',
    gone: 'picture',
    relative: 'picture',
    home: 'picture',
    small: 'picture',
    heavy: 'picture'
  };
  function draw() {
    if (!C) return L.put('<h1>When shared</h1><p class="lead">Looking at how your app introduces itself…</p>');
    if (!C.length)
      return L.put(`<h1>When shared</h1><p class="lead">${esc(problem ?? 'There is no page to look at.')}</p>`);
    const c = C[which],
      { card, images, remarks } = c,
      n = remarks.length,
      D = L.data,
      since = r => (r.always ? 'From the start.' : `Since ${day(r.since)}, with “${r.since.title}”.`);
    const row = (r, i) => {
      const hand = r.kind === 'tool' && /icon/.test(r.text) ? null : HAND[r.kind];
      return `<li class="${r.loud ? 'loud' : ''}"><div><b>${esc(r.text)}</b><p>${esc(r.why)}</p><p>${esc(since(r))}</p></div><div class="do">${D.edits && hand ? `<button class="main" data-card="hand ${hand}">${hand === 'picture' ? 'Make a picture' : 'Write it here'}</button>` : ''}${D.wishes ? `<button data-card="fix ${i}">Ask for a fix</button>` : ''}</div></li>`;
    };
    const past = (title, all, say) =>
      all.length > 1
        ? `<div><h2>${title}</h2><ul>${all
            .slice(0, 12)
            .map(
              p => `<li><button data-card="at ${p.version}"><span>${day(p.since)}</span>${say(p.value)}</button></li>`
            )
            .join('')}</ul></div>`
        : '';
    L.put(`<h1>${n ? `${count(n, 'thing people see', 'things people see')} before they open it ${n === 1 ? 'is' : 'are'} not right` : 'It introduces itself well'}</h1><p class="lead">This is how people meet your app: when somebody sends a link to it, finds it, or keeps it open.${address ? '' : ' Lookback does not know where your app is. Write its address in the room Online, or in the About box on GitHub.'}</p>
    ${C.length > 1 ? `<p class="when"><label for="cpage" class="mute">Page</label><select id="cpage">${C.map((o, i) => `<option value="${i}"${i === which ? ' selected' : ''}>${esc(o.name)}</option>`).join('')}</select></p>` : ''}
    <div class="meets">${tab(card, images)}${google(card, images)}${chat(card, images)}${phone(card, images)}</div>
    ${n ? `<ul class="rows plain">${remarks.map(row).join('')}</ul>` : ''}
    <p class="hand2">${D.edits ? '<button data-card="hand title">Change the name</button> <button data-card="hand about">Change what it says</button> <button data-card="hand picture">Make a picture</button>' : esc(L.off())}</p>
    <div class="lists">${past('What it was called', c.titles, v => (v ? esc(v) : '<em>nothing</em>'))}${past('Its pictures for chats', c.pictures, v => (v ? esc(short(v, 80)) : '<em>none</em>'))}</div>`);
  }
  document.addEventListener('change', e => {
    if (e.target.id === 'cpage') {
      which = +e.target.value;
      draw();
    }
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-card]');
    if (!b) return;
    const [what, n] = b.dataset.card.split(' '),
      c = C[which];
    if (what === 'hand') return void open(n);
    if (what === 'at') {
      L.enter('history');
      return L.go(c.view, vs()[n]);
    }
    const r = c.remarks[n];
    L.wish({
      v: L.last,
      view: c.view,
      box: null,
      kind: null,
      name: '',
      text: L.quiet(
        `${r.wish}${r.always ? '' : `\nIt is like this since ${day(r.since)}, with “${r.since.title.slice(0, 200)}” (${r.since.sha.slice(0, 7)}).`}`
      )
    });
  });
  L.room({
    name: 'card',
    title: 'When shared',
    after: 'checkup',
    plain: true,
    has: D => D.cards,
    count: () => C?.flatMap(c => c.remarks).filter((r, i, all) => all.findIndex(o => o.text === r.text) === i).length,
    loud: () => C?.some(c => c.remarks.some(r => r.loud)),
    load,
    draw
  });
}
