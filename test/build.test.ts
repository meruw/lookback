// A small app that has to be built, in a folder of its own, with a commit that does not build.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { findApp, isSource } from '../src/apps.ts';
import { Builder, reason } from '../src/build.ts';
import { Camera } from '../src/capture.ts';
import { chooseLinks, mainLine, type Project } from '../src/github.ts';
import { Repo } from '../src/repo.ts';
import { serve, type Host } from '../src/server.ts';
import { readSite, Source } from '../src/source.ts';
import { Album, type Timeline } from '../src/timeline.ts';

const dir = mkdtempSync(join(tmpdir(), 'lb-')),
  work = join(dir, 'work');
let repo: Repo, camera: Camera, host: Host, project: Project, source: Source, builder: Builder, timeline: Timeline;

const build = `import fs from 'node:fs';
const label = fs.readFileSync('src/label.txt', 'utf8').trim();
if (label === 'broken') { console.error('Error: label is broken'); process.exit(1); }
fs.mkdirSync('dist/assets', { recursive: true });
fs.writeFileSync('dist/assets/app.js', 'document.querySelector("#root").innerHTML = "<h1>Shop</h1><button>' + label + '</button>"');
fs.writeFileSync('dist/index.html', '<!doctype html><title>Shop</title><div id="root"></div><p>Secret: ' + (process.env.LB_TEST_SECRET ?? 'hidden') + '</p><script src="/assets/app.js"></script>');
`;
const steps: [string, Record<string, string>][] = [
  [
    'Start',
    {
      'package.json': '{"name":"all","private":true}',
      'server/package.json': '{"name":"server","scripts":{"build":"tsc"}}',
      'server/index.js': '',
      'apps/web/package.json': '{"name":"web","private":true,"scripts":{"build":"node build.mjs"}}',
      'apps/web/package-lock.json': '{"name":"web","lockfileVersion":3,"requires":true,"packages":{"":{"name":"web"}}}',
      'apps/web/build.mjs': build,
      'apps/web/index.html': '<div id="root"></div><script type="module" src="/src/main.js"></script>',
      'apps/web/src/label.txt': 'Add to cart'
    }
  ],
  ['Change the server only', { 'server/index.js': '// faster' }],
  ['Rename the button', { 'apps/web/src/label.txt': 'Buy now' }],
  ['Break it', { 'apps/web/src/label.txt': 'broken' }],
  ['Repair it', { 'apps/web/src/label.txt': 'Pay' }]
];

