// A person says that a button must stay. One version renames it, one pushes it down, and one takes it away on
// phones. The branches and the names are real ones in a folder.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { raise } from '../src/alerts.ts';
import { Camera } from '../src/capture.ts';
import { Promises, sentence } from '../src/promises.ts';
import { letter } from '../src/pull.ts';
import { Restorer, type Hub } from '../src/restore.ts';
import { Tryouts } from '../src/tryouts.ts';
import { Refusal, Turn } from '../src/turn.ts';
import { Site } from './site.ts';

const page = (button: string, above = 0, more = '') =>
  `<!doctype html>\n<html lang="en"><meta name="viewport" content="width=device-width"><title>Courts</title><style>body{font:18px Arial;margin:40px}@media(max-width:600px){.wide{display:none}}</style>\n<h1>Courts</h1>\n<div style="height:${above}px"></div>\n${button}\n<p>Four courts by the river.</p>\n${more}\n<div style="height:900px"></div>\n<h2>Where we are</h2>\n<script>for (const b of document.querySelectorAll('button')) b.onclick = () => { b.title = 'Done' }</script>\n`;
const book = '<button>Book a court</button>',
  now = '<button>Book your court</button>';
let site: Site, promises: Promises, tryouts: Tryouts, ids: Record<string, string>;
before(async () => {
  site = await Site.make(
    [
      ['Start', { 'index.html': page(book) }],
      ['Reword it', { 'index.html': page(now) }],
      ['Add a big picture', { 'index.html': page(now, 1000) }],
      ['Move it up again', { 'index.html': page(now) }],
      ['Hide it on phones', { 'index.html': page(now.replace('<button', '<button class="wide"')) }],
      [
        'Say more',
        { 'index.html': page(now.replace('<button', '<button class="wide"'), 0, '<p>Bring your own balls.</p>') }
      ]
    ],
    {
      phone: true,
      extras: site => {
        promises = new Promises({
          project: site.project,
          repo: site.repo,
          album: site.album,
          desk: {
            mark: async (ref, name, sha) => {
              const id = ref.split('/').at(-1)!;
              site.git('-C', site.origin, 'tag', '-a', id, '-m', name, sha);
              site.git('-C', site.origin, 'update-ref', ref, `refs/tags/${id}`);
              site.git('-C', site.origin, 'update-ref', '-d', `refs/tags/${id}`);
            },
            unmark: async ref => {
              site.git('-C', site.origin, 'update-ref', '-d', ref);
            }
          }
        });
        tryouts = new Tryouts({
          project: site.project,
          repo: site.repo,
          source: site.source,
          album: site.album,
          studio: () => Camera.open('en-US'),
          turn: new Turn(),
          pulls: async () => [],
          vows: sha => promises.foresee(sha)
        });
        return { promises, tryouts, restorer: new Restorer(site.project, site.repo, {} as Hub) };
      }
    }
  );
  const branch = (name: string, html: string) => {
    site.git('checkout', '--quiet', '-b', name, 'main');
    site.put(name, { 'index.html': html });
    site.git('push', '--quiet', site.origin, name);
    site.git('checkout', '--quiet', 'main');
  };
  branch('lose', page('<button class="wide">Delete all</button>', 0, '<p>Bring your own balls.</p>'));
  branch('mend', page(now, 0, '<p>Bring your own balls.</p>'));
  branch(
    'title',
    page(now.replace('<button', '<button class="wide"'), 0, '<p>Bring your own balls.</p>').replace(
      '<h1>Courts',
      '<h1>Our courts'
    )
  );
});
after(async () => {
  await site?.close();
});
const at = (version: number, name: string, view = 0) => {
  const { sha } = site.album.timeline.versions[version]!,
    thing = site.album.page(sha, view)!.items.find(i => i.name === name)!;
  return { sha, view, box: thing.box };
};

