/* Changes made by hand: click on words or on a picture, say what should be there, and see the real result
   before anything happens. */
{
  const L = window.lookback,
    { $, count } = L;
  /* What is under the pointer of the history, and what the dialog is about. */
  let near = null,
    mine = null,
    busy = false;
  document.body.insertAdjacentHTML(
    'beforeend',
    `<dialog id="alter" aria-labelledby="altert"><h2 id="altert"></h2><form method="dialog" style="display:block;margin:0">
  <div id="alterw"><label for="alteri" class="mute">What should it say?</label><textarea id="alteri" maxlength="1500" spellcheck="true"></textarea><label class="opt" id="altera"><input type="checkbox" id="alterall"><b>Everywhere</b><span></span></label></div>
  <div id="alterp"><div class="swap"><figure><img id="alterold" alt="The picture of now"><figcaption>Now</figcaption></figure><figure><img id="alternew" alt="The new picture"><figcaption>New</figcaption></figure></div><label class="btn" for="alterf">Choose a picture</label><input type="file" id="alterf" accept="image/*"></div>
  <p class="mute" id="altern" role="status"></p><div class="ends2"><button value="no" formnovalidate>Cancel</button><button type="button" class="main" id="altery">Show me</button></div></form></dialog>`
  );
  const WORD = { button: 'the button', field: 'the field', heading: 'the title', link: 'the link', text: 'the text' };

  /* The buttons under the life of a thing, for the app of now. The history asks for them when it draws itself. */
  L.alter = (life, i) => {
    const box = life?.at[i];
    if (
      !L.data.edits ||
      !life?.kind ||
      life.kind === 'words' ||
      !box ||
      i !== L.data.versions.length - 1 ||
      L.compares()
    )
      return null;
    if (life.kind !== 'picture' && !(life.at.slice(0, i + 1).findLast(p => p?.name !== undefined)?.name ?? life.name))
      return null;
    near = { view: L.view, box: [...box], kind: life.kind };
    return {
      button: `<button data-alter${busy ? ' disabled' : ''}>${life.kind === 'picture' ? 'Change the picture' : 'Change the words'}</button>`
    };
  };
  const head = () => L.data.commits.at(-1);
  async function open() {
    if (busy || !near) return;
    const it = { ...near };
    busy = true;
    L.say('Looking for it in the code…', false, true);
    const got = await L.post('/api/edit', { ask: true, view: it.view, box: it.box, head: head() });
    busy = false;
    $('toast').hidden = true;
    if (got.why) return L.say(got.why);
    mine = { ...it, ...got, thing: it.kind, data: null };
    const words = got.kind === 'words';
    $('altert').textContent = words ? `Change ${WORD[it.kind] ?? 'the words'}` : 'Change the picture';
    $('alterw').hidden = !words;
    $('alterp').hidden = words;
    $('altery').disabled = !words;
    if (words) {
      $('alteri').value = got.words;
      $('alteri').rows = Math.min(8, Math.max(1, Math.ceil(got.words.length / 46)));
      $('altera').hidden = got.places < 2;
      $('alterall').checked = false;
      $('altera').lastElementChild.textContent =
        `The app says this in ${count(got.places, 'place', 'places')} of its code. Without this, only the one you clicked on changes.`;
      $('altern').textContent = got.long
        ? 'This is only the beginning of a longer text. The rest stays as it is.'
        : 'You see a real picture of the result before anything changes.';
    } else {
      $('alterold').src = await crop(it);
      $('alternew').removeAttribute('src');
      $('alterf').value = '';
      $('altern').textContent =
        `${got.path.split('/').at(-1)}${got.width ? `, ${got.width} by ${got.height} points` : ''}. ${/svg|gif|avif/.test(got.type) ? `The new one has to be a file of the same kind, ${got.path.slice(got.path.lastIndexOf('.'))}.` : 'The new one may have any size. Lookback makes it as large as it has to be.'}${got.sets ? ' Smaller or sharper screens get another file, and that one stays as it is.' : ''}`;
    }
    $('alter').returnValue = 'no';
    $('alter').showModal();
    if (words) {
      $('alteri').focus();
      $('alteri').select();
    }
  }
  /* The picture as it is on the page. */
  async function crop({ view, box: [x, y, w, h] }) {
    const V = L.data.views[view],
      v = L.last,
      k = Math.min(2, 560 / w),
      high = Math.min(h, Math.max(1, L.tall(v, view) - y)),
      c = document.createElement('canvas');
    c.width = Math.max(1, w * k);
    c.height = Math.max(1, high * k);
    await L.paint(c.getContext('2d'), L.shot(v, view), L.rest(v, view), V, [x, y, w, high], c.width);
    return c.toDataURL();
  }
  /* A photograph of a phone has many more points than a page needs, and would make it slow. */
  async function fit(file, { type, width }) {
    const raw = () =>
      new Promise((done, fail) => {
        const r = new FileReader();
        r.onload = () => done(r.result);
        r.onerror = fail;
        r.readAsDataURL(file);
      });
    if (/svg|gif|avif/.test(type)) {
      if (file.type !== type) throw new Error('same');
      return raw();
    }
    const picture = await createImageBitmap(file, { imageOrientation: 'from-image' }),
      most = Math.min(2400, Math.max(1200, width)),
      k = Math.min(1, most / picture.width),
      c = document.createElement('canvas'),
      g = c.getContext('2d');
    c.width = Math.round(picture.width * k);
    c.height = Math.round(picture.height * k);
    if (type === 'image/jpeg') {
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
    }
    g.imageSmoothingQuality = 'high';
    g.drawImage(picture, 0, 0, c.width, c.height);
    const made = c.toDataURL(type, 0.88);
    return k === 1 && file.type === type && file.size < made.length * 0.75 ? raw() : made;
  }
  $('alterf').addEventListener('change', async () => {
    const file = $('alterf').files[0];
    if (!file) return;
    $('altery').disabled = true;
    mine.data = null;
    try {
      mine.data = await fit(file, mine);
      $('alternew').src = mine.data;
      $('altern').textContent =
        `${file.name} takes the place of ${mine.path.split('/').at(-1)}${mine.places > 1 ? `, and the other ${mine.places - 1} with the same picture stay` : ''}.`;
      $('altery').disabled = false;
    } catch (e) {
      $('altern').textContent =
        e.message === 'same'
          ? `The old picture is a file of the kind ${mine.path.slice(mine.path.lastIndexOf('.'))}, so the new one has to be the same.`
          : 'Your browser cannot read this picture. Try another file.';
    }
  });
  /* Asks for a real picture of the result, and then for a yes. */
  async function show() {
    const words = mine.kind === 'words',
      text = $('alteri').value.replace(/\s+/g, ' ').trim(),
      at = head();
    if (busy || (words && !text)) return;
    busy = true;
    $('altery').disabled = true;
    $('altern').textContent = 'Changing it on a copy, and taking a picture of that…';
    const got = await L.post('/api/edit', {
      view: mine.view,
      box: mine.box,
      head: at,
      ...(words ? { text, all: $('alterall').checked } : { data: mine.data })
    });
    busy = false;
    $('altery').disabled = false;
    if (got.why) {
      $('altern').textContent = got.why;
      return;
    }
    $('alter').close();
    L.offer(got, at, {
      view: mine.view,
      title: `${got.title}?`,
      yes: 'Keep it',
      alt: 'The app with this change',
      done: words
        ? `It says “${text.length > 50 ? `${text.slice(0, 49)}…` : text}” now.`
        : 'The new picture is in your app.'
    });
  }
  $('altery').addEventListener('click', show);
  $('alteri').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void show();
    }
  });
  document.addEventListener('click', e => {
    if (e.target.closest('[data-alter]')) void open();
  });
}
