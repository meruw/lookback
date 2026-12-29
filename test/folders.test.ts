// Several people or agents work in a folder each, all of the same clone: every one is found, shown next to the
// others, and left as it is.
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, afterEach, before, test } from 'node:test';
import { Camera } from '../src/capture.ts';
import { copiesOf, Folders } from '../src/folders.ts';
import type { Here } from '../src/here.ts';
import { Tryouts } from '../src/tryouts.ts';
import { Turn } from '../src/turn.ts';
import { Site } from './site.ts';

const page = (more = '<button onclick="this.title=1">Book</button>', title = 'Book a court') =>
  `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Courts</title><link rel="stylesheet" href="style.css"><h1>${title}</h1>\n\n<p>Open until ten.</p>\n\n${more}\n`;
const style = 'body{font:18px Arial;margin:40px}\n';
let site: Site, tryouts: Tryouts, all: Folders, served: Folders;
const at = (name: string) => join(site.dir, 'copies', name),
  write = (name: string, file: string, text: string) => {
    writeFileSync(join(at(name), file), text);
  },
  /** A copy of the folder for an agent, on a branch of its own or on none. */
  copy = (name: string, branch = true) => {
    mkdirSync(join(site.dir, 'copies'), { recursive: true });
    site.git('worktree', 'add', '--quiet', ...(branch ? ['-b', name] : ['--detach']), at(name));
  },
  make = (slow = false) => new Folders({ project: site.project, repo: site.repo, tryouts, folder: site.work, slow }),
  names = () => all.shown.folders.map(h => h.name),
  said = (h: Here) => h.idea?.looks[0]?.changes.map(c => `${c.type}: ${c.text}`);

before(async () => {
  site = await Site.make([['Start', { 'index.html': page(), 'style.css': style }]], {
    extras: s => {
      tryouts = new Tryouts({
        ...{ project: s.project, repo: s.repo, source: s.source, album: s.album },
        ...{ studio: () => Camera.open('en-US'), turn: new Turn(), pulls: async () => [] }
      });
      site = s;
      s.git('remote', 'add', 'origin', 'https://github.com/test/app.git');
      return { tryouts, here: (all = served = make()) };
    }
  });
});
after(async () => {
  await served?.stop();
  await site?.close();
});
afterEach(async () => {
  if (all !== served) await all.stop();
  for (const path of await copiesOf(site.work)) site.git('worktree', 'remove', '--force', path);
  site.git('worktree', 'prune');
  for (const branch of site.git('branch', '--format=%(refname:short)').split('\n'))
    if (branch.trim() && branch.trim() !== 'main') site.git('branch', '--quiet', '-D', branch.trim());
  site.git('reset', '--quiet', '--hard');
  site.git('clean', '--quiet', '-fd');
});

test('the copies of a folder are found, but not itself or one that is gone', async () => {
  assert.deepEqual(await copiesOf(site.work), []);
  copy('evening');
  copy('with a space', false);
  copy('gone');
  rmSync(at('gone'), { recursive: true });
  const found = await copiesOf(site.work);
  assert.deepEqual(found.map(p => p.split('/').at(-1)).sort(), ['evening', 'with a space']);
  // From a copy, the first folder is one of the others.
  assert.equal((await copiesOf(at('evening'))).length, 2);
  assert.deepEqual(await copiesOf(site.dir), []);
});

test('each one is seen, and none is touched', async () => {
  copy('evening');
  copy('lessons');
  copy('loose', false);
  copy('idle');
  write('evening', 'index.html', page(''));
  write('lessons', 'index.html', page('<button onclick="this.title=1">Book</button><a href="#a">Lessons</a>'));
  site.git('-C', at('lessons'), 'commit', '--quiet', '--all', '--message', 'Offer lessons');
  write('loose', 'notes.txt', 'Nobody sees this.');
  const states = () => ['evening', 'lessons', 'loose'].map(n => site.git('-C', at(n), 'status', '--porcelain')),
    [before, refs] = [states(), site.git('for-each-ref')];
  all = make();
  await all.look();
  assert.deepEqual(names(), ['evening', 'lessons', 'loose']);
  const [evening, lessons, loose] = all.shown.folders as [Here, Here, Here];
  assert.deepEqual(said(evening), ['gone: Button “Book”']);
  assert.deepEqual(said(lessons), ['new: Link “Lessons”']);
  assert.deepEqual([lessons.files, lessons.ahead, evening.files, evening.ahead], [0, 1, 1, 0]);
  assert.equal(loose.idea!.state, 'same');
  assert.deepEqual([all.first.idea, all.busy], [null, false]);
  assert.deepEqual(states(), before);
  assert.equal(site.git('for-each-ref'), refs);

  // Only the one that changed gets a new picture, and one that is gone takes its picture with it.
  const [was, other] = [evening.idea!.shown, lessons.idea!.shown];
  write('evening', 'index.html', page('', 'Play tonight'));
  site.git('worktree', 'remove', '--force', at('lessons'));
  await all.look();
  assert.deepEqual(names(), ['evening', 'loose']);
  assert.notEqual(all.shown.folders[0]!.idea!.shown, was);
  assert.ok(!tryouts.shows(other));
});

test('two with the same changes share a picture, and it stays as long as one needs it', async () => {
  copy('one', false);
  copy('two', false);
  for (const name of ['one', 'two']) write(name, 'index.html', page('', 'Play tonight'));
  all = make();
  await all.look();
  const [one, two] = all.shown.folders as [Here, Here];
  assert.equal(one.idea!.shown, two.idea!.shown);
  site.git('worktree', 'remove', '--force', at('one'));
  await all.look();
  assert.deepEqual(names(), ['two']);
  assert.ok(tryouts.shows(two.idea!.shown));
});

