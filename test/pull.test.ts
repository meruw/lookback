// Says on a pull request how the app would look with it. The branches are real ones in a folder, and the
// comments are kept in a list.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { Camera } from '../src/capture.ts';
import { letter, MARK, report, tidy, words, type Desk } from '../src/pull.ts';
import { Restorer, type Hub } from '../src/restore.ts';
import { Tryouts, type Idea, type Pull } from '../src/tryouts.ts';
import { Turn } from '../src/turn.ts';
import { Site } from './site.ts';

const page = (buttons: string, more = '', style = '') =>
  `<!doctype html>\n<html lang="en"><meta name="viewport" content="width=device-width"><title>Courts</title><style>body{font:18px Arial;margin:40px}${style}</style>\n<h1>Courts</h1>\n\n${buttons}\n\n<div style="height:1000px"></div>\n\n<h2>Where we are</h2>\n${more}\n`;
let site: Site, tryouts: Tryouts, comments: { pull: number; body: string }[], kept: string[];
const pull = (number: number, title: string, branch: string, own = true): Pull => ({ number, title, branch, own });
const desk: Desk = {
  said: async pull => {
    const i = comments.findIndex(c => c.pull === pull && c.body.includes(MARK));
    return i < 0 ? null : i;
  },
  say: async (pull, body, comment) => {
    if (comment === null) comment = comments.push({ pull, body }) - 1;
    else comments[comment]!.body = body;
    return `https://example.com/${comment}`;
  },
  keepAll: async all =>
    all.map(p => {
      assert.ok(p.data.length > 500);
      kept.push(p.name);
      return `https://example.com/${p.name}`;
    })
};
const say = (number: number, idea: Idea) =>
  report({ project: site.project, album: site.album, idea, studio: () => Camera.open(), desk, pull: number });

before(async () => {
  site = await Site.make(
    [['Start', { 'index.html': page('<button>Book</button>\n\n\n<button>Rules</button>', '<p>By the river.</p>') }]],
    {
      phone: true,
      extras: site => {
        tryouts = new Tryouts({
          project: site.project,
          repo: site.repo,
          source: site.source,
          album: site.album,
          studio: () => Camera.open(),
          turn: new Turn(),
          pulls: async () => [pull(1, 'Lose a button', 'lose')]
        });
        return {
          tryouts,
          restorer: new Restorer(site.project, site.repo, {} as Hub),
          post: idea => say(idea.pull!, idea)
        };
      }
    }
  );
  const branch = (number: number, name: string, files: Record<string, string>) => {
    site.git('checkout', '--quiet', '-b', name, 'main');
    site.put(name, files);
    site.git('push', '--quiet', site.origin, name, `${name}:refs/pull/${number}/head`);
    site.git('checkout', '--quiet', 'main');
  };
  branch(1, 'lose', {
    'index.html': page('<button>Book</button>\n\n\n<a href="gone.html">Prices for @dana</a>', '<p>By the river.</p>')
  });
  branch(2, 'below', {
    'index.html': page('<button>Book</button>\n\n\n<button>Rules</button>', '<p>By the river, next to the mill.</p>')
  });
  branch(3, 'notes', { 'notes.txt': 'Hello' });
  branch(5, 'hang', {
    'index.html': `${page('<button>Book</button>\n\n\n<button>Rules</button>', '<p>By the river.</p>')}<script>if (innerWidth < 500) while (true) {}</script>`
  });
  branch(4, 'broken', { 'index.html': page('<button>Book</button>', '', 'body{color:#fff}') });
});
beforeEach(() => {
  comments = [];
  kept = [];
});
after(async () => {
  await site?.close();
});

