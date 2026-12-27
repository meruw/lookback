// A person changes words and a picture without knowing where they are written. The right place is the one
// that shows in a picture, however many other places say the same.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { PNG } from 'pngjs';
import { Camera } from '../src/capture.ts';
import { Editor, find, form, reword, size } from '../src/edit.ts';
import { Restorer, type Hub } from '../src/restore.ts';
import { Refusal } from '../src/turn.ts';
import { Site } from './site.ts';

const one = (path: string, text: string, was: string, now: string) => {
  const all = find(path, text, was).sort((a, b) => b.rank - a.rank);
  assert.ok(all.length, `“${was}” is not found in ${text}`);
  return reword(text, all[0]!, was, now);
};

test('words are found however they are written', () => {
  assert.equal(
    one('a.html', '<h1>\n  Book a\n  court\n</h1>', 'Book a court', 'Book your court'),
    '<h1>\n  Book your\n  court\n</h1>'
  );
  assert.equal(
    one('a.html', '<p>Rock &amp; roll&hellip;</p>', 'Rock & roll…', 'Rock & rain…'),
    '<p>Rock &amp; rain&hellip;</p>'
  );
  assert.equal(
    one('a.html', '<p>Read <b>our</b> rules</p>', 'Read our rules', 'Read our new rules'),
    '<p>Read <b>our</b> new rules</p>'
  );
  assert.equal(
    one('A.tsx', "const x = { title: 'Don\\'t wait' };", "Don't wait", "Don't go"),
    "const x = { title: 'Don\\'t go' };"
  );
  assert.equal(
    one('es.json', '{ "go": "Reservar pista", "x": "Año" }', 'Reservar pista', 'Reservar "mi" pista'),
    '{ "go": "Reservar \\"mi\\" pista", "x": "Año" }'
  );
  assert.equal(
    one('a.html', '<button class="up">Book now</button>', 'BOOK NOW', 'Book today'),
    '<button class="up">Book today</button>',
    'a style may write it in capitals'
  );
  assert.equal(
    one('A.jsx', '<p>\n  Open{" "}\n  until ten\n</p>', 'Open until ten', 'Open until nine'),
    '<p>\n  Open{" "}\n  until nine\n</p>'
  );
});
test('what only looks like the words is left alone', () => {
  const text =
    "import Book from './Book';\n// Book\nconst id = 'x', a = <a className=\"Book\" href=\"Book\" id='Book'>Booking</a>;\n/* Book */";
  assert.deepEqual(
    find('A.tsx', text, 'Book').filter(p => p.rank >= 4),
    []
  );
  assert.deepEqual(
    find('a.html', '<!-- <h1>Prices</h1> --><h2>Our Prices</h2>', 'Prices').map(p => p.rank),
    [3]
  );
  assert.deepEqual(find('es.json', '{ "Prices": "Precios" }', 'Prices'), []);
});
test('new words cannot break the code around them', () => {
  assert.equal(
    one('A.tsx', '<p>Prices</p>', 'Prices', 'Less than {5} & "more" > 3'),
    '<p>Less than &#123;5&#125; &amp; "more" &gt; 3</p>'
  );
  assert.equal(
    one('A.tsx', "const t = 'Prices';", 'Prices', 'Today\'s "best" prices'),
    'const t = \'Today’s "best" prices\';'
  );
  assert.equal(
    one('A.tsx', '<Card title="Prices" />', 'Prices', 'The "best" ones'),
    '<Card title="The “best” ones" />'
  );
  assert.equal(one('a.html', '<img alt="A court">', 'A court', 'A "red" court'), '<img alt="A &quot;red&quot; court">');
  assert.equal(
    one('a.html', '<p>Prices</p>', 'Prices', '<script>alert(1)</script>'),
    '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>'
  );
  assert.throws(() => one('A.tsx', 'const t = `Prices`;', 'Prices', 'It costs ${x}'), Refusal);
  assert.throws(() => one('A.vue', '<p>Prices</p>', 'Prices', '{{ secret }}'), Refusal);
});
test('every kind of file has rules of its own', () => {
  assert.equal(
    one('A.astro', "---\nconst title = 'Prices';\n---\n<h1>{title}</h1>", 'Prices', "Today's & more"),
    "---\nconst title = 'Today’s & more';\n---\n<h1>{title}</h1>"
  );
  assert.throws(() => one('a.md', '---\ntitle: Prices\n---\n', 'Prices', 'Today: prices'), Refusal);
  assert.throws(() => one('a.yml', 'title: Prices\n', 'Prices', 'No'), Refusal);
  assert.equal(one('a.json5', "{ a: 'Prices' }", 'Prices', "Today's"), "{ a: 'Today’s' }");
  assert.equal(one('A.vue', '<Card :title="\'Prices\'"/>', 'Prices', "Today's"), '<Card :title="\'Today’s\'"/>');
  assert.equal(
    one('a.js', "x.innerHTML = '<h2>Prices</h2>';", 'Prices', "Today's prices"),
    "x.innerHTML = '<h2>Today’s prices</h2>';"
  );
  assert.equal(one('a.js', 'const t = `${icon} Prices`;', 'Prices', 'R & `B`'), 'const t = `${icon} R & ’B’`;');
});
test('words that the code decides with are known as that, and come last', () => {
  const of = (text: string) =>
    find('A.jsx', text, 'Prices').map(p => [text.slice(0, p.words[0]![0]).split(/\s/).at(-1), p.decides]);
  assert.deepEqual(
    of(
      "const tabs = ['Prices']; if (tab === 'Prices') show['Prices'](); useState('Prices'); t('Prices'); <option value=\"Prices\">Prices</option>"
    ),
    [
      ["['", false],
      ["'", true],
      ["show['", true],
      ["useState('", true],
      ["t('", false],
      ['value="', true],
      ['value="Prices">', false]
    ]
  );
});
test('tags may stand between a word and its dot', () => {
  assert.equal(
    one('a.html', '<p>Read our <a href="/t">terms</a>.</p>', 'Read our terms.', 'Read our rules.'),
    '<p>Read our <a href="/t">rules</a>.</p>'
  );
  assert.equal(
    one('a.html', '<p>Caf&eacute; Oporto, <b>Ana</b>!</p>', 'Café Oporto, Ana!', 'Café Oporto, Bob!'),
    '<p>Caf&eacute; Oporto, <b>Bob</b>!</p>'
  );
  assert.equal(
    one('a.html', '<h1>Book a<br class="x">court</h1>', 'Book a court', 'Book a clay court'),
    '<h1>Book a clay<br class="x">court</h1>'
  );
});
test('only what is different is touched', () => {
  const text = '<p>Four <a href="/c">clay courts</a> by the river</p>',
    at = find('a.html', text, 'Four clay courts by the river')[0]!,
    to = (now: string) => reword(text, at, 'Four clay courts by the river', now);
  assert.equal(to('Five clay courts by the river'), '<p>Five <a href="/c">clay courts</a> by the river</p>');
  assert.equal(to('Four red clay courts by the river'), '<p>Four red <a href="/c">clay courts</a> by the river</p>');
  assert.equal(to('Four clay courts by river'), '<p>Four <a href="/c">clay courts</a> by river</p>');
  assert.equal(to('Four courts by the river'), '<p>Four <a href="/c">courts</a> by the river</p>');
  assert.throws(() => to('Many places near the river'), /looks different from the rest/);
  assert.throws(() => to('Four clay courts by the river'), /says that already/);
});
test('it knows what kind of picture a file is, and how large', () => {
  const png = PNG.sync.write(new PNG({ width: 30, height: 20 }));
  assert.deepEqual([form(png), size(png)], ['image/png', { width: 30, height: 20 }]);
  assert.equal(form(Buffer.from('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"/>')), 'image/svg+xml');
  assert.equal(form(Buffer.from('<html><svg></svg></html>')), null);
});

