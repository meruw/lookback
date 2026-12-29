// What is in the folder of a person and not on GitHub: what counts, how the app looks with it, and that nothing
// in the folder is ever touched.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { Camera } from '../src/capture.ts';
import { Folders } from '../src/folders.ts';
import { cloneAt, Here, told } from '../src/here.ts';
import { options, Wrong } from '../src/options.ts';
import { Tryouts } from '../src/tryouts.ts';
import { Turn } from '../src/turn.ts';
import { Site } from './site.ts';

const page = (more = '<button onclick="this.title=1">Book</button>', title = 'Book a court') =>
  `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Courts</title><link rel="stylesheet" href="style.css"><h1>${title}</h1>\n\n<p>Open until ten.</p>\n<p>Four courts by the river.</p>\n\n${more}\n`;
const style = 'body{font:18px Arial;margin:40px}\n';
let site: Site, tryouts: Tryouts, here: Here, all: Folders;
const write = (name: string, text: string) => {
    mkdirSync(join(site.work, name, '..'), { recursive: true });
    writeFileSync(join(site.work, name), text);
  },
  make = (slow = false) =>
    new Here({
      ...{ project: site.project, repo: site.repo, tryouts, folder: site.work, slow },
      file: join(site.dir, 'folder.txt')
    }),
  said = () => here.idea?.looks[0]?.changes.map(c => `${c.type}: ${c.text}`),
  files = async (sha: string) => [...(await site.repo.files(sha)).keys()].sort();

before(async () => {
  site = await Site.make(
    [
      ['Start', { 'index.html': page(), 'style.css': style, '.gitignore': 'secret.txt\nout/\n' }],
      ['Say when', { 'index.html': page(undefined, 'Book a court for today') }]
    ],
    {
      extras: s => {
        tryouts = new Tryouts({
          ...{ project: s.project, repo: s.repo, source: s.source, album: s.album },
          ...{ studio: () => Camera.open('en-US'), turn: new Turn(), pulls: async () => [] }
        });
        site = s;
        s.git('remote', 'add', 'origin', 'https://github.com/Test/App.git');
        all = new Folders({ project: s.project, repo: s.repo, tryouts, folder: s.work });
        return { tryouts, here: all };
      }
    }
  );
});
after(async () => {
  await here?.stop();
  await all?.stop();
  await site?.close();
});
beforeEach(() => {
  site.git('reset', '--quiet', '--hard', site.project.commits.at(-1)!.sha);
  site.git('clean', '--quiet', '-fd');
});

test('a folder says which project it is', async () => {
  assert.deepEqual((await cloneAt(site.work))!.repos, ['Test/App']);
  assert.equal(await cloneAt(join(site.dir, 'nowhere')), null);
  for (const address of [
    'git@github.com:you/app.git',
    'ssh://git@github.com:22/you/app',
    'https://someone@github.com/you/app/'
  ]) {
    site.git('remote', 'add', 'other', address);
    assert.deepEqual((await cloneAt(site.work))!.repos.sort(), ['Test/App', 'you/app'], address);
    site.git('remote', 'remove', 'other');
  }
});

test('nothing to commit is nothing to see', async () => {
  here = make();
  await here.look();
  assert.deepEqual([here.idea, here.files, here.problem, here.stale], [null, 0, null, false]);
  assert.match(told(here, 'Say when').text, /^Nothing to commit/);
  assert.equal(told(here, '').bad, false);
});

test('changed, new and deleted files are seen, and the folder stays as it is', async () => {
  here = make();
  write(
    'index.html',
    page('<img src="pictures/new one.svg" alt="The river" width="300" height="200">', 'Book a court for today')
  );
  write(
    'pictures/new one.svg',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 2"><rect width="3" height="2" fill="teal"/></svg>'
  );
  write('secret.txt', 'ignored');
  write('.env.local', 'KEY=1');
  write('.env.example', 'KEY=');
  rmSync(join(site.work, 'style.css'));
  const before = site.git('status', '--porcelain'),
    index = statSync(join(site.work, '.git/index')).mtimeMs,
    refs = site.git('for-each-ref');
  await here.look();
  assert.equal(here.problem, null);
  assert.deepEqual(await files(here.idea!.shown), ['.env.example', '.gitignore', 'index.html', 'pictures/new one.svg']);
  assert.ok(said()!.includes('gone: Button “Book”'), said()!.join('; '));
  assert.ok(said()!.includes('new: Image “The river”'), said()!.join('; '));
  assert.equal(here.idea!.state, 'ready');
  assert.equal(site.git('status', '--porcelain'), before);
  assert.equal(statSync(join(site.work, '.git/index')).mtimeMs, index);
  assert.equal(site.git('for-each-ref'), refs);
  assert.equal(readFileSync(join(site.work, '.env.local'), 'utf8'), 'KEY=1');
  const { text, bad } = told(here, 'Say when');
  assert.match(text, /compared with “Say when” on GitHub:\n {2}Removed: Button “Book”/);
  assert.equal(bad, true);
});