test('with a build, only the folder that people ask for gets a picture', async () => {
  copy('one');
  copy('two');
  for (const name of ['one', 'two']) write(name, 'index.html', page('', `Play in ${name}`));
  all = make(true);
  await all.look(false);
  assert.deepEqual(
    all.shown.folders.map(h => [h.name, h.stale, h.idea]),
    [
      ['one', true, null],
      ['two', true, null]
    ]
  );
  await all.look(true, true, all.shown.folders[1]!.root);
  assert.deepEqual(
    all.shown.folders.map(h => [h.name, h.stale, h.idea !== null]),
    [
      ['one', true, false],
      ['two', false, true]
    ]
  );
});

test('of many folders, those that people work in now are shown', async () => {
  for (let i = 1; i <= 8; i++) {
    copy(`try-${i}`);
    write(`try-${i}`, 'index.html', page('', `Try ${i}`));
    await new Promise(done => setTimeout(done, 20));
  }
  all = make(true);
  await all.look(false);
  assert.deepEqual([names(), all.shown.more], [[3, 4, 5, 6, 7, 8].map(i => `try-${i}`), 2]);
  // The one that people named is there in any case.
  writeFileSync(join(site.work, 'style.css'), `${style}h1{color:teal}`);
  write('try-1', 'index.html', page('', 'The first again'));
  await all.look(false);
  assert.deepEqual(names(), ['main', 'try-1', 'try-5', 'try-6', 'try-7', 'try-8']);
});

test('people see all of them at once, open one, and go back', async () => {
  copy('evening');
  copy('lessons');
  write('evening', 'index.html', page(''));
  all = served;
  await site.visit(async at => {
    // One folder with changes needs no choice, wherever it is.
    await at.locator('[data-room=here] i.loud').getByText('1').waitFor();
    await at.locator('[data-room=here]').click();
    await at.locator('#room h1').getByText('1 visible change').waitFor();
    assert.match(await at.locator('#room .here').first().innerText(), /copies\/evening, branch evening/);

    write('lessons', 'index.html', page('<button onclick="this.title=1">Book</button><a href="#a">Lessons</a>'));
    await at.locator('#room h1').getByText('2 folders with changes').waitFor();
    const cards = at.locator('.every article');
    assert.deepEqual(await cards.locator('h2').allInnerTexts(), ['On GitHub', 'evening', 'lessons']);
    await cards.nth(2).getByText('Link “Lessons”', { exact: true }).waitFor();
    assert.match(await cards.nth(1).innerText(), /Removed\s+Button “Book”/);
    await at.waitForFunction(() =>
      [...document.querySelectorAll<HTMLImageElement>('.every img')].every(i => i.naturalWidth)
    );
    assert.equal(await at.locator('[data-room=here] i.loud').innerText(), '2');

    // The whole card is the button, so what is under the mouse is not the picture itself.
    await cards.nth(2).locator('.pic').click({ force: true });
    await at.locator('#room h1').getByText('1 visible change').waitFor();
    assert.deepEqual(await at.locator('.twice figcaption').allInnerTexts(), ['On GitHub', 'lessons']);
    assert.equal(await at.locator('[data-room=here] i.loud').innerText(), '2');
    await at.locator('[data-here=all]').click();
    await at.locator('#room h1').getByText('2 folders with changes').waitFor();
    assert.equal(await at.evaluate(() => (document.activeElement as HTMLElement).textContent), 'lessons');

    // What becomes the same as GitHub leaves the page.
    write('lessons', 'index.html', page());
    await at.locator('#room h1').getByText('1 visible change').waitFor();
    assert.equal(await at.locator('.every').count(), 0);
  });
});

test('with a build, each card has a button for its own picture', async () => {
  let own!: Folders;
  const slow = await Site.make([['Start', { 'index.html': page(), 'style.css': style }]], {
    extras: s => {
      s.git('remote', 'add', 'origin', 'https://github.com/test/app.git');
      const parts = { project: s.project, repo: s.repo },
        more = { studio: () => Camera.open('en-US'), turn: new Turn(), pulls: async () => [] },
        tries = new Tryouts({ ...parts, source: s.source, album: s.album, ...more });
      own = new Folders({ ...parts, tryouts: tries, folder: s.work, slow: true });
      return { tryouts: tries, here: own };
    }
  });
  try {
    for (const name of ['evening', 'lessons']) {
      const dir = join(slow.dir, name);
      slow.git('worktree', 'add', '--quiet', '-b', name, dir);
      writeFileSync(join(dir, 'index.html'), page('', `Play in the ${name}`));
    }
    await slow.visit(async at => {
      await at.locator('[data-room=here]').click();
      await at.locator('#room h1').getByText('2 folders with changes').waitFor();
      const cards = at.locator('.every article'),
        ask = at.locator('.every [data-here=look]');
      assert.deepEqual([await ask.count(), await at.locator('.every img').count()], [2, 1]);
      await cards.nth(2).locator('[data-here=look]').click();
      await cards.nth(2).locator('img').waitFor();
      await at.waitForFunction(() => document.querySelectorAll('.every [data-here=look]').length === 1);
      assert.equal(await cards.nth(1).locator('img').count(), 0);
      assert.match(await cards.nth(1).innerText(), /1 file isn’t committed/);
      // More changes keep the picture, and say that it is an older one.
      writeFileSync(join(slow.dir, 'lessons', 'index.html'), page('', 'Another title'));
      await cards.nth(2).getByText('You saved more changes since this screenshot.').waitFor();
      assert.equal(await ask.count(), 2);
    });
  } finally {
    await own.stop();
    await slow.close();
  }
});
