// Takes back only a part of what a commit did: which lines bring one thing back, and which ones it needs.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Camera } from '../src/capture.ts';
import { find, Parting, type Choice } from '../src/part.ts';
import { balance, fewest, namesOf, split, type Edit, type Piece } from '../src/pieces.ts';
import { Restorer, type Hub } from '../src/restore.ts';
import { Site, type Files } from './site.ts';

const page = (body: string, head = '') =>
  `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>Court</title>\n<link rel="stylesheet" href="style.css">\n${head}</head>\n<body>\n${body}</body>\n</html>\n`;

/** Undoes only what the texts name in the last commit but `later`, and answers with the files after that. */
async function without(steps: [string, Files][], texts: RegExp[], { later = 0 } = {}) {
  const site = await Site.make(steps);
  const { project, repo, album, source } = site,
    camera = await Camera.open('en-US');
  try {
    const hub: Hub = {
      head: async () => project.commits.at(-1)!.sha,
      me: async () => ({ name: 'Dana', email: 'dana@example.com' }),
      commit: () => Promise.reject(new Error('Nothing is written here.')),
      advance: () => Promise.reject(new Error('Nothing is written here.')),
      publish: () => Promise.reject(new Error('Nothing is written here.'))
    };
    const restorer = new Restorer(project, repo, hub),
      sha = project.commits.at(-1 - later)!.sha,
      head = project.commits.at(-1)!.sha,
      parting = new Parting(album, source),
      shown = new Set<string>();
    // The server of the site only shows what it knows.
    const show = (s: string, on: boolean) => {
      if (on) project.commits.unshift({ sha: s, date: '', message: '', author: '' });
      else
        project.commits.splice(
          project.commits.findIndex(c => c.sha === s),
          1
        );
      on ? shown.add(s) : shown.delete(s);
    };
    // Where later commits are in the way, all that can still be undone is the whole.
    const whole = await restorer
      .draft(sha, head)
      .catch(() => restorer.part(sha, head, async b => (await b.make(b.pieces))!));
    show(whole.commit.sha, true);
    await album.sketch({ ...whole.commit, date: album.day }, camera, source);
    const all = parting.choices(whole.commit.sha),
      wanted = texts.map(
        t => all.find(c => t.test(`${c.type}: ${c.text}`)) ?? assert.fail(`${t} is none of ${said(all)}`)
      );
    let tries = 0;
    const got = await restorer.part(sha, head, async bench => {
      const { make } = bench;
      bench.make = async some => {
        tries++;
        if (process.env.DBG) console.log('MAKE', JSON.stringify(some.map(p => p.map(e => [e.path, e.was, e.now]))));
        return make(some);
      };
      return parting.take(bench, whole.commit.sha, wanted, camera, show);
    });
    assert.deepEqual([...shown].sort(), [whole.commit.sha, got.draft.commit.sha].sort(), 'the others are gone');
    const files = Object.fromEntries(
      await Promise.all(
        [...(await repo.files(got.draft.commit.sha)).keys()].map(async f => [
          f,
          await repo.text(got.draft.commit.sha, f)
        ])
      )
    ) as Record<string, string>;
    return {
      files,
      extra: said(got.extra),
      all: said(all),
      tries,
      seen: album.sketched(got.draft.commit.sha)[0]!.changes.map(c => `${c.type}: ${c.text}`)
    };
  } finally {
    await camera.close();
    await site.close();
  }
}
const said = (all: Choice[]) => all.map(c => `${c.type}: ${c.text}`);

const plain = 'body{font:18px Arial;margin:20px}\n';
const edit = (was: string, now: string, from = 0): Edit => ({ path: 'a.html', from, to: from + now.length, was, now });
const short = (pieces: Piece[]) => pieces.map(p => p.map(e => [e.was, e.now]));

test('what opens and what closes stays together', () => {
  assert.equal(balance('<div class="a">\n'), 1);
  assert.equal(balance('<img src="a.png">\n<br>\n<input />'), -1 + 1 - 1 + 0);
  assert.equal(balance('</ul>\n</nav>'), -2);
  assert.equal(balance('const a = () => {\n  b();\n};\n'), 0);
});
test('lines that do more than one thing are cut where a new part begins', () => {
  const was = '<h1>Hello</h1>\n<button\n  class="a"\n>\n  Buy\n</button>\n<p>Old words here</p>\n',
    now = '<h1>Hello</h1>\n<p>New words here</p>\n';
  assert.deepEqual(short(split([[edit(was, now)]])), [
    [['<button\n  class="a"\n>\n  Buy\n</button>\n', '']],
    [['<p>Old words here</p>\n', '<p>New words here</p>\n']]
  ]);
  assert.deepEqual(short(split([[edit('<p class="red">Buy now</p>\n', '<p class="blue">Buy</p>\n')]], true)), [
    [['red', 'blue']],
    [[' now', '']]
  ]);
});
test('the fewest that are enough are found without trying all', async () => {
  const all = Array.from({ length: 64 }, (_, i) => i);
  let tries = 0;
  const found = await fewest(all, async some => {
    tries++;
    return some.includes(9) && some.includes(40);
  });
  assert.deepEqual(found, [9, 40]);
  assert.ok(tries < 40, `${tries} tries`);
});

