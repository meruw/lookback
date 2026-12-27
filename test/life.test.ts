// Points at things on a page and reads their life: a button that is reworded and lost, and a drawing
// without a name that moves and goes away. The second one is found by the engine, inside the page.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import { Builder } from '../src/build.ts';
import { Camera } from '../src/capture.ts';
import type { Project } from '../src/github.ts';
import { Repo } from '../src/repo.ts';
import { serve, type Host } from '../src/server.ts';
import { share } from '../src/share.ts';
import { Source } from '../src/source.ts';
import { Album } from '../src/timeline.ts';

const dir = mkdtempSync(join(tmpdir(), 'lb-')),
  work = join(dir, 'work'),
  out = join(dir, 'out');
const sun = (left: number, top: number) =>
  `<div style="position:absolute;left:${left}px;top:${top}px;width:160px;height:160px;border-radius:50%;background:#f2b632"><div style="margin:50px 40px 0;height:24px;border-radius:12px;background:#7a3b12;position:absolute;width:80px"></div></div>`;
const page = (body: string) =>
  `<!doctype html><html lang="en"><title>Sun</title><style>body{font:20px Arial;margin:40px;background:#dcecf5}button{font-size:20px;padding:12px 24px}</style><h1>Good morning</h1>${body}`;
const steps: [string, string][] = [
  ['Start', page('<button>Wake up</button>')],
  ['Draw the sun', page(`<button>Wake up</button>${sun(700, 200)}`)],
  ['Move it', page(`<button>Get up now</button>${sun(960, 420)}`)],
  ['Night falls', page('<p>Sleep well</p>')]
];
let camera: Camera, host: Host, site: Server;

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
    repo: 'test/sun',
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
  const [repo, eye] = await Promise.all([Repo.open(work, join(dir, 'repo.git')), Camera.open()]);
  camera = eye;
  const source = new Source(project, repo, ['/'], new Builder(repo, dir)),
    album = new Album(join(dir, 'shots'));
  host = await serve(project, source, album);
  await album.fill(project, source, camera);
  await share(project, album, camera, out);
  const types: Record<string, string> = {
    html: 'text/html',
    js: 'text/javascript',
    webp: 'image/webp',
    wasm: 'application/wasm'
  };
  site = createServer((q, r) => {
    const path = join(out, q.url === '/' ? 'index.html' : q.url!);
    existsSync(path)
      ? r.writeHead(200, { 'content-type': types[path.split('.').at(-1)!]! }).end(readFileSync(path))
      : r.writeHead(404).end();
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

async function visit(address: string) {
  const browser = await chromium.launch({ channel: 'msedge' }).catch(() => chromium.launch({ channel: 'chrome' })),
    wrong: string[] = [];
  try {
    const at = await browser.newPage({ viewport: { width: 1280, height: 820 } });
    at.on('pageerror', e => {
      wrong.push(e.message);
    });
    await at.goto(address);
    await at.locator('#film button').nth(3).waitFor();
    const click = async (version: number, x: number, y: number) => {
      await at.locator('#film button').nth(version).click();
      const r = (await at.locator('#stage').boundingBox())!;
      await at.mouse.click(r.x + (r.width * x) / 1280, r.y + (r.height * y) / 800);
    };
    const story = async () =>
      (await at.locator('#events button').allInnerTexts()).map(t => t.replace(/\s+/g, ' ').trim());

    await click(0, 80, 130);
    await at.waitForFunction(() => document.querySelector('#title')?.textContent === 'Button “Wake up”');
    assert.deepEqual(await story(), ['Nov 1 In the first version', 'Nov 3 Now says “Get up now”', 'Nov 4 Removed']);
    assert.match(await at.locator('#tip').innerText(), /^In 3 of 4 versions\. Removed on Nov 4\.$/);
    await at.locator('#events button').nth(1).click();
    assert.equal(
      await at.locator('#film [aria-current=true]').getAttribute('data-v'),
      await at.locator('#film button').nth(2).getAttribute('data-v')
    );

    await click(1, 730, 240);
    await at.waitForFunction(() => document.querySelector('#title')?.textContent === 'Selected area');
    assert.deepEqual(await story(), ['Nov 2 Added', 'Nov 3 Moves down', 'Nov 4 Removed']);
    await at.locator('[data-act=life]').click();
    assert.equal(await at.locator('#title').innerText(), 'Draw the sun');

    await click(1, 1100, 700);
    await at.waitForFunction(() => /except the background/.test(document.querySelector('#toast')?.textContent ?? ''));
    assert.deepEqual(wrong, []);
  } finally {
    await browser.close();
  }
}
test('the life of a thing is told where people look at the history', () => visit(`http://localhost:${host.port}`));
test('and on a shared page, from pictures that lost some quality', () =>
  visit(`http://127.0.0.1:${(site.address() as AddressInfo).port}/`));