test('it shows before and after, and says what is lost and what breaks', async () => {
  const idea = await tryouts.one(pull(1, 'Lose a button', 'lose')),
    { text, pictures } = letter(site.project, site.album, idea)!;
  assert.match(
    text,
    /^### How your app looks with this pull request\n\n#### Home\n\n\| Today \| With this pull request \|/
  );
  assert.match(text, /- Gone: \*\*Button “Rules”\*\*\n- New: Link “Prices for @\u200bdana”/);
  assert.match(
    text,
    /> \[!WARNING\]\n> Not right with it: Link “Prices for @\u200bdana” leads to a page that does not exist: \/gone\.html/
  );
  assert.match(text, /#### Home, on a phone/);
  assert.deepEqual(
    pictures.map(p => [p.view, p.which, p.rings.length]),
    [
      [0, 'before', 1],
      [0, 'after', 1],
      [1, 'before', 1],
      [1, 'after', 1]
    ]
  );
  assert.equal(await say(1, idea), 'https://example.com/0');
  assert.equal(kept.length, 4);
  assert.ok(
    !comments[0]!.body.includes('picture:') && comments[0]!.body.includes(`<img src="https://example.com/${kept[0]}"`)
  );
  assert.ok(!/<img|\| ---/.test(words(text)) && words(text).includes('Button “Rules”'));
});
test('a change further down is in both pictures', async () => {
  const { pictures } = letter(site.project, site.album, await tryouts.one(pull(2, 'Say where', 'below')))!;
  assert.ok(pictures.every(p => p.aim![1] > 900));
});
test('nothing to see means no comment, but an old one is brought up to date', async () => {
  const idea = await tryouts.one(pull(3, 'Notes', 'notes'));
  assert.equal(idea.state, 'same');
  assert.equal(await say(3, idea), null);
  assert.equal(comments.length, 0);
  comments.push({ pull: 3, body: `Old pictures ${MARK}` });
  assert.equal(await say(3, idea), 'https://example.com/0');
  assert.match(comments[0]!.body, /^### Nothing you can see changes/);
  assert.equal(comments.length, 1);
});
test('more work on it changes the comment instead of adding one', async () => {
  await say(4, await tryouts.one(pull(4, 'Break it', 'broken')));
  await say(4, await tryouts.one(pull(4, 'Break it', 'broken')));
  assert.equal(comments.length, 1);
  assert.match(comments[0]!.body, /hard to read/);
});
test('what cannot be shown any more is said, also when it is only on a phone', async () => {
  const idea = await tryouts.one(pull(5, 'Hang', 'hang')),
    { text } = letter(site.project, site.album, idea)!;
  assert.deepEqual([idea.state, idea.lost], ['ready', [{ view: 1, why: 'It took too long to open.' }]]);
  assert.match(
    text,
    /#### Home, on a phone\n\n> \[!WARNING\]\n> This page can be seen today, but not with this pull request\. It took too long to open\./
  );
  // Nothing was compared, so nobody may say that nothing changes.
  const clash = letter(site.project, site.album, {
    ...idea,
    state: 'clash',
    why: 'The app changed in the same places since then: index.html.',
    made: null,
    looks: [],
    lost: [],
    broken: 'It did not open.'
  })!;
  assert.match(
    clash.text,
    /^### With this pull request, the app cannot be shown\n\n> \[!NOTE\][^]*index\.html[^]*It did not open\./
  );
});
test('folders of this computer stay here, and building is no news', async () => {
  assert.equal(
    tidy('Rollup failed to resolve "./shop" from "C:\\\\Users\\\\dana\\\\AppData\\\\w0\\\\build.js".'),
    'Rollup failed to resolve "./shop" from "build.js".'
  );
  assert.equal(
    tidy("Cannot find module '/home/dana/work/w0/src/main.tsx' in /about/us"),
    "Cannot find module 'main.tsx' in /about/us"
  );
  const idea = await tryouts.one(pull(2, 'Say where', 'below'));
  await assert.rejects(
    say(2, {
      ...idea,
      state: 'failed',
      broken: 'This version has to be built first. Start Lookback with --build if you trust this repository.'
    }),
    /building is off/
  );
  assert.equal(comments.length, 0);
});
test('people put the pictures there from the try-outs', () =>
  site.visit(async at => {
    await at.locator('[data-room=tryouts]').click();
    const card = at.locator('.card', { hasText: 'Lose a button' });
    // All branches get their picture first, and one of them never opens. A slow computer needs its time for that.
    await card.locator('[data-post]').waitFor({ timeout: 240_000 });
    assert.match(
      await card.innerText(),
      /Not right with it: Link “Prices for @dana” leads to a page that does not exist/
    );
    assert.equal(await at.locator('[data-post]').count(), 1);
    await card.locator('[data-post]').dblclick();
    await card.getByText('on the pull request').locator('visible=true').first().waitFor();
    assert.equal(
      await card.locator('a', { hasText: 'on the pull request' }).getAttribute('href'),
      'https://example.com/0'
    );
    assert.equal(comments.length, 1);
  }));
