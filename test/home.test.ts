// The start page: projects are chosen and set up with clicks. GitHub and the projects are made up
// here, because this is only about the page and about who may ask it for something.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { chromium } from 'playwright-core';
import { PNG } from 'pngjs';

const dir = mkdtempSync(join(tmpdir(), 'lb-'));
process.env.LOOKBACK_CACHE = dir;
const { home, nameOf, tidy } = await import('../src/home.ts'),
  { launcher, shortcut } = await import('../src/desktop.ts'),
  { Refusal } = await import('../src/turn.ts');
type Settings = import('../src/session.ts').Settings;

const mine = (name: string, more = {}) => ({
  name,
  about: `All about ${name}`,
  hidden: false,
  pushed: new Date().toISOString(),
  language: 'TypeScript',
  color: '#3178c6',
  writable: true,
  web: true,
  ...more
});
let app: Server, host: Awaited<ReturnType<typeof home>>, log: unknown[], at: string, key: string;

before(async () => {
  // Plays the local address of every project.
  app = createServer((_, r) => {
    r.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><h1>The history</h1>');
  });
  await new Promise<void>(done => {
    app.listen(0, '127.0.0.1', done);
  });
  mkdirSync(join(dir, 'dana__courts'), { recursive: true });
  writeFileSync(join(dir, 'dana__courts', 'cover.png'), PNG.sync.write(new PNG({ width: 80, height: 50 })));
});
after(() => {
  host?.close();
  app?.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});
beforeEach(async () => {
  host?.close();
  log = [];
  rmSync(join(dir, 'recent.json'), { force: true });
  host = await home(
    { port: 0, phone: true },
    {
      mine: async () => ({
        login: 'dana',
        repos: [
          mine('dana/courts', { hidden: true }),
          mine('dana/<b>odd</b>'),
          mine('dana/scripts', { web: false, language: 'Python' })
        ]
      }),
      peek: async name => ({
        writable: name.startsWith('dana/'),
        hidden: false,
        about: 'A club',
        builds: name === 'dana/courts',
        page: true
      }),
      open: async (name, settings) => {
        if (name === 'dana/broken') throw new Error('gh: Not Found (HTTP 404)');
        log.push(['open', name, settings]);
        const { port } = app.address() as AddressInfo;
        return {
          port,
          address: `http://localhost:${port}/`,
          settings,
          close: async () => {
            log.push(['close', name]);
          }
        };
      },
      record: async (name, address) => {
        log.push(['record', name, address]);
        return { count: 3, last: '/play' };
      },
      shortcut: async () => 'Lookback.cmd'
    }
  );
  at = `http://localhost:${host.port}`;
  key = ((await fetch(`${at}/api/home`).then(r => r.json())) as { key: string }).key;
});
const post = (path: string, body: object, headers: Record<string, string> = {}) =>
  fetch(at + path, {
    method: 'POST',
    headers: { origin: at, 'content-type': 'application/json', 'x-lookback-key': key, ...headers },
    body: JSON.stringify(body)
  }).then(async r => [r.status, (await r.json()) as { why?: string; port?: number }] as const);

