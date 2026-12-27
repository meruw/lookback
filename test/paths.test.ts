// Follows a screen that has no address: people get to it by clicking. One version renames a button on
// the way, one loses it, and one brings it back.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { record } from '../src/answers.ts';
import { Builder } from '../src/build.ts';
import { Camera } from '../src/capture.ts';
import type { Project } from '../src/github.ts';
import { comparePictures } from '../src/pictures.ts';
import { Repo } from '../src/repo.ts';
import { serve, type Host } from '../src/server.ts';
import { Source } from '../src/source.ts';
import { Album, viewsOf, type Timeline } from '../src/timeline.ts';

const dir = mkdtempSync(join(tmpdir(), 'lb-')),
  work = join(dir, 'work');
const app = (
  start: string,
  settings: string
) => `<!doctype html><html lang="en"><title>Courts</title><style>body{font:18px Arial}</style><main id="m"></main><script>
const m = document.getElementById('m'), show = { home: '<h1>Courts</h1>${start}', welcome: '<h1>Hello</h1><button onclick="go(\\'home\\')">Close</button>', app: '<h1>Your courts</h1><div style="cursor:pointer;width:90px" onclick="go(\\'settings\\')">Settings</div>', settings: '<h1>Settings</h1>${settings}' };
function go(to) { setTimeout(() => { m.innerHTML = show[to]; localStorage.setItem('seen', 1); }, 200); }
m.innerHTML = show[localStorage.getItem('seen') ? 'home' : 'welcome'];
</script>`;
const start = '<button onclick="go(\\\'app\\\')">Start the demo</button>',
  steps: [string, string][] = [
    ['Start', app(start, '<p>Nothing to set</p>')],
    ['Rename the button', app(start.replace('Start the demo', 'Start demo →'), '<p>Nothing to set</p>')],
    ['Add a setting', app(start, '<p>Nothing to set</p><button>Dark mode</button>')],
    ['Tidy the home page', app('', '<button>Dark mode</button>')],
    ['Bring it back', app(start, '<button>Dark mode</button>')]
  ];
let camera: Camera, host: Host, timeline: Timeline, site: Server;