test('it only takes a picture again when something changed', async () => {
  here = make();
  write('style.css', `${style}h1{color:teal}`);
  await here.look();
  const { shown } = here.idea!;
  await here.look();
  assert.equal(here.idea!.shown, shown);
  write('style.css', `${style}h1{color:teal;font-size:70px}`);
  await here.look(false);
  assert.deepEqual([here.idea!.shown, here.stale, here.busy], [shown, true, false]);
  await here.look();
  assert.notEqual(here.idea!.shown, shown);
  assert.equal(here.stale, false);
  assert.ok(tryouts.shows(shown), 'the page may still show the one before');
  write('notes.txt', 'Nobody sees this.');
  await here.look();
  assert.ok(!tryouts.shows(shown));
});

test('commits that are not on GitHub count too', async () => {
  here = make();
  write('index.html', page('', 'Book a court for today'));
  site.git('commit', '--quiet', '--all', '--message', 'Tidy up');
  await here.look();
  assert.deepEqual([here.files, here.ahead], [0, 1]);
  assert.deepEqual(said(), ['gone: Button “Book”']);
});

test('a folder that is behind is put together with what is new on GitHub', async () => {
  const first = site.project.commits[0]!.sha;
  here = make();
  site.git('reset', '--quiet', '--hard', first);
  write('style.css', `${style}button{font-size:60px}`);
  await here.look();
  assert.equal(here.idea!.state, 'ready');
  assert.deepEqual(said(), ['changed: Button “Book” is bigger']);
  write('index.html', page(undefined, 'Play tennis'));
  await here.look();
  assert.equal(here.idea!.state, 'clash');
  assert.match(told(here, '').text, /^GitHub has newer changes\. Conflicts in index\.html\. Pull them first\.$/);
});

test('people hear what is wrong with a folder', async () => {
  here = make();
  const place = (path: string) =>
    here.place(path).then(
      () => null,
      (e: Error) => e.message
    );
  assert.match((await place('my-app'))!, /^Enter the full path/);
  assert.match((await place(join(site.dir, 'nowhere')))!, /no Git repo/);
  execFileSync('git', ['init', '--quiet', join(site.dir, 'other')]);
  assert.equal(await place(join(site.dir, 'other')), 'This folder isn’t a copy of test/app.');
  assert.equal(await place(` "${site.work}" `), null);
  assert.equal(await place(join(site.work, '.git', '..')), null);
  // The next time it is known.
  const again = new Here({
    ...{ project: site.project, repo: site.repo, tryouts },
    file: join(site.dir, 'folder.txt')
  });
  await again.look();
  assert.ok(again.root);
  const lost = new Here({ ...{ project: site.project, repo: site.repo, tryouts } });
  await lost.look();
  assert.deepEqual([lost.root, lost.read, lost.problem], [null, true, null]);
});

test('a command can name the folder instead of the repo', () => {
  for (const folder of ['.', '..', './my-app', '../my-app', '/home/me/my-app', '~/my-app', 'C:\\my-app', 'C:/my-app']) {
    const { name, here, settings } = options([folder, '--check']);
    assert.deepEqual([name, here, settings.folder], [null, folder, folder]);
  }
  assert.deepEqual(options(['you/app', '--folder', '../app']).settings.folder, '../app');
  assert.equal(options(['you/app']).here, null);
  assert.throws(() => options(['--check']), Wrong);
  assert.throws(() => options(['.', '--check', '--once']), Wrong);
});

test('people see their changes next to GitHub, and the page follows what they save', async () => {
  write('index.html', page('', 'Book a court for today'));
  here = make();
  await site.visit(async at => {
    await at.locator('[data-room=here] i.loud').getByText('1').waitFor();
    await at.locator('[data-room=here]').click();
    await at.locator('#room h1').getByText('1 visible change').waitFor();
    assert.match(await at.locator('.twice ul').innerText(), /Removed\s+Button “Book”/);
    assert.equal(await at.locator('.twice .pic').first().locator('svg path').count(), 1);
    assert.equal(await at.locator('.twice .pic').last().locator('svg path').count(), 0);
    await at.waitForFunction(() =>
      [...document.querySelectorAll<HTMLImageElement>('.twice img')].every(i => i.naturalWidth)
    );
    write('index.html', page(undefined, 'Book a court for today'));
    await at.locator('#room h1').getByText('Nothing to commit').waitFor();
    assert.equal(await at.locator('[data-room=here] i').count(), 0);
    await at.locator('[data-here=move]').click();
    await at.locator('#hfolder').fill(site.dir);
    await at.locator('#where-here button').click();
    await at.locator('#toast').getByText('There’s no Git repo in this folder.').waitFor();
    await at.locator('#hfolder').fill(site.work);
    await at.locator('#where-here button').click();
    await at.locator('#room h1').getByText('Nothing to commit').waitFor();
  });
});