before(async () => {
  process.env.LB_TEST_SECRET = 'leaked';
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-C',
        work,
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.com',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'core.autocrlf=false',
        ...args
      ],
      { encoding: 'utf8' }
    ).trim();
  execFileSync('git', ['init', '--quiet', '--initial-branch=main', work]);
  const commits = steps.map(([message, files], i) => {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(work, name)), { recursive: true });
      writeFileSync(join(work, name), text);
    }
    git('add', '--all');
    git('commit', '--quiet', '--message', message);
    return {
      sha: git('rev-parse', 'HEAD'),
      date: new Date(Date.UTC(2026, 10, 1 + i)).toISOString(),
      message,
      author: 'Test'
    };
  });
  project = {
    repo: 'test/shop',
    branch: 'main',
    folder: '',
    base: '/',
    writable: false,
    hidden: false,
    url: null,
    live: null,
    commits,
    links: new Map()
  };
  [repo, camera] = await Promise.all([Repo.open(work, join(dir, 'repo.git')), Camera.open()]);
  builder = new Builder(repo, dir);
  source = new Source(project, repo, ['/'], builder, true);
  const album = new Album(join(dir, 'shots'));
  host = await serve(project, source, album);
  timeline = await album.fill(project, source, camera, 2);
  await builder.tidy();
});
after(async () => {
  delete process.env.LB_TEST_SECRET;
  await camera?.close();
  host?.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

test('the web app is found among other packages', async () => {
  assert.deepEqual(await findApp(repo, project.commits[0]!.sha), {
    kind: 'other',
    folder: 'apps/web',
    root: 'apps/web',
    lock: 'apps/web/package-lock.json'
  });
});
test('each version is built and compared', () => {
  assert.deepEqual(
    timeline.versions.map(v => [v.title, v.looks[0]!.changes.map(c => c.text)]),
    [
      ['Start', []],
      ['Rename the button', ['Button “Add to cart” now says “Buy now”']],
      ['Repair it', ['Button “Buy now” now says “Pay”']]
    ]
  );
});
test('work elsewhere in the repository needs no build', () => {
  assert.deepEqual(timeline.versions[0]!.unseen, ['Change the server only']);
});
test('a version that does not build says why', () => {
  assert.deepEqual(
    timeline.failed.map(f => [f.title, f.why]),
    [['Break it', 'It did not build. Error: label is broken']]
  );
});
test('a version that does not build is not tried again', async () => {
  // Another album, as if the person had asked for another page or language.
  const broken = timeline.failed[0]!.sha,
    other = new Album(join(dir, 'other shots'));
  writeFileSync(`${builder.site(broken)}.txt`, 'It did not build. This is what was remembered.');
  const again = new Source(project, repo, ['/'], builder, true);
  again.local = source.local;
  const second = await other.fill(project, again, camera, 2);
  assert.deepEqual(
    [second.versions.length, second.failed.map(f => f.why)],
    [3, ['It did not build. This is what was remembered.']]
  );
});
test('builds do not see the environment of this computer', async () => {
  const page = await source.read(project.commits[0]!.sha, '/');
  assert.match(page!.body.toString(), /Secret: hidden/);
});
test('a version can still be built after everything was tidied up', async () => {
  const sha = project.commits[0]!.sha,
    site = builder.site(sha),
    app = await findApp(repo, sha);
  rmSync(site, { recursive: true });
  await builder.build(sha, app!, 0);
  assert.ok(existsSync(join(site, 'index.html')));
  await builder.tidy();
});
test('working copies are removed and finished sites stay', () => {
  assert.equal(existsSync(join(dir, 'w0')), false);
  assert.equal(builder.has(project.commits[0]!.sha), true);
});
test('without permission nothing is built', async () => {
  const careful = new Source(project, repo, ['/'], new Builder(repo, join(dir, 'elsewhere')));
  await assert.rejects(careful.place(project.commits[0]!.sha, 0), /--build/);
});
test('a published copy is used when it is still there, also from a twin commit', async () => {
  const web = createServer((q, r) => {
    r.writeHead(q.url === '/gone' ? 404 : q.url === '/private' ? 302 : 200, {
      'content-type': 'text/html',
      location: '/login'
    });
    r.end('hi');
  }).listen(0, '127.0.0.1');
  await once(web, 'listening');
  const at = `http://127.0.0.1:${(web.address() as AddressInfo).port}`,
    [first, twin, third] = project.commits.map(c => c.sha) as [string, string, string];
  const links = new Map([
    [first, `${at}/gone`],
    [twin, `${at}/`],
    [third, `${at}/private`]
  ]);
  const linked = new Source({ ...project, links }, repo, ['/'], new Builder(repo, join(dir, 'elsewhere')));
  try {
    assert.equal((await linked.place(first, 0, [twin])).at('about/'), `${at}/about/`);
    await assert.rejects(linked.place(third, 0), /--build/);
  } finally {
    web.close();
    web.closeAllConnections();
  }
});
test('a finished site is served, but nothing outside it', async () => {
  const root = builder.site(project.commits[0]!.sha);
  assert.equal((await readSite(root, '/', '/assets/app.js'))?.type, 'text/javascript; charset=utf-8');
  assert.equal((await readSite(root, '/', '/shop/assets/app.js'))?.type, 'text/javascript; charset=utf-8');
  assert.equal((await readSite(root, '/', '/cart'))?.type, 'text/html; charset=utf-8');
  assert.equal(await readSite(root, '/', '/api/orders', false), null);
  assert.equal(await readSite(root, '/', '/..%2f..%2frepo.git/config.txt'), null);
  assert.equal(await readSite(root, '/', '/%E0%A4%A'), null);
});
test('pages that load source files are told apart', () => {
  assert.equal(isSource('<script type="module" src="/src/main.tsx"></script>'), true);
  assert.equal(isSource('<script src="/ident/theme.js"></script>'), false);
});
test('only links that belong to a single commit are used', () => {
  const d = (commitOid: string, environment: string, environmentUrl: string | null) => ({
    commitOid,
    environment,
    latestStatus: { environmentUrl, state: 'SUCCESS' }
  });
  const links = chooseLinks([
    d('a', 'Production – web', 'https://web-a.example'),
    d('b', 'Preview – web', 'https://web-b.example'),
    d('a', 'Production – docs', 'https://docs-a.example'),
    d('c', 'production', 'https://same.example'),
    d('d', 'production', 'https://same.example'),
    d('e', 'github-pages', 'https://pages.example'),
    d('f', 'Preview', null)
  ]);
  assert.deepEqual([...links].sort(), [
    ['a', 'https://web-a.example'],
    ['b', 'https://web-b.example']
  ]);
});
test('the reason for a failed build is the line that explains it', () => {
  assert.equal(
    reason(
      '\u001b[31merror during build:\u001b[39m\nCould not resolve "../name" from "src/App.tsx"\nfile: /tmp/w0/src/App.tsx\n    at error (node.js:1:2)'
    ),
    'Could not resolve "../name" from "src/App.tsx"'
  );
  assert.equal(
    reason('npm error code ETARGET\nnpm error notarget No matching version found for a@^9.'),
    'npm error notarget No matching version found for a@^9.'
  );
  assert.equal(
    reason('Build failed with 1 error:\nerrors: [Getter/Setter]\nCould not resolve "./tree"'),
    'Could not resolve "./tree"'
  );
  assert.equal(reason(''), 'No reason was given.');
});
test('only the main line of a branch is followed', () => {
  const c = (sha: string, ...parents: string[]) => ({
    sha,
    parents: parents.map(p => ({ sha: p })),
    commit: { message: sha, author: { name: 'T' }, committer: { date: '2026-11-01T00:00:00Z' } }
  });
  const all = [c('merge', 'two', 'side2'), c('side2', 'side1'), c('two', 'one'), c('side1', 'one'), c('one')];
  assert.deepEqual(
    mainLine(all, 10).map(x => x.sha),
    ['merge', 'two', 'one']
  );
  assert.deepEqual(
    mainLine(all, 2).map(x => x.sha),
    ['merge', 'two']
  );
  assert.deepEqual(mainLine([], 5), []);
});