test('it looks where the words are, and keeps what belongs together', async () => {
  const rows: [string, string, string][] = [
      ['app.js', 'function openCart() {\n  show(cart);\n}\n', ''],
      ['index.html', '<h1>Shop</h1>\n', '<h1>Our shop</h1>\n'],
      ['index.html', '<button onclick="openCart()">Cart</button>\n', ''],
      ['style.css', 'h1{color:red}\n', 'h1{color:blue}\n'],
      ...Array.from({ length: 40 }, (_, i): [string, string, string] => [
        `p${i}.html`,
        `<p>Old ${i}</p>\n`,
        `<p>New ${i}</p>\n`
      ])
    ],
    pieces = rows.map(([path, was, now]): Piece => [{ path, from: 0, to: now.length, was, now }]),
    all = (side: 1 | 2) => new Set(rows.flatMap(r => [...namesOf(r[side])])),
    names = { was: all(1), now: all(2), files: new Map() };
  const settled: string[][] = [];
  let tries = 0;
  const paths = (some: Piece[]) => some.map(p => p[0]!.path).sort();
  const found = await find(
    pieces,
    ['Cart'],
    names,
    async some => {
      tries++;
      return { right: some.flat().some(e => e.was.includes('>Cart<')), exact: true, extra: 0 };
    },
    some => settled.push(paths(some))
  );
  assert.deepEqual(paths(found!), ['app.js', 'index.html']);
  assert.deepEqual(settled, [['app.js', 'index.html']]);
  assert.ok(tries <= 3, `${tries} tries`);
  assert.equal(await find(pieces, ['Cart'], names, async () => ({ right: false, exact: false, extra: 0 })), null);
});

