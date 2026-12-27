// The rooms next to the history: branches shown as the app would look with them, and wishes that
// become issues. The project is a real one in a folder, and GitHub is played by a few lines.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { chromium, type Page as Tab } from 'playwright-core';
import { Builder } from '../src/build.ts';
import { Camera } from '../src/capture.ts';
import type { Commit, Project } from '../src/github.ts';
import { plain } from '../src/markdown.ts';
import { Repo } from '../src/repo.ts';
import { Refusal, Restorer, type Hub } from '../src/restore.ts';
import { serve, type Host } from '../src/server.ts';
import { Source } from '../src/source.ts';
import { Album } from '../src/timeline.ts';
import { Tryouts, type Pull } from '../src/tryouts.ts';
import { Turn } from '../src/turn.ts';
import { Wishes, type Asked, type Written } from '../src/wishes.ts';

const page = (title: string, body: string, note = 'Open until ten.') =>
  `<!doctype html>\n<html lang="en">\n<meta name="viewport" content="width=device-width">\n<title>Courts</title>\n<link rel="stylesheet" href="style.css">\n<h1>${title}</h1>\n\n<p>${note}</p>\n<p>Four courts by the river.</p>\n<p>Bring your own racket.</p>\n\n${body}\n`;
const IDENTITY = {
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com'
};
const git = (at: string, ...args: string[]) =>
  execFileSync('git', ['-C', at, '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...IDENTITY }
  }).trim();
let place: Source;
let pulls: () => Promise<Pull[]>, studio: () => Promise<Camera>, turn: Turn;
let dir: string,
  work: string,
  origin: string,
  camera: Camera,
  project: Project,
  repo: Repo,
  album: Album,
  restorer: Restorer,
  tryouts: Tryouts,
  wishes: Wishes,
  host: Host,
  issues: Written[],
  said: string[];

const put = (message: string, files: Record<string, string>) => {
  for (const [name, text] of Object.entries(files)) writeFileSync(join(work, name), text);
  git(work, 'add', '--all');
  git(work, 'commit', '--quiet', '--message', message);
  return git(work, 'rev-parse', 'HEAD');
};
const head = () => git(origin, 'rev-parse', 'main'),
  file = (name: string) => git(origin, 'show', `main:${name}`);
const hub: Hub = {
  head: async () => head(),
  me: async () => ({ name: 'Dana', email: '1+dana@users.noreply.github.com' }),
  commit: async (tree, parent, message) => ({
    sha: git(origin, 'commit-tree', tree, '-p', parent, '-m', message),
    date: new Date().toISOString(),
    message,
    author: 'Dana'
  }),
  advance: async sha => {
    git(origin, 'update-ref', 'refs/heads/main', sha);
  },
  publish: async sha => {
    await repo.push(sha, 'main');
  }
};

