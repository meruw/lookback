// Every user of a computer can reach a local address. Only whoever started Lookback may use it.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { Door } from '../src/door.ts';
import { film } from '../src/film.ts';
import { home } from '../src/home.ts';
import { Site } from './site.ts';

const page = (text: string) => `<!doctype html><html lang="en"><title>Courts</title><h1>${text}</h1>`;
let site: Site, dir: string, door: Door;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'lb-'));
  door = await Door.of(dir);
  site = await Site.make(
    [
      ['Start', { 'index.html': page('Courts') }],
      ['Reword it', { 'index.html': page('Our courts') }]
    ],
    { extras: () => ({ door }) }
  );
});
after(async () => {
  await site?.close();
  rmSync(dir, { recursive: true, force: true });
});
const ask = (url: string, headers: Record<string, string> = {}) => fetch(url, { headers, redirect: 'manual' });

test('without the word there is nothing to see, and with it a browser remembers', async () => {
  const at = `http://localhost:${site.host.port}`,
    { sha } = site.album.timeline.versions[0]!;
  for (const path of ['/', '/api/timeline', '/api/things', `/shots/0/${sha}.png`, '/rooms.js', '/?door=guess'])
    assert.equal((await ask(at + path)).status, 403, path);
  assert.match(await ask(at).then(r => r.text()), /Open Lookback from its own address/);
  const enter = await ask(site.host.address),
    cookie = enter.headers.get('set-cookie')!;
  assert.deepEqual([enter.status, enter.headers.get('location')], [303, '/'], 'the word does not stay in the address');
  assert.match(cookie, new RegExp(`^lookback-${site.host.port}=[\\w-]{32}; Path=/; HttpOnly; SameSite=Strict`));
  const said = cookie.split(';')[0]!;
  assert.equal((await ask(`${at}/api/timeline`, { cookie: said })).status, 200);
  assert.equal(
    (await ask(`${at}/api/timeline`, { cookie: said.replace(String(site.host.port), '1') })).status,
    403,
    'another port is another door'
  );
  // Old versions are only files, and they have no key to anything.
  assert.equal(
    (await fetch(`http://127.0.0.1:${site.host.port}/`, { headers: { host: `v${sha}.localhost:${site.host.port}` } }))
      .status,
    403
  );
});
test('people notice nothing of it', async () => {
  await site.visit(
    async at => {
      await at.locator('#film button').nth(1).waitFor();
      assert.equal(new URL(at.url()).search, '');
      await at.reload();
      await at.locator('#film button').nth(1).waitFor();
    },
    undefined,
    site.host.address
  );
  assert.ok((await film(site.camera, site.host.address)).gif.length > 1000, 'nor does the camera that makes a film');
});
test('the word stays the same when Lookback starts again', async () => {
  assert.equal((await Door.of(dir)).address(1), door.address(1));
  assert.match(readFileSync(join(dir, 'door'), 'utf8'), /^[\w-]{32}$/);
});
test('the start page has the same door', async () => {
  const host = await home(
    { port: 0 },
    {
      door,
      mine: async () => ({ login: 'dana', repos: [] }),
      peek: (async () => ({})) as never,
      open: (async () => ({})) as never,
      record: (async () => ({})) as never,
      shortcut: async () => ''
    }
  );
  try {
    assert.equal((await ask(`http://localhost:${host.port}/api/home`)).status, 403);
    const cookie = (await ask(host.address)).headers.get('set-cookie')!.split(';')[0]!;
    assert.equal((await ask(`http://localhost:${host.port}/api/home`, { cookie })).status, 200);
  } finally {
    host.close();
  }
});