before(async () => {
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
  const commits = steps.map(([message, html], i) => {
    writeFileSync(join(work, 'index.html'), html);
    git('add', '--all');
    git('commit', '--quiet', '--message', message);
    return {
      sha: git('rev-parse', 'HEAD'),
      date: new Date(Date.UTC(2026, 10, 1 + i, 12)).toISOString(),
      message,
      author: 'Test'
    };
  });
  const project: Project = {
    repo: 'test/courts',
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
  const [repo, eye] = await Promise.all([Repo.open(work, join(dir, 'repo.git')), Camera.open()]),
    views = viewsOf(['/ > Close > Start the demo > Settings']);
  camera = eye;
  const source = new Source(
      project,
      repo,
      views.map(v => v.page),
      new Builder(repo, dir)
    ),
    album = new Album(join(dir, 'shots'), views);
  host = await serve(project, source, album);
  timeline = await album.fill(project, source, camera);
  site = createServer((_, r) => {
    r.writeHead(200, { 'content-type': 'text/html' }).end(steps[0]![1]);
  });
  await new Promise<void>(done => {
    site.listen(0, '127.0.0.1', done);
  });
});
after(async () => {
  host?.close();
  await camera?.close();
  site?.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

test('a path is written as people say it', () => {
  assert.deepEqual(
    viewsOf(['about/', '/ > Start > Settings', '/']).map(v => [v.name, v.page, v.steps]),
    [
      ['/about', 'about/', []],
      ['Home > Start > Settings', '/', ['Start', 'Settings']],
      ['Home', '/', []]
    ]
  );
});
test('the screen behind the clicks is followed, and a broken way is loud', () => {
  assert.deepEqual(
    timeline.versions.map(v => [v.title, v.looks[0]!.changes.map(c => `${c.loud ? 'LOUD ' : ''}${c.text}`)]),
    [
      ['Start', []],
      ['Add a setting', ['Button “Dark mode”']],
      ['Tidy the home page', ['LOUD The way to this screen is blocked: “Start the demo” is not there']],
      ['Bring it back', ['The way to this screen is open: “Start the demo” is there']]
    ]
  );
  assert.deepEqual(timeline.versions[0]!.unseen, ['Rename the button']);
});
test('clicking never changes anything, and never takes one button for another', async () => {
  const sent: string[] = [],
    shop = createServer((q, r) => {
      if (q.method !== 'GET') sent.push(`${q.method} ${q.url}`);
      r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        .end(`<!doctype html><title>Shop</title><h1>Projects</h1><a href="/prices">Prices</a><ul><li style="cursor:pointer" onclick="fetch('/made', { method: 'POST' })">Create workspace</li></ul>
<button onclick="fetch('/gone', { method: 'DELETE' })">Unsubscribe</button><button onclick="fetch('/new', { method: 'POST' }); this.after(document.createElement('hr'), 'Done')">☰</button><form method="post" action="/form"><button>Send</button></form>
<div style="height:1500px"></div><button onclick="document.querySelector('h1').textContent = 'Clicked'">Far below</button>`);
    });
  await new Promise<void>(done => {
    shop.listen(0, '127.0.0.1', done);
  });
  const go = (...steps: string[]) =>
    camera.shoot(`http://127.0.0.1:${(shop.address() as AddressInfo).port}/`, '2026-11-01', { steps });
  try {
    assert.equal((await go('Delete workspace')).page.blocked, 'Delete workspace');
    assert.equal((await go('Subscribe')).page.blocked, 'Subscribe');
    assert.equal((await go('Create workspace')).page.blocked, undefined);
    assert.equal((await go('☰')).page.blocked, undefined);
    await go('Unsubscribe');
    assert.ok(
      (await go('Send')).page.items.some(i => i.name === 'Projects'),
      'a form that is not sent leaves the page where it is'
    );
    assert.deepEqual(
      (await go('Prices', 'Send')).page.items.filter(i => i.kind === 'heading').map(i => i.name),
      ['Projects']
    );
    assert.deepEqual(sent, []);
    // After a click further down, the picture still starts at the top, where the boxes are counted from.
    const { page, png } = await go('Far below'),
      title = page.items.find(i => i.name === 'Clicked')!,
      plain = await go();
    assert.ok(title.box[1] < 100);
    assert.ok(comparePictures(plain.png, png).regions.every(r => r.box[1] < 100));
  } finally {
    shop.close();
  }
});
test('what people type stays theirs', async () => {
  const form = createServer((_, r) => {
    r.writeHead(200, { 'content-type': 'text/html' }).end(
      '<!doctype html><title>Form</title><a href="#">Menu</a><input id="key" value=""><select><option>One</select><ul><li style="cursor:pointer">Plan</li></ul><button>Settings</button><p hidden>x</p>'
    );
  });
  await new Promise<void>(done => {
    form.listen(0, '127.0.0.1', done);
  });
  const file = join(dir, 'typed.json');
  try {
    const kept = await record(`http://127.0.0.1:${(form.address() as AddressInfo).port}/`, file, {
      headless: true,
      visit: async page => {
        await page.getByText('Menu').click();
        await page.locator('#key').fill('sk_live_0123456789abcdef');
        await page.locator('#key').click();
        await page.locator('select').click();
        await page.getByText('Plan').click();
        await page.getByText('Settings').click();
      }
    });
    assert.equal(kept.last, '/ > Menu > Plan > Settings');
    assert.ok(!readFileSync(file, 'utf8').includes('sk_live'));
  } finally {
    form.close();
  }
});
test('the way is learned by watching', async () => {
  const kept = await record(`http://127.0.0.1:${(site.address() as AddressInfo).port}/`, join(dir, 'answers.json'), {
    headless: true,
    visit: async page => {
      for (const name of ['Close', 'Start the demo', 'Settings']) await page.getByText(name, { exact: true }).click();
      await page.getByText('Nothing to set').waitFor();
    }
  });
  assert.equal(kept.last, '/ > Close > Start the demo > Settings');
});
