// An app that shows nothing without its server: people sign in, and their orders come from another
// address. It is shown once, and then its server is turned off.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { Answers, record, safe } from '../src/answers.ts';
import { Builder } from '../src/build.ts';
import { Camera } from '../src/capture.ts';
import type { Project } from '../src/github.ts';
import { Repo } from '../src/repo.ts';
import { serve, type Host } from '../src/server.ts';
import { Source } from '../src/source.ts';
import { Album, viewsOf } from '../src/timeline.ts';

const dir = mkdtempSync(join(tmpdir(), 'lb-')),
  work = join(dir, 'work'),
  book = join(dir, 'answers.json');
const SIGNATURE = 'c2lnbmF0dXJlLW9mLXRoZS1zZXJ2ZXI',
  REFRESH = 'r3fr3sh-0123456789abcdef',
  PASSWORD = 'correct-horse-9';
const token = () =>
  `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.${Buffer.from(JSON.stringify({ name: 'Dana', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.${SIGNATURE}`;
const app = (
  api: string,
  extra: string
) => `<!doctype html><html lang="en"><title>Orders</title><style>body{font:18px Arial}</style><main id="m"></main><script>
const m = document.getElementById('m'), saved = JSON.parse(localStorage.getItem('session') ?? 'null'), alive = saved && JSON.parse(atob(saved.access_token.split('.')[1])).exp * 1000 > Date.now();
if (!alive) {
  m.innerHTML = '<h1>Sign in</h1><input id="p" type="password" aria-label="Password"><button>Enter</button>';
  m.querySelector('button').onclick = async () => { const r = await fetch('/api/login', { method: 'POST', body: JSON.stringify({ password: p.value }) }); if (r.ok) { localStorage.setItem('session', JSON.stringify(await r.json())); location.reload(); } };
} else (async () => {
  const me = await (await fetch('/api/me')).json(), headers = { authorization: 'Bearer ' + saved.access_token, 'content-type': 'application/json' };
  const orders = await (await fetch('${api}/orders?limit=5&now=' + Date.now(), { headers })).json();
  const total = await (await fetch('${api}/graphql', { method: 'POST', headers, body: JSON.stringify({ operationName: 'Total', at: Date.now() }) })).json();
  m.innerHTML = '<h1>Hello, ' + me.name + '</h1>' + orders.map(o => '<p>' + o.what + ', ' + Math.round((Date.now() - o.when) / 6e4) + ' minutes ago</p>').join('') + '<h2>Total $' + total.sum + '</h2>${extra}';
})();
</script>`;
let site: Server, api: Server, camera: Camera, host: Host, project: Project, repo: Repo, apiAt: string;