before(async () => {
  camera = await Camera.open();
});
after(async () => {
  await camera?.close();
});
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'lb-'));
  origin = join(dir, 'origin.git');
  work = join(dir, 'work');
  execFileSync('git', ['init', '--quiet', '--initial-branch=main', work]);
  const style = 'body{font:18px Arial;margin:40px}\n',
    one = put('Start', {
      'index.html': page('Book a court', '<button>Book</button>'),
      'style.css': style,
      'notes.md': 'Hello\n'
    });
  git(work, 'branch', 'finished');
  const branch = (name: string, message: string, files: Record<string, string>) => {
    git(work, 'checkout', '--quiet', '-b', name, one);
    put(message, files);
    git(work, 'checkout', '--quiet', 'main');
  };
  branch('green', 'Make the button green for @dana, closes #7', {
    'style.css': `${style}button{background:#2f7d5b;color:#fff;font-size:30px}\n`
  });
  branch('title', 'Another title', { 'index.html': page('Play tonight', '<button>Book</button>') });
  branch('words', 'Write the notes', { 'notes.md': 'Hello again\n' });
  git(work, 'checkout', '--quiet', '--orphan', 'gh-pages');
  put('Publish', { 'index.html': 'Something else' });
  git(work, 'checkout', '--quiet', 'main');
  const two = put('Reword the title', { 'index.html': page('Book a court today', '<button>Book</button>') });
  execFileSync('git', ['clone', '--quiet', '--bare', work, origin]);
  const at = (sha: string, message: string, day: number): Commit => ({
    sha,
    message,
    author: 'Test',
    date: new Date(Date.UTC(2026, 10, day, 12)).toISOString()
  });
  project = {
    repo: 'test/courts',
    branch: 'main',
    folder: '',
    base: '/',
    writable: true,
    hidden: true,
    url: null,
    live: null,
    commits: [at(one, 'Start', 1), at(two, 'Reword the title', 2)],
    links: new Map()
  };
  repo = await Repo.open(origin, join(dir, 'repo.git'));
  turn = new Turn();
  studio = () => Camera.open();
  pulls = async () => [
    { number: 5, title: 'A green button', branch: 'green', own: true },
    { number: 6, title: 'From a stranger', branch: 'main', own: false }
  ];
  const source = (place = new Source(project, repo, ['/'], new Builder(repo, dir)));
  album = new Album(join(dir, 'shots'));
  restorer = new Restorer(project, repo, hub, turn);
  issues = [];
  said = [];
  tryouts = new Tryouts({ project, repo, source, album, studio: () => studio(), turn, pulls: () => pulls() });
  wishes = new Wishes(
    project,
    album,
    () => studio(),
    {
      issues: async () => issues,
      keep: async (picture, name) => {
        writeFileSync(join(dir, name), picture);
        return `https://example.com/${name}`;
      },
      open: async (title, body) =>
        issues.push({
          number: issues.length + 1,
          title,
          body,
          open: true,
          dropped: false,
          date: '2026-11-02T13:00:00Z',
          closed: null,
          by: null
        }),
      reopen: async (issue, comment) => {
        Object.assign(issues[issue - 1]!, { open: true, closed: null, by: null });
        said.push(comment);
      }
    },
    join(dir, 'wishes')
  );
  host = await serve(project, source, album, { restorer, studio, tryouts, wishes });
  await album.fill(project, source, camera);
});
afterEach(() => {
  host.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const text = (l: { changes: { type: string; text: string }[] } | null | undefined) =>
  l?.changes.map(c => `${c.type}: ${c.text}`);

test('every branch is shown as the app would look with it', async () => {
  await tryouts.look();
  assert.deepEqual(Object.fromEntries(tryouts.ideas.map(i => [i.branch, [i.title, i.pull, i.state, i.files]])), {
    green: ['A green button', 5, 'ready', 1],
    title: ['Another title', null, 'clash', 0],
    words: ['Write the notes', null, 'same', 1]
  });
  const green = tryouts.ideas.find(i => i.branch === 'green')!;
  // It started before the title was reworded, and still shows the title of today.
  assert.deepEqual(text(green.looks[0]), ['changed: Button “Book” is bigger']);
  assert.match(tryouts.ideas.find(i => i.branch === 'title')!.why!, /same places since then: index\.html/);
  assert.ok(
    (await album.picture(tryouts.ideas.at(-1)!.shown)).length > 1000,
    'a branch that clashes is shown as it is'
  );
  assert.equal(tryouts.strangers, 1);
  assert.equal(head(), project.commits[1]!.sha);
  // The same question again needs no new picture.
  const made = green.made;
  await tryouts.look();
  assert.equal(
    tryouts.ideas.find(i => i.branch === 'green'),
    green
  );
  assert.equal(green.made, made);
});
test('what was shown is what is kept, and it can be taken back', async () => {
  await tryouts.look();
  const now = head(),
    green = tryouts.ideas.find(i => i.branch === 'green')!,
    draft = await tryouts.real(green.made!, now, restorer);
  await restorer.keep(draft, now, commit => {
    album.accept(commit);
  });
  assert.equal(git(origin, 'rev-parse', 'main^{tree}'), git(repo.dir, 'rev-parse', `${green.made}^{tree}`));
  assert.equal(git(origin, 'rev-parse', 'main^1'), now);
  assert.equal(git(origin, 'rev-parse', 'main^2'), git(origin, 'rev-parse', 'green'));
  assert.equal(git(origin, 'log', '-1', '--format=%an %s', 'main'), 'Dana Keep "A green button"');
  assert.deepEqual(text(album.timeline.versions.at(-1)!.looks[0]), ['changed: Button “Book” is bigger']);
  assert.ok((await album.picture(draft.commit.sha)).length > 1000);
  await assert.rejects(
    tryouts.real(green.made!, head(), restorer),
    (e: unknown) => e instanceof Refusal && /out of date/.test(e.message)
  );
  await tryouts.look();
  assert.deepEqual(tryouts.ideas.map(i => i.branch).sort(), ['title', 'words']);
});
test('a second try-out never takes back the first one', async () => {
  // Two ideas for different files, so both fit into the app.
  git(work, 'checkout', '--quiet', '-b', 'more', project.commits[1]!.sha);
  put('More courts', { 'courts.html': page('Courts', '<p>Nine of them.</p>') });
  git(work, 'push', '--quiet', origin, 'more');
  await tryouts.look();
  const idea = (branch: string) => tryouts.ideas.find(i => i.branch === branch)!,
    first = head(),
    green = idea('green').made!,
    more = idea('more').made!;
  await restorer.keep(await tryouts.real(green, first, restorer), first, commit => {
    album.accept(commit);
  });
  const second = head();
  // While the ideas are put together again, the old ones are still on the screen.
  let go = () => {};
  const old = pulls,
    slow = new Promise<void>(done => {
      go = done;
    });
  pulls = async () => {
    await slow;
    return old();
  };
  const looking = tryouts.look();
  assert.equal(tryouts.head, first, 'old ideas keep the name of the version they were made for');
  for (const head of [first, second])
    await assert.rejects(tryouts.real(more, head, restorer), (e: unknown) => e instanceof Refusal);
  go();
  await looking;
  const again = idea('more').made!;
  assert.notEqual(again, more);
  await restorer.keep(await tryouts.real(again, second, restorer), second, commit => {
    album.fold(commit);
  });
  assert.match(file('style.css'), /#2f7d5b/);
  assert.match(file('courts.html'), /Nine of them/);
});
test('two branches with the same work are two ideas', async () => {
  git(origin, 'branch', 'twin', 'green');
  await tryouts.look();
  assert.deepEqual(tryouts.ideas.map(i => [i.branch, i.state]).sort(), [
    ['green', 'ready'],
    ['title', 'clash'],
    ['twin', 'ready'],
    ['words', 'same']
  ]);
});
test('what could not be shown is not offered, and is tried again when asked', async () => {
  let broken = true;
  const real = studio;
  studio = async () => {
    const c = await real();
    if (broken) c.shoot = () => Promise.reject(new Error('It took too long.'));
    return c;
  };
  await tryouts.look();
  const green = tryouts.ideas.find(i => i.branch === 'green')!;
  assert.deepEqual([green.state, green.why], ['failed', 'It cannot be shown. It took too long.']);
  await assert.rejects(tryouts.real(green.made!, head(), restorer), /better left alone/);
  broken = false;
  await tryouts.look();
  assert.equal(tryouts.ideas.find(i => i.branch === 'green')!.state, 'failed');
  await tryouts.look(true);
  assert.equal(tryouts.ideas.find(i => i.branch === 'green')!.state, 'ready');
});
test('without a connection it says so once, instead of trying for ever', async () => {
  let asked = 0;
  pulls = async () => {
    asked++;
    throw new Error('error connecting to api.github.com');
  };
  const at = `http://localhost:${host.port}`,
    { key } = (await fetch(`${at}/api/timeline`).then(r => r.json())) as { key: string },
    ask = (more = '') =>
      fetch(`${at}/api/tryouts${more}`, { headers: { 'x-lookback-key': key } }).then(r => r.json()) as Promise<{
        busy: boolean;
        read: boolean;
        problem: string | null;
      }>;
  const settle = async () => {
    let got = await ask();
    for (let turn = 0; got.busy && turn < 50; turn++) {
      await new Promise(done => setTimeout(done, 50));
      got = await ask();
    }
    return got;
  };
  assert.match((await settle()).problem!, /could not be read/);
  await settle();
  await settle();
  assert.equal(asked, 1);
  await ask('?again=1');
  await settle();
  assert.equal(asked, 2);
});
test('what a person does goes first, and a picture in the making is no obstacle', async () => {
  let go = () => {};
  const held = new Promise<void>(done => {
      go = done;
    }),
    looking = turn.take('taking the picture of a try-out', () => held, true),
    newest = head();
  assert.equal((await restorer.plan(project.commits[0]!.sha, newest)).files, 1);
  const draft = restorer.draft(newest, newest);
  setTimeout(go, 100);
  assert.equal((await draft).files, 1);
  await looking;
  await turn.take('changing the project', () => assert.rejects(restorer.draft(newest, newest), /changing the project/));
});
test('a page with the date of today is not a change', async () => {
  // The page says which day it is, and the branch is older than the version it is compared with.
  const clock = page('Today', '<p id="d"></p><script>d.textContent = new Date().toDateString()</script>');
  git(work, 'checkout', '--quiet', 'main');
  const sha = put('Say the date', { 'index.html': clock });
  git(work, 'checkout', '--quiet', '-b', 'red');
  put('A red title', { 'style.css': 'body{font:18px Arial;margin:40px}\nh1{color:#c00;font-size:60px}\n' });
  git(work, 'push', '--quiet', origin, 'main', 'red');
  const commit = { sha, message: 'Say the date', author: 'Test', date: '2026-11-09T12:00:00Z' };
  await repo.fetch();
  project.commits.push(commit);
  await album.sketch(commit, camera, place);
  album.accept(commit);
  await tryouts.look();
  assert.deepEqual(text(tryouts.ideas.find(i => i.branch === 'red')!.looks[0]), ['changed: Title “Today” is bigger']);
});
test('a wish becomes an issue that says everything', async () => {
  const sha = project.commits[1]!.sha,
    thing = album.things(0).find(t => t.name === 'Book')!,
    box = thing.seen.at(-1)!.slice(1, 5) as [number, number, number, number],
    ask: Asked = { text: 'Make it bigger\nI cannot find it.', sha, view: 0, box, kind: 'button', name: 'Book' };
  assert.equal(await wishes.make(ask), 1);
  const [{ title, body }] = issues as [Written];
  assert.equal(title, 'Make it bigger');
  assert.match(
    body,
    /^Make it bigger\nI cannot find it\.\n\n\*\*Where:\*\* Home\n\*\*What:\*\* Button “Book”, at the top left\n/
  );
  assert.match(body, /!\[The app, with a red ring[^\]]*\]\(https:\/\/example\.com\/\w+\.webp\)/);
  assert.deepEqual(
    (await wishes.list()).map(w => [w.text, w.state, w.what, w.where, w.view, w.box, w.seen]),
    [['Make it bigger\nI cannot find it.', 'open', 'Button “Book”', 'Home', 0, box, 1]]
  );
  Object.assign(issues[0]!, { open: false, closed: '2026-11-02T14:00:00Z', by: sha });
  assert.deepEqual(
    (await wishes.list()).map(w => [w.state, w.done]),
    [['done', 1]]
  );
  // The commit that closed it came in with a branch, so it is not in line itself.
  Object.assign(issues[0]!, { by: 'e'.repeat(40) });
  assert.deepEqual(
    (await wishes.list()).map(w => [w.state, w.done]),
    [['done', 1]]
  );
  await wishes.again(1, 'Bigger still');
  assert.match(said[0]!, /^Bigger still\n/);
  await assert.rejects(wishes.again(1, ''), /still open/);
  for (const [wrong, why] of [
    [{ sha: 'f'.repeat(40) }, /does not know/],
    [{ view: 4 }, /does not know/],
    [{ text: '  ' }, /should be different/]
  ] as const)
    await assert.rejects(wishes.make({ ...ask, ...wrong }), why);
});
test('names on the page and issues of others cannot do harm', async () => {
  const sha = project.commits[1]!.sha;
  await wishes.make({
    text: 'Change it',
    sha,
    view: 0,
    box: [10, 10, 50, 50],
    kind: 'button',
    name: '--> @dana ![x](http://evil.example)'
  });
  assert.ok(!/@dana|!\[x\]\(http/.test(issues[0]!.body.replace(/<!--.*-->/, '')), issues[0]!.body);
  assert.equal(issues[0]!.body.match(/-->/g)!.length, 1);
  assert.equal(
    plain('Ask @dana & &commat;eve\n# about #12, GH-3 or https://evil.example and www.evil.example'),
    'Ask @\u200bdana &amp; &amp;commat;eve #\u200b about #\u200b12, GH-\u200b3 or https:\u200b//evil.example and www\u200b.evil.example'
  );
  assert.equal((await wishes.list())[0]!.what, 'Button “--> @dana ![x](http://evil.example)”');
  issues.push(
    ...[
      '{"sha":1,"view":"Home computer"}',
      '{',
      '{"sha":"x","view":"Home computer","box":["<img>",1,2,3],"kind":"constructor"}'
    ].map((m, i) => ({ ...issues[0]!, number: i + 2, body: `Hi\n<!-- lookback:wish ${m} -->` }))
  );
  assert.deepEqual(
    (await wishes.list()).slice(1).map(w => [w.number, w.box, w.what, w.seen]),
    [[4, null, null, null]]
  );
});
test('an agent on this computer gets words and a picture', async () => {
  const said = await wishes.copy({
    text: 'Make it blue',
    sha: project.commits[1]!.sha,
    view: 0,
    box: null,
    kind: null,
    name: ''
  });
  assert.match(
    said,
    /^Make it blue\n\nWhere: Home \(page \/, 1280 by 800\)\nSeen in: test\/courts, version “Reword the title”/
  );
  assert.ok(existsSync(/Picture: (.*)$/m.exec(said)![1]!));
  assert.equal(issues.length, 0);
});

async function visit(job: (at: Tab) => Promise<void>) {
  const browser = await chromium.launch({ channel: 'msedge' }).catch(() => chromium.launch({ channel: 'chrome' })),
    wrong: string[] = [];
  try {
    const at = await browser.newPage({ viewport: { width: 1280, height: 860 } });
    at.on('pageerror', e => {
      wrong.push(e.message);
    });
    at.on('response', r => {
      if (r.status() >= 500) wrong.push(`${r.status()} ${r.url()}`);
    });
    await at.goto(`http://localhost:${host.port}`);
    await at.locator('#rooms button').first().waitFor();
    await job(at);
    assert.deepEqual(wrong, []);
  } finally {
    await browser.close();
  }
}
test('people choose a try-out by looking at it', () =>
  visit(async at => {
    await at.locator('[data-room=tryouts]').click();
    await at.locator('.card [data-keep]').first().waitFor();
    await at.locator('.card.busy').first().waitFor({ state: 'detached' });
    assert.match(await at.locator('#room h1').innerText(), /^3 try-outs/);
    const card = at.locator('.card', { hasText: 'A green button' });
    assert.match(await card.innerText(), /Pull request #5, 1 commit.*\n[\s\S]*Changed\s+Button “Book” is bigger/);
    assert.match(await at.locator('#room').innerText(), /1 pull request comes from other people/);
    await card.locator('[data-keep]').click();
    assert.equal(await at.locator('#keept').innerText(), 'Keep “A green button”?');
    await at.locator('#keep button[value=yes]').click();
    await at.locator('#toast').getByText('is part of your app now').waitFor();
    assert.match(file('style.css'), /#2f7d5b/);
    assert.match(await at.locator('#title').innerText(), /Keep "A green button"/);
    await at.locator('[data-act=undo]').click();
    await at.locator('#toast').getByText('as it was before').waitFor();
    assert.ok(!/#2f7d5b/.test(file('style.css')));
  }));
test('people point at something and wish', () =>
  visit(async at => {
    await at.locator('[data-act=wish]').click();
    await at.locator('#wish').waitFor();
    const pic = (await at.locator('#wpic').boundingBox())!,
      [x, y, w, h] = album
        .things(0)
        .find(t => t.name === 'Book')!
        .seen.at(-1)!
        .slice(1, 5) as [number, number, number, number],
      k = pic.width / 1280;
    await at.mouse.click(pic.x + (x + w / 2) * k, pic.y + (y + h / 2) * k);
    assert.match(await at.locator('#wwhat').innerText(), /^About: Button “Book”/);
    await at.locator('#wtext').fill('Make it bigger');
    await at.locator('[data-wish=github]').click();
    await at.locator('#room h1').getByText('1 wish open').waitFor();
    assert.equal(issues[0]!.title, 'Make it bigger');
    assert.match(await at.locator('.rows li').innerText(), /Make it bigger\s+Button “Book”, Home, Nov 2\s+Waiting/);
  }));
test('from the start page, an app that has to be built is one click away', async () => {
  const app = join(dir, 'app'),
    run = (...args: string[]) => git(app, ...args);
  execFileSync('git', ['init', '--quiet', '--initial-branch=main', app]);
  writeFileSync(join(app, 'index.html'), '<div id="root"></div><script type="module" src="/src/main.tsx"></script>');
  writeFileSync(join(app, 'package.json'), '{"devDependencies":{"vite":"1"}}');
  run('add', '--all');
  run('commit', '--quiet', '--message', 'Start');
  const built: Project = {
      ...project,
      repo: 'test/app',
      commits: [{ sha: run('rev-parse', 'HEAD'), message: 'Start', author: 'Test', date: '2026-11-01T12:00:00Z' }]
    },
    copy = await Repo.open(app, join(dir, 'app.git')),
    source = new Source(built, copy, ['/'], new Builder(copy, dir)),
    empty = new Album(join(dir, 'none'));
  host.close();
  host = await serve(built, source, empty, { studio: () => Camera.open(), home: 'http://localhost:4321/' });
  await empty.fill(built, source, camera);
  const browser = await chromium.launch({ channel: 'msedge' }).catch(() => chromium.launch({ channel: 'chrome' }));
  try {
    const at = await browser.newPage();
    await at.goto(`http://localhost:${host.port}`);
    assert.equal(await at.locator('#wait a').getAttribute('href'), 'http://localhost:4321/#settings=test%2Fapp&build');
    assert.equal(await at.locator('#brand a').getAttribute('href'), 'http://localhost:4321/');
  } finally {
    await browser.close();
  }
});
test('other websites learn nothing, not even from what they cannot read', async () => {
  const at = `http://localhost:${host.port}`,
    from = (path: string, more: Record<string, string>) =>
      new Promise<number>((done, fail) => {
        request(at + path, { headers: more }, r => {
          r.resume();
          done(r.statusCode!);
        })
          .on('error', fail)
          .end();
      });
  const image = { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'no-cors', 'sec-fetch-dest': 'image' };
  assert.deepEqual(
    await Promise.all([
      from(`/shots/0/${head()}.png`, image),
      from('/api/wishes', image),
      from('/api/timeline', { ...image, 'sec-fetch-site': 'same-site' }),
      from('/', { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' }),
      from(`/shots/0/${head()}.png`, { ...image, 'sec-fetch-site': 'same-origin' })
    ]),
    [403, 403, 403, 200, 200]
  );
});
test('without permission nothing is written', async () => {
  const other = await serve(project, new Source(project, repo, ['/'], new Builder(repo, dir)), album, {
      studio: () => Camera.open(),
      tryouts,
      wishes
    }),
    at = `http://localhost:${other.port}`;
  try {
    const { key } = (await fetch(`${at}/api/timeline`).then(r => r.json())) as { key: string },
      ask = (path: string, body: object) =>
        fetch(at + path, {
          method: 'POST',
          headers: { origin: at, 'content-type': 'application/json', 'x-lookback-key': key },
          body: JSON.stringify(body)
        }).then(async r => [r.status, (await r.text()).slice(0, 60)]);
    assert.deepEqual(await ask('/api/wish', { how: 'github', text: 'Hi', sha: project.commits[1]!.sha, view: 0 }), [
      409,
      '{"why":"Changes are off, so nothing is written on GitHub. Copy the wish for your agent instead'.slice(0, 60)
    ]);
    assert.equal((await ask('/api/restore', { keep: 'x', head: head() }))[0], 405);
    assert.equal((await fetch(`${at}/api/tryouts`)).status, 409);
    assert.equal(issues.length, 0);
  } finally {
    other.close();
  }
});