const square = (r: number, g: number, b: number, width = 120) => {
  const p = new PNG({ width, height: 80 });
  for (let i = 0; i < p.data.length; i += 4) p.data.set([r, g, b, 255], i);
  return PNG.sync.write(p);
};
const page = (more = '') =>
  `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n  <title>Vite App</title>\n</head>\n<body style="font:18px Arial;margin:40px">\n<nav><a href="#prices">Prices</a></nav>\n<h1>Book a court</h1>\n<img src="court.png" alt="A court" width="120">\n<p>Four <b>clay</b> courts by the river.</p>\n<button onclick="this.after('!')">Book</button>\n<h2 id="prices">Prices</h2>\n<button onclick="this.after('?')">Book</button>\n${more}<script>const p=document.createElement('p');p.textContent=[2,'courts','are free'].join(' ');document.body.append(p)</script>\n<script src="words.js"></script>\n</body>\n</html>\n`;
let site: Site, editor: Editor, head: string;
before(async () => {
  const hub: Hub = {
    head: async () => head,
    me: async () => ({ name: 'Dana', email: '1+dana@users.noreply.github.com' }),
    commit: async () => {
      throw new Error('not here');
    },
    advance: async () => {},
    publish: async sha => {
      site.git('-C', site.repo.dir, 'push', '--quiet', site.origin, `${sha}:refs/heads/main`);
      head = sha;
    }
  };
  site = await Site.make(
    [
      [
        'Start',
        {
          'index.html': page(),
          'court.png': square(200, 80, 40),
          'notes.md': 'Prices\n',
          'words.js':
            "const words = { one: 'This made me', two: 'think of you.' };\nconst h = document.createElement('h3'); h.innerHTML = '<i>' + words.one + '</i> ' + words.two; document.body.append(h);\n"
        }
      ],
      ['Say more', { 'index.html': page('<p>Bring your own racket.</p>\n') }]
    ],
    {
      extras: site => {
        editor = new Editor({ project: site.project, repo: site.repo, source: site.source, album: site.album });
        return {
          editor,
          restorer: new Restorer(site.project, site.repo, hub),
          address: async () => 'https://courts.example',
          studio: () => Camera.open('en-US')
        };
      }
    }
  );
  head = site.project.commits.at(-1)!.sha;
});
after(async () => {
  await site?.close();
});
const file = (name: string) => site.git('-C', site.origin, 'show', `main:${name}`);
const ask = async (what: object) => {
  const at = `http://localhost:${site.host.port}`,
    { key } = (await fetch(`${at}/api/timeline`).then(r => r.json())) as { key: string };
  return fetch(`${at}/api/edit`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: at, 'x-lookback-key': key },
    body: JSON.stringify({ head, view: 0, ...what })
  }).then(async r => ({
    status: r.status,
    ...((await r.json()) as {
      why?: string;
      sha: string;
      files: number;
      words?: string;
      places?: number;
      path?: string;
    })
  }));
};
const boxOf = (name: string, kind: string, turn = 0) =>
  site.album.page(site.album.timeline.versions.at(-1)!.sha, 0)!.items.filter(i => i.name === name && i.kind === kind)[
    turn
  ]!.box;