before(async () => {
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'content-type': 'application/json'
  };
  api = createServer((q, r) => {
    if (q.method === 'OPTIONS') return r.writeHead(204, cors).end();
    if (!q.headers.authorization?.includes(SIGNATURE)) return r.writeHead(401, cors).end('{}');
    let body = '';
    q.on('data', b => {
      body += b;
    }).on('end', () => {
      r.writeHead(200, cors).end(
        JSON.stringify(
          q.url!.startsWith('/orders')
            ? [
                { what: 'Two rackets', when: Date.now() - 6e5 },
                { what: 'Balls', when: Date.now() - 12e5 }
              ]
            : { sum: body.includes('Total') ? 84 : 0 }
        )
      );
    });
  });
  await new Promise<void>(done => {
    api.listen(0, '127.0.0.1', done);
  });
  apiAt = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  site = createServer((q, r) => {
    if (q.url === '/api/login') {
      let body = '';
      q.on('data', b => {
        body += b;
      }).on('end', () => {
        r.writeHead(body.includes(PASSWORD) ? 200 : 401, { 'content-type': 'application/json' }).end(
          JSON.stringify({ access_token: token(), refresh_token: REFRESH })
        );
      });
      return;
    }
    if (q.url === '/api/me') return r.writeHead(200, { 'content-type': 'application/json' }).end('{"name":"Dana"}');
    r.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'sid=0123456789012345678901234567; HttpOnly' }).end(
      app(apiAt, '')
    );
  });
  await new Promise<void>(done => {
    site.listen(0, '127.0.0.1', done);
  });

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
  const commits = (
    [
      ['Show the orders', '<button>Pay</button>'],
      ['Lose the button', '']
    ] as const
  ).map(([message, extra], i) => {
    writeFileSync(join(work, 'index.html'), app(apiAt, extra));
    git('add', '--all');
    git('commit', '--quiet', '--message', message);
    return {
      sha: git('rev-parse', 'HEAD'),
      date: new Date(Date.UTC(2025, 1, 1 + i)).toISOString(),
      message,
      author: 'Test'
    };
  });
  project = {
    repo: 'test/orders',
    branch: 'main',
    folder: '',
    base: '/',
    writable: false,
    hidden: true,
    url: null,
    live: null,
    commits,
    links: new Map()
  };
  [repo, camera] = await Promise.all([Repo.open(work, join(dir, 'repo.git')), Camera.open()]);
});
after(async () => {
  host?.close();
  await camera?.close();
  site?.close();
  api?.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const look = async (tag: string) => {
  const source = new Source(project, repo, ['/'], new Builder(repo, dir)),
    album = new Album(join(dir, 'shots'), viewsOf(), tag);
  host?.close();
  host = await serve(project, source, album);
  return album.fill(project, source, camera);
};

test('without answers there is only a door', async () => {
  const t = await look('');
  assert.equal(t.versions.length, 1);
});
test('the app is shown once, and what opens the account is left out', async () => {
  const kept = await record(`http://127.0.0.1:${(site.address() as AddressInfo).port}/`, book, {
    headless: true,
    visit: async page => {
      await page.locator('#p').fill(PASSWORD);
      await page.locator('button').click();
      await page.locator('h2').waitFor();
    }
  });
  assert.equal(kept.last, '/');
  const text = readFileSync(book, 'utf8'),
    all =
      text +
      (JSON.parse(text) as { answers: { base64: string }[] }).answers
        .map(a => Buffer.from(a.base64, 'base64').toString())
        .join();
  for (const secret of [SIGNATURE, REFRESH, PASSWORD, '0123456789012345678901234567'])
    assert.ok(!all.includes(secret), secret);
  assert.match(all, /Two rackets/);
});
test('every old version gets the same answers, with the server turned off', async () => {
  site.close();
  site.closeAllConnections();
  api.close();
  api.closeAllConnections();
  camera.answers = (await Answers.read(book))!;
  const t = await look(`with ${camera.answers.print}`);
  assert.deepEqual(
    t.versions.map(v => [v.title, v.looks[0]!.changes.map(c => c.text), v.looks[0]!.alone]),
    [
      ['Show the orders', [], false],
      ['Lose the button', ['Button “Pay”'], false]
    ]
  );
  const page = JSON.parse(
    readFileSync(
      join(
        dir,
        'shots',
        readdirSync(join(dir, 'shots'))
          .filter(f => f.startsWith(project.commits[0]!.sha) && f.endsWith('.json'))
          .find(f => readFileSync(join(dir, 'shots', f), 'utf8').includes('Dana'))!
      ),
      'utf8'
    )
  ) as { items: { name: string }[] };
  assert.deepEqual(
    page.items.map(i => i.name),
    ['Hello, Dana', 'Two rackets, 10 minutes ago', 'Balls, 20 minutes ago', 'Total $84', 'Pay']
  );
});
test('only keys are removed, not words', () => {
  assert.equal(
    safe('{"password":"Password","label":"Your access token","api_key":"sk_live_0123456789"}'),
    '{"password":"Password","label":"Your access token","api_key":"removed-by-lookback"}'
  );
  assert.equal(safe('hello'), 'hello');
});