test('what must stay is followed from version to version, whatever it is called', async () => {
  assert.equal(site.album.timeline.versions.length, 6);
  await promises.make({ ...at(0, 'Book a court'), top: true, words: false });
  await new Promise(done => setTimeout(done, 5));
  await promises.make({ ...at(0, 'Courts'), top: false, words: true });
  const all = await promises.list(),
    [button, title] = all;
  ids = { button: button!.id, title: title!.id };
  assert.deepEqual(
    all.map(p => [p.text, p.state, p.why]),
    [
      ['Button “Book a court” on Home, without scrolling', 'broken', 'it is gone on a phone'],
      ['Title “Courts” on Home, with exactly these words', 'kept', null]
    ]
  );
  assert.deepEqual(
    [button!.screens, button!.top, button!.since!.title, button!.version, button!.shown, button!.view],
    [['computer', 'phone'], ['computer', 'phone'], 'Hide it on phones', 4, 3, 1]
  );
  assert.equal(button!.by, 'Test');
});
test('nobody can promise the same twice, or something without a name', async () => {
  for (const [what, why] of [
    [at(0, 'Book a court'), /promised already/],
    [{ ...at(0, 'Courts'), box: [1, 2, 3, 4] }, /does not know that thing/],
    [{ ...at(0, 'Courts'), sha: 'f'.repeat(40) }, /does not know that thing/]
  ] as const)
    await assert.rejects(
      promises.make({ ...what, box: what.box as never, top: false, words: false }),
      (e: unknown) => e instanceof Refusal && why.test(e.message)
    );
});
test('a branch that would lose it says so, and so does the sign on GitHub', async () => {
  await tryouts.look();
  const idea = (name: string) => tryouts.ideas.find(i => i.branch === name)!,
    lose = idea('lose');
  assert.deepEqual(lose.vows, [
    {
      text: 'Button “Book a court” on Home, without scrolling',
      does: 'breaks',
      why: '“Delete all” took its place on a computer'
    },
    { text: 'Title “Courts” on Home, with exactly these words', does: 'keeps', why: null }
  ]);
  assert.deepEqual(sentence(lose), {
    state: 'failure',
    text: 'Button “Book a court” on Home, without scrolling: “Delete all” took its place on a computer'
  });
  assert.match(
    letter(site.project, site.album, lose)!.text,
    /^### How your app looks with this pull request\n\n> \[!CAUTION\]\n> \*\*Something that must stay would be lost\*\*\n> - Button “Book a court” on Home, without scrolling: “Delete all” took its place on a computer/
  );
  assert.deepEqual(
    idea('mend').vows.map(v => v.does),
    ['repairs', 'keeps']
  );
  assert.deepEqual(sentence(idea('mend')).state, 'success');
  assert.deepEqual(idea('title').vows, [
    { text: 'Button “Book a court” on Home, without scrolling', does: 'still', why: 'it is gone on a phone' },
    { text: 'Title “Courts” on Home, with exactly these words', does: 'breaks', why: 'it says “Our courts”' }
  ]);
  // Where the sign is a rule, every pull request needs one: also those that change nothing, or cannot be checked.
  const plain = { state: 'same', broken: null, vows: [] };
  assert.deepEqual(
    [
      sentence(plain),
      sentence({ ...plain, state: 'failed' }),
      sentence({ ...plain, state: 'clash' }),
      sentence({ ...plain, vows: [{ text: '', does: 'unsure', why: '' }] })
    ].map(s => s.state),
    ['success', 'failure', 'failure', 'success']
  );
});
test('a promise that is made later counts for the try-outs that were looked at before', async () => {
  const { id } = await promises.make({ ...at(5, 'Bring your own balls.'), top: false, words: false }),
    of = (name: string) => tryouts.ideas.find(i => i.branch === name)!.vows.length;
  assert.equal(of('title'), 2);
  await tryouts.judge();
  assert.equal(of('title'), 3);
  await promises.release(id);
  await tryouts.look();
  assert.equal(of('title'), 2);
});
test('an alert tells it too', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lb-')),
    file = join(dir, 'alerts.json'),
    said: string[] = [];
  const desk = {
      find: async () => null,
      open: async (title: string, body: string) => said.push(`${title}\n${body}`),
      close: async () => {}
    },
    all = site.project.commits.splice(4),
    last = site.album.timeline.versions.splice(4);
  try {
    await raise(site.project, site.album, desk, file, undefined, []);
    site.project.commits.push(...all);
    site.album.timeline.versions.push(...last);
    await raise(site.project, site.album, desk, file, undefined, await promises.list());
    assert.equal(said.length, 1);
    assert.match(
      said[0]!,
      /- \*\*Home:\*\* Button “Book a court” on Home, without scrolling must stay, but it is gone on a phone/
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test('people promise it where they see it, and let it go in the check-up', () =>
  site.visit(async at => {
    await promises.release(ids.title!);
    await at.reload();
    await at.waitForSelector('#rooms:not([hidden])');
    const box = await at.locator('#stage').boundingBox(),
      title = site.album.page(site.album.timeline.versions.at(-1)!.sha)!.items.find(i => i.name === 'Courts')!.box;
    await at.mouse.click(
      box!.x + ((title[0] + 20) / 1280) * box!.width,
      box!.y + ((title[1] + 10) / 800) * box!.height
    );
    await at.locator('[data-vow=make]').click();
    assert.equal(await at.textContent('#vowt'), 'Title “Courts” must stay');
    await at.locator('#vow .main').click();
    await at.getByText('Lookback keeps an eye on it from now on.').waitFor();
    assert.match(await at.locator('#acts').innerText(), /You said that this must stay\./);
    await at.locator('[data-vow=see]').click();
    assert.equal(await at.textContent('#room h1'), '1 thing is not right today');
    assert.match(
      await at.locator('.vows').innerText(),
      /Not since Nov 5, with “Hide it on phones”: it is gone on a phone\./
    );
    await at.waitForFunction(() =>
      [...document.querySelectorAll<HTMLCanvasElement>('.vows canvas')].every(c => c.width > 100)
    );
    if (process.env.LOOKBACK_LOOK)
      await at.screenshot({ path: `${process.env.LOOKBACK_LOOK}/promises.png`, fullPage: true });
    await at.locator('.vows li', { hasText: 'Title' }).locator('button', { hasText: 'It may go' }).click();
    await at.waitForFunction(() => document.querySelectorAll('.vows li').length === 1);
    assert.equal((await promises.list()).length, 1);
  }));