test('names and settings are read with care', () => {
  assert.deepEqual(
    ['dana/courts', 'https://github.com/dana/courts/tree/main?x=1', 'github.com/dana/courts.git '].map(nameOf),
    ['dana/courts', 'dana/courts', 'dana/courts']
  );
  assert.deepEqual(
    tidy({
      build: 'yes',
      phone: true,
      pages: ['about/', 7, '  '],
      language: 'en-US; rm',
      app: '../../etc',
      max: 5000,
      env: '/etc/passwd',
      port: 1
    }),
    { phone: true, pages: ['about/'] }
  );
  assert.deepEqual(tidy({ app: 'apps/web', language: 'es', max: 250 }), { app: 'apps/web', language: 'es', max: 250 });
  assert.deepEqual(tidy(null), {});
});
test('a project opens once, and again only with other settings', async () => {
  const [, first] = await post('/api/open', { name: 'dana/courts', settings: { phone: true } }),
    [, again] = await post('/api/open', { name: 'Dana/Courts', settings: { phone: true } });
  assert.equal(first.port, again.port);
  await post('/api/open', { name: 'dana/courts', settings: { phone: true, watch: true } });
  assert.deepEqual(log, [
    ['open', 'dana/courts', { phone: true }],
    ['close', 'dana/courts'],
    ['open', 'dana/courts', { phone: true, watch: true }]
  ]);
  const { recent, open } = (await fetch(`${at}/api/home`).then(r => r.json())) as {
    recent: { name: string; settings: Settings }[];
    open: { name: string }[];
  };
  assert.deepEqual(
    [recent.map(r => [r.name, r.settings]), open.length],
    [[['dana/courts', { phone: true, watch: true }]], 1]
  );
});
test('what goes wrong is said in one sentence', async () => {
  assert.deepEqual(await post('/api/open', { name: 'dana/broken', settings: {} }), [
    409,
    {
      why: 'dana/broken wasn’t found, or you don’t have access. Run gh auth status to check your account.'
    }
  ]);
  assert.equal((await post('/api/open', { name: '../../etc', settings: {} }))[0], 400);
  assert.equal((await post('/api/record', { name: 'dana/courts', address: 'file:///etc/passwd' }))[0], 400);
  assert.equal(log.length, 0);
});
test('only the start page itself can open something', async () => {
  const body = { name: 'dana/courts', settings: {} };
  assert.deepEqual(
    (
      await Promise.all([
        post('/api/open', body, { origin: 'https://evil.example' }),
        post('/api/open', body, { 'x-lookback-key': 'guess' }),
        post('/api/open', body, { 'content-type': 'text/plain' }),
        post('/api/shortcut', {}, { origin: 'http://localhost:1' })
      ])
    ).map(r => r[0]),
    [403, 403, 403, 403]
  );
  assert.equal((await fetch(`${at}/covers/dana/..%2f..%2frecent.png`)).status, 404);
  assert.equal(log.length, 0);
});
test('the thing on the desktop starts Lookback, and never replaces something else', async () => {
  for (const system of ['win32', 'darwin', 'linux'] as const)
    assert.match(launcher(system).text, /npx --yes github:meruw\/lookback/);
  const name = await shortcut(dir),
    file = join(dir, name);
  assert.ok(existsSync(file));
  await shortcut(dir);
  writeFileSync(file, 'mine');
  await assert.rejects(shortcut(dir), /already a file called/);
  assert.equal(readFileSync(file, 'utf8'), 'mine');
});
test('people find a project, set it up and open it', async () => {
  const browser = await chromium.launch({ channel: 'msedge' }).catch(() => chromium.launch({ channel: 'chrome' })),
    wrong: string[] = [];
  try {
    const page = await browser.newPage();
    page.on('pageerror', e => {
      wrong.push(e.message);
    });
    await page.goto(at);
    await page.locator('#web li').first().waitFor();
    assert.equal(await page.locator('#web li').count(), 2);
    assert.match(await page.locator('#web').innerText(), /dana\/<b>odd<\/b>/);
    assert.equal(await page.locator('#rest summary').innerText(), '1 without a web page');
    await page.locator('#q').fill('court');
    assert.equal(await page.locator('#web li').count(), 1);
    await page.locator('#web button').click();
    await page.getByText('This app needs it.').waitFor();
    assert.deepEqual(
      await page.evaluate(() =>
        ['phone', 'build', 'watch', 'restore'].map(
          k => document.querySelector<HTMLInputElement>(`#up [name=${k}]`)!.checked
        )
      ),
      [true, true, false, false]
    );
    await page.locator('#go').click();
    await page.getByText('The history').waitFor();
    assert.deepEqual(log, [['open', 'dana/courts', { build: true, phone: true, max: 100 }]]);
    // Back home, the project is on the film with its picture, and one click opens it again.
    await page.goto(at);
    await page.locator('#film button').first().waitFor();
    await page.waitForFunction(() => document.querySelector<HTMLImageElement>('#film img')?.naturalWidth === 80);
    // Somebody else's project cannot be changed.
    await page.locator('#q').fill('https://github.com/other/app');
    await page.locator('#find button').click();
    await page.getByText('You don’t have write access to this repo').waitFor();
    assert.equal(await page.locator('[name=restore]').isDisabled(), true);
    assert.equal(await page.locator('[name=build]').isChecked(), false);
    assert.deepEqual(wrong, []);
  } finally {
    await browser.close();
  }
});
test('without the GitHub CLI, people sign in with a button', async () => {
  let known = false,
    tries = 0;
  const other = await home(
      { port: 0 },
      {
        mine: async () => {
          if (!known) throw Object.assign(new Error('spawn gh ENOENT'), { code: 'ENOENT', syscall: 'spawn gh' });
          return { login: 'dana', repos: [mine('dana/courts')] };
        },
        signIn: async () => {
          if (!tries++) throw new Refusal('You weren’t signed in.');
          known = true;
        },
        peek: () => Promise.reject(new Error('Not needed.')),
        open: () => Promise.reject(new Error('Not needed.')),
        record: () => Promise.reject(new Error('Not needed.')),
        shortcut: async () => ''
      }
    ),
    browser = await chromium.launch({ channel: 'msedge' }).catch(() => chromium.launch({ channel: 'chrome' }));
  try {
    const page = await browser.newPage();
    await page.goto(`http://localhost:${other.port}`);
    await page.locator('#why').getByText('Sign in to see your repos.').waitFor();
    await page.locator('#enter button').click();
    await page.locator('#why').getByText('You weren’t signed in.').waitFor();
    await page.locator('#enter button').click();
    await page.locator('#who').getByText('Signed in as dana').waitFor();
    assert.equal(await page.locator('#enter').isVisible(), false);
    assert.equal(await page.locator('#web button').count(), 1);
  } finally {
    await browser.close();
    other.close();
  }
});
