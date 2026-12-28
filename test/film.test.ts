// Films a short history and watches the film in a browser, frame by frame.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import { Builder } from '../src/build.ts';
import { Camera } from '../src/capture.ts';
import { film } from '../src/film.ts';
import type { Project } from '../src/github.ts';
import { Repo } from '../src/repo.ts';
import { serve, type Host } from '../src/server.ts';
import { Source } from '../src/source.ts';
import { Album, viewsOf } from '../src/timeline.ts';

const dir = mkdtempSync(join(tmpdir(), 'lb-')),
  work = join(dir, 'work');
const page = (color: string, body: string) =>
  `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Courts</title><style>body{margin:0;height:100vh;font:18px Arial;background:${color}}</style><h1>Book a court</h1>${body}`;
let camera: Camera, host: Host;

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
  const commits = (
    [
      ['Start', page('#f3efe4', '<button>Book</button>')],
      ['Paint it green', page('#2f7d5b', '<button>Book</button>')],
      ['Lose the button', page('#2f7d5b', '')]
    ] as const
  ).map(([message, html], i) => {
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
    source = new Source(project, repo, ['/'], new Builder(repo, dir)),
    album = new Album(join(dir, 'shots'), viewsOf(['/'], true));
  camera = eye;
  host = await serve(project, source, album, { studio: () => Camera.open() });
  await album.fill(project, source, camera);
});
after(async () => {
  host?.close();
  await camera?.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** Colors of one point through the film, and how long each frame stays, as a browser sees it. */
async function watch(gif: Buffer, x: number, y: number) {
  const browser = await chromium.launch({ channel: 'msedge' }).catch(() => chromium.launch({ channel: 'chrome' }));
  try {
    const at = await browser.newPage();
    await at.goto(`http://localhost:${host.port}/nothing`);
    return await at.evaluate(
      async ({ data, x, y }) => {
        const film = new ImageDecoder({ data: Uint8Array.from(atob(data), c => c.charCodeAt(0)), type: 'image/gif' });
        await film.tracks.ready;
        await film.completed;
        const track = film.tracks.selectedTrack!,
          seen: { color: number[]; ms: number }[] = [];
        for (let i = 0; i < track.frameCount; i++) {
          const { image } = await film.decode({ frameIndex: i }),
            g = new OffscreenCanvas(image.displayWidth, image.displayHeight).getContext('2d')!;
          g.drawImage(image, 0, 0);
          seen.push({ color: [...g.getImageData(x, y, 1, 1).data].slice(0, 3), ms: image.duration! / 1000 });
          image.close();
        }
        return { seen, again: track.repetitionCount };
      },
      { data: gif.toString('base64'), x, y }
    );
  } finally {
    await browser.close();
  }
}

test('the film shows every version, in order and in its colors', async () => {
  const { gif, seconds, width, height } = await film(camera, `http://localhost:${host.port}`);
  assert.deepEqual([width, height], [1053, 638]);
  const { seen, again } = await watch(gif, 500, 400),
    turns = seen.map(f => f.color.join()).filter((c, i, all) => c !== all[i - 1]);
  assert.deepEqual(turns, ['20,20,21', '243,239,228', '47,125,91']);
  assert.equal(again, Infinity);
  assert.ok(Math.abs(seen.reduce((sum, f) => sum + f.ms, 0) / 1000 - seconds) < 0.2);
});
test('people can save it from the page, and other pages cannot ask for it', async () => {
  assert.equal(await fetch(`http://localhost:${host.port}/api/film`).then(r => r.status), 409);
  const browser = await chromium.launch({ channel: 'msedge' }).catch(() => chromium.launch({ channel: 'chrome' }));
  try {
    const at = await browser.newPage({ viewport: { width: 1280, height: 820 } });
    await at.goto(`http://localhost:${host.port}`);
    await at.locator('#film button').nth(2).waitFor();
    assert.equal(await at.locator('[data-act=back], [data-act=only]').count(), 0);
    await at.locator('#extra summary').click();
    const [saved] = await Promise.all([at.waitForEvent('download', { timeout: 40_000 }), at.locator('#reel').click()]);
    assert.equal(saved.suggestedFilename(), 'courts.gif');
    assert.equal(readFileSync(await saved.path()).toString('latin1', 0, 6), 'GIF89a');
  } finally {
    await browser.close();
  }
});