const HOME = '<h1>Book a court</h1>\n<p>Open until ten.</p>\n<button>Book</button>\n<p>By the river.</p>\n';
void describe('undoing a part', { concurrency: 3 }, () => {
  test('a button comes back, and the other changes of the commit stay', async () => {
    const got = await without(
      [
        ['Start', { 'index.html': page(HOME), 'style.css': plain }],
        [
          'Make it blue',
          {
            'index.html': page(
              '<h1>Reserve your court</h1>\n<p>Open until ten.</p>\n<p>By the river.</p>\n<a href="#x">Prices</a>\n'
            ),
            'style.css': `${plain}h1{color:blue}\n`
          }
        ]
      ],
      [/Button “Book”/]
    );
    assert.deepEqual(got.seen, ['new: Button “Book”']);
    assert.match(got.files['index.html']!, /Reserve your court[\s\S]*<button>Book<\/button>[\s\S]*Prices/);
    assert.match(got.files['style.css']!, /blue/);
    assert.deepEqual(got.extra, []);
  });

  test('it comes back with what it does and how it is dressed', async () => {
    const listener =
      "\ndocument.getElementById('reserve').addEventListener('click', () => {\n  document.querySelector('p').textContent = 'Booked';\n});\n";
    const got = await without(
      [
        [
          'Start',
          {
            'index.html': page(
              '<h1>Book a court</h1>\n<p>Open until ten.</p>\n<button id="reserve" class="wide-one">Book</button>\n<p>By the river.</p>\n<script src="app.js"></script>\n'
            ),
            'style.css': `${plain}h1{color:black}\n\n.wide-one{background:#0a0;color:#fff;padding:20px 60px}\n`,
            'app.js': `const say = t => { document.title = t; };\n\nsay('Court');\n${listener}`
          }
        ],
        [
          'Make it blue',
          {
            'index.html': page(
              '<h1>Reserve your court</h1>\n<p>Open until ten.</p>\n<p>By the river.</p>\n<a href="#x">Prices</a>\n<script src="app.js"></script>\n'
            ),
            'style.css': `${plain}h1{color:blue}\n`,
            'app.js': "const say = t => { document.title = t; };\n\nsay('Courts');\n"
          }
        ]
      ],
      [/Button “Book”/]
    );
    assert.deepEqual(got.seen, ['new: Button “Book”']);
    assert.match(got.files['app.js']!, /say\('Courts'\)[\s\S]*'reserve'/);
    assert.match(got.files['style.css']!, /blue[\s\S]*wide-one/);
    assert.deepEqual(got.extra, []);
  });

  test('something new goes, also when it is on the same line as something else', async () => {
    const got = await without(
      [
        ['Start', { 'index.html': page(HOME), 'style.css': plain }],
        [
          'Two things at once',
          {
            'index.html': page(
              '<h1>Book a court</h1>\n<p>Open until ten.</p>\n<button style="font-size:40px">Book now</button><a href="#x">Prices</a>\n<p>By the river.</p>\n'
            )
          }
        ]
      ],
      [/Link “Prices”/]
    );
    assert.deepEqual(got.seen, ['gone: Link “Prices”']);
    assert.match(got.files['index.html']!, /<button style="font-size:40px">Book now<\/button>\n/);
  });

  test('later commits stay', async () => {
    const got = await without(
      [
        ['Start', { 'index.html': page(HOME), 'style.css': plain }],
        [
          'Remove the button and make titles red',
          { 'index.html': page(HOME.replace('<button>Book</button>\n', '')), 'style.css': `${plain}h1{color:red}\n` }
        ],
        [
          'Add a map',
          {
            'index.html': page(
              HOME.replace('<button>Book</button>\n', '').replace('river.', 'river, near the bridge.')
            ),
            'map.html': page('<h1>Map</h1>')
          }
        ]
      ],
      [/Button “Book”/],
      { later: 1 }
    );
    assert.deepEqual(got.seen, ['new: Button “Book”']);
    assert.match(got.files['index.html']!, /<button>Book[\s\S]*near the bridge/);
    assert.match(got.files['style.css']!, /red/);
    assert.ok(got.files['map.html']);
  });

  test('people uncheck what should stay, see the result, and save it', async () => {
    const hub = (site: Site): Hub => {
      const git = (...args: string[]) => site.git('-C', site.origin, ...args);
      return {
        head: async () => git('rev-parse', 'main'),
        me: async () => ({ name: 'Dana', email: 'dana@example.com' }),
        commit: async (tree, parent, message) => ({
          sha: git('commit-tree', tree, '-p', parent, '-m', message),
          date: new Date().toISOString(),
          message,
          author: 'Dana'
        }),
        advance: async sha => {
          git('update-ref', 'refs/heads/main', sha);
        },
        publish: async sha => {
          await site.repo.push(sha, 'main');
        }
      };
    };
    const site = await Site.make(
      [
        ['Start', { 'index.html': page(HOME), 'style.css': plain }],
        [
          'Make it blue',
          {
            'index.html': page(
              '<h1>Reserve your court</h1>\n<p>Open until ten.</p>\n<p>By the river.</p>\n<a href="#x">Prices</a>\n'
            ),
            'style.css': `${plain}h1{color:blue}\n`
          }
        ]
      ],
      { extras: s => ({ restorer: new Restorer(s.project, s.repo, hub(s)) }) }
    );
    try {
      await site.visit(async at => {
        await at.locator('[data-act=only]').click();
        await at.locator('#sure').waitFor();
        assert.equal(await at.locator('#surel input').count(), 3);
        assert.equal(await at.locator('#surey').innerText(), 'Undo this change');
        for (const text of ['Prices', 'Reserve your court'])
          await at.locator('#surel li', { hasText: text }).locator('input').uncheck();
        // Every line says what happens to it, also when it is left out.
        assert.deepEqual(await at.locator('#surel em').allInnerTexts(), ['Stays', 'Comes back', 'Stays']);
        assert.equal(await at.locator('#surey').innerText(), 'Preview');
        if (process.env.SHOTS) await at.screenshot({ path: `${process.env.SHOTS}/part-1.png` });
        await at.locator('#surey').click();
        await at.locator('#sures', { hasText: 'Finding the code' }).waitFor();
        await at.locator('#suret', { hasText: 'Undo part of “Make it blue”?' }).waitFor();
        if (process.env.SHOTS) await at.screenshot({ path: `${process.env.SHOTS}/part-2.png` });
        assert.match(await at.locator('#surel').innerText(), /^Added\s+Button “Book”\s+Comes back$/);
        assert.equal(await at.locator('#surew').isVisible(), false);
        // Nothing happened yet, and people may still change their mind.
        assert.equal(site.git('-C', site.origin, 'rev-parse', 'main'), site.project.commits.at(-1)!.sha);
        await at.locator('#sureb').click();
        assert.equal(await at.locator('#surel input:checked').count(), 3);
        for (const text of ['Prices', 'Reserve your court'])
          await at.locator('#surel li', { hasText: text }).locator('input').uncheck();
        await at.locator('#surey').click();
        await at.locator('#suret', { hasText: 'Undo part of' }).waitFor();
        await at.locator('#surey').click();
        await at.locator('#toast').getByText('Undid part of “Make it blue”.').waitFor();
        assert.equal(await at.locator('#film button').count(), 3);
      });
      const file = (name: string) => site.git('-C', site.origin, 'show', `main:${name}`);
      assert.match(file('index.html'), /Reserve your court[\s\S]*<button>Book<\/button>[\s\S]*Prices/);
      assert.match(file('style.css'), /blue/);
      assert.equal(site.git('-C', site.origin, 'log', '-1', '--format=%s', 'main'), 'Undo part of "Make it blue"');
    } finally {
      await site.close();
    }
  });
});