const keep = async (sha: string) => {
  const at = `http://localhost:${site.host.port}`,
    { key } = (await fetch(`${at}/api/timeline`).then(r => r.json())) as { key: string };
  return fetch(`${at}/api/restore`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: at, 'x-lookback-key': key },
    body: JSON.stringify({ draft: sha, head })
  }).then(r => r.status);
};

test('of two things with the same words, the one that was clicked on changes', async () => {
  const about = await ask({ ask: true, box: boxOf('Book', 'button', 1) });
  assert.deepEqual([about.words, about.places], ['Book', 2]);
  const made = await ask({ box: boxOf('Book', 'button', 1), text: 'Book now' });
  assert.equal(made.status, 200, made.why);
  assert.notEqual(site.git('-C', site.origin, 'rev-parse', 'main'), made.sha, 'nobody sees it before a yes');
  assert.equal(await keep(made.sha), 200);
  assert.match(file('index.html'), />Book<\/button>[\s\S]*>Book now<\/button>/);
  assert.equal(
    site.git('-C', site.origin, 'log', '-1', '--format=%an: %s', 'main'),
    'Dana: Change “Book” to “Book now”'
  );
  assert.equal(site.git('-C', site.origin, 'diff', '--name-only', 'main~1', 'main'), 'index.html');
});
test('or all of them, when people say so', async () => {
  const made = await ask({ box: boxOf('Prices', 'heading'), text: 'What it costs', all: true });
  assert.equal(made.status, 200, made.why);
  assert.match(
    site.git('-C', site.repo.dir, 'show', `${made.sha}:index.html`),
    /<a href="#prices">What it costs<\/a>[\s\S]*<h2 id="prices">What it costs<\/h2>/
  );
});
test('words that the app puts together are refused, and nothing changes', async () => {
  const at = head,
    got = await ask({ box: boxOf('2 courts are free', 'text'), text: '3 courts are free' });
  assert.deepEqual([got.status, /not written in the code as you see them/.test(got.why!)], [409, true]);
  assert.equal((await ask({ box: [1, 2, 3, 4], text: 'x' })).status, 409);
  assert.equal((await ask({ box: boxOf('Book a court', 'heading'), text: '  ' })).status, 409);
  assert.equal(head, at);
});
test('words that are put together from two parts change in the part where they are', async () => {
  const box = boxOf('This made me think of you.', 'heading'),
    about = await ask({ ask: true, box }),
    made = await ask({ box, text: 'This made me think of you & me.' });
  assert.deepEqual([about.words, made.status], ['This made me think of you.', 200], made.why);
  assert.match(
    site.git('-C', site.repo.dir, 'show', `${made.sha}:words.js`),
    /one: 'This made me', two: 'think of you & me\.'/
  );
  assert.match((await ask({ box, text: 'This makes us think of you.' })).why ?? 'none', /none/, 'inside of one part');
  assert.match(
    (await ask({ box, text: 'Nobody ever thought of you.' })).why!,
    /not written in the code as you see them/,
    'over both'
  );
});
test('a picture is replaced in its own file', async () => {
  const box = boxOf('A court', 'picture'),
    about = await ask({ ask: true, box }),
    fresh = square(20, 90, 200, 240);
  assert.deepEqual([about.path], ['court.png']);
  assert.match((await ask({ box, data: Buffer.from('hello').toString('base64') })).why!, /is no picture/);
  assert.match(
    (await ask({ box, data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64') })).why!,
    /has to be the same/
  );
  const made = await ask({ box, data: `data:image/png;base64,${fresh.toString('base64')}` });
  assert.equal(made.status, 200, made.why);
  assert.equal(await keep(made.sha), 200);
  assert.ok((await site.repo.bytes(head, 'court.png')).equals(fresh));
});
test('the name of the app, what it says about itself, and its picture for chats', async () => {
  assert.deepEqual(
    site.album.cards('https://courts.example')[0]!.remarks.map(r => r.kind),
    ['tool', 'icon', 'about', 'picture']
  );
  for (const [what, text] of [
    ['title', 'Courts & more'],
    ['about', 'Book a "clay" court by the river.']
  ] as const) {
    const made = await ask({ what, text });
    assert.equal(made.status, 200, made.why);
    assert.equal(await keep(made.sha), 200);
  }
  const made = await ask({ what: 'picture', data: square(1, 2, 3, 1200).toString('base64') });
  assert.equal(made.status, 200, made.why);
  assert.equal(await keep(made.sha), 200);
  assert.match(
    file('index.html'),
    /<meta charset="utf-8">\n {2}<title>Courts &amp; more<\/title>\n {2}<meta property="og:image" content="https:\/\/courts\.example\/share\.jpg">\n {2}<meta property="og:image:width" content="1200">\n {2}<meta property="og:image:height" content="80">\n {2}<meta name="twitter:card" content="summary_large_image">\n {2}<meta name="description" content="Book a &quot;clay&quot; court by the river\.">\n<\/head>/
  );
  const [now] = site.album.cards('https://courts.example');
  assert.deepEqual(
    [now!.card.tab, now!.card.about, now!.remarks.map(r => r.kind), now!.titles.map(t => t.value)],
    ['Courts & more', 'Book a "clay" court by the river.', ['icon'], ['Courts & more', 'Vite App']]
  );
});

test('what looks like the right place in the code, and is not', async t => {
  const long =
      'Our club has eight clay courts by the river, and every one of them is lit until midnight, so that people who work late can still play a set with their friends after dinner, on any day of the week and in every season of the year, whether it rains or not, because four of them have a roof that closes in less than a minute and nobody has ever lost a ball there.',
    green = square(1, 120, 60),
    blue = square(1, 60, 160);
  const body = `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"></head><body style="font:18px Arial;margin:40px">\n<nav hidden><a href="#m">Book</a> <a href="#n">Sign in</a><p>${long}</p></nav>\n<p id="row"><a href="#a">Book</a> <a href="#b">Book</a> <a href="#c">Sign in</a></p>\n<button aria-label="Reserve a court">Go</button><button aria-label="Close" style="width:44px;height:44px"></button>\n<p>${long}</p>\n<img src="logo.png" alt="Logo" width="120"><img src="hero.png" srcset="hero.png 1x, sharp.png 2x" alt="Hero" width="120"><img src="share.jpg" alt="Team" width="120">\n<svg width="40" height="40" viewBox="0 0 8 8"><title>Ball</title><circle cx="4" cy="4" r="4"/></svg>\n<div id="tabs"></div><h2 id="show"></h2>\n<script src="tabs.js"></script></body></html>\n`;
  const tabs =
    "const tabs = ['Courts', 'Prices'], show = tab => { document.querySelector('#show').textContent = tab === 'Prices' ? 'From 8 euros' : 'Four of them'; };\nfor (const t of tabs) { const b = document.createElement('button'); b.textContent = t; b.onclick = () => show(t); document.querySelector('#tabs').append(b); }\n";
  let two!: Site;
  const make = Site.make(
    [
      [
        'Start',
        {
          'index.html': body,
          'tabs.js': tabs,
          'about.js': "document.body.innerHTML = '<h2>Prices</h2>';\n",
          'archive/logo.png': green,
          'logo.png': green,
          'hero.png': blue,
          'sharp.png': blue,
          'share.jpg': blue
        }
      ]
    ],
    {
      extras: site => {
        two = site;
        const hub = {
          head: async () => site.project.commits.at(-1)!.sha,
          me: async () => ({ name: 'Dana', email: '1+dana@users.noreply.github.com' })
        } as Hub;
        return {
          editor: new Editor({ project: site.project, repo: site.repo, source: site.source, album: site.album }),
          restorer: new Restorer(site.project, site.repo, hub),
          address: async () => 'https://courts.example',
          studio: () => Camera.open('en-US')
        };
      }
    }
  );
  await make;
  t.after(() => two.close());
  const at = `http://localhost:${two.host.port}`,
    { key } = (await fetch(`${at}/api/timeline`).then(r => r.json())) as { key: string },
    sha = two.project.commits.at(-1)!.sha,
    items = two.album.page(sha)!.items,
    box = (name: string, turn = 0) =>
      items.filter(i => i.kind !== 'text' || name === 'Our club').filter(i => i.name.startsWith(name))[turn]!.box;
  type Got = {
    why?: string;
    sha: string;
    path?: string;
    places?: number;
    sets?: boolean;
    warnings?: string[];
    words?: string;
  };
  const to = async (what: object) =>
      (await fetch(`${at}/api/edit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: at, 'x-lookback-key': key },
        body: JSON.stringify({ head: sha, view: 0, ...what })
      }).then(r => r.json())) as Got,
    file = (of: Got, name: string) => two.git('-C', two.repo.dir, 'show', `${of.sha}:${name}`);

  // The first one is in a menu that nobody sees, and the second one is another link with the same name.
  assert.match(
    file(await to({ box: box('Book', 1), text: 'Book now' }), 'index.html'),
    /#m">Book<[\s\S]*#a">Book<\/a> <a href="#b">Book now</
  );
  assert.match(
    file(await to({ box: box('Sign in'), text: 'Sign In' }), 'index.html'),
    /#n">Sign in<[\s\S]*#c">Sign In</,
    'only a capital letter is different'
  );
  const less = await to({
    box: box('Our club'),
    text: long.slice(0, 297).split(' ').slice(0, -1).join(' ').replace('eight clay', 'nine')
  });
  assert.match(
    file(less, 'index.html'),
    /eight clay[\s\S]*Our club has nine courts by the river[\s\S]*lost a ball there/,
    less.why
  );
  // What people see, and not what only those hear who listen to the page.
  assert.equal((await to({ ask: true, box: box('Reserve') })).words, 'Go');
  assert.match(
    file(await to({ box: box('Reserve'), text: 'Start' }), 'index.html'),
    /aria-label="Reserve a court">Start</
  );
  assert.match((await to({ ask: true, box: box('Close') })).why!, /no words to see/);
  // The code shows one thing or another by this name.
  const cost = await to({ box: box('Prices'), text: 'Costs' });
  assert.match(cost.warnings?.join() ?? '', /uses these words to decide something/);
  assert.match(file(cost, 'tabs.js'), /'Costs'\][\s\S]*=== 'Prices'/);
  assert.match(file(await to({ box: box('Prices'), text: "Today's", all: true }), 'about.js'), /<h2>Today’s<\/h2>'/);

  const logo = await to({ ask: true, box: box('Logo') }),
    fresh = square(9, 9, 9),
    data = fresh.toString('base64'),
    next = await to({ box: box('Logo'), data });
  assert.equal(logo.path, 'logo.png');
  assert.deepEqual(
    [
      (await two.repo.bytes(next.sha, 'logo.png')).equals(fresh),
      (await two.repo.bytes(next.sha, 'archive/logo.png')).equals(green)
    ],
    [true, true]
  );
  assert.equal((await to({ ask: true, box: box('Hero') })).sets, true);
  // The file for chats does not take the place of one that the page uses, and nothing is written into a drawing.
  const chat = await to({ what: 'picture', data: square(1, 2, 3, 1200).toString('base64') });
  assert.match(
    file(chat, 'index.html'),
    /<meta charset="utf-8">\s*<meta property="og:image" content="https:\/\/courts\.example\/link-preview\.jpg">[\s\S]*<\/head>/
  );
  assert.ok((await two.repo.bytes(chat.sha, 'share.jpg')).equals(blue));
  assert.match(
    file(await to({ what: 'title', text: 'Courts' }), 'index.html'),
    /<title>Courts<\/title><\/head>[\s\S]*<title>Ball<\/title>/
  );
  assert.equal(two.album.drafted(chat.sha, 0), undefined, 'only the last preview is kept');
  assert.equal(await fetch(`${at}/shots/0/${chat.sha}.png`).then(r => r.status), 404);
});
