// Makes a before and after to show to others, and looks at it as they would.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import type { Page as Tab } from 'playwright-core';
import { Site } from './site.ts';

const page = (color: string, body: string) =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><title>Courts</title><style>body{margin:0;padding:30px;font:22px Arial;background:${color}}</style><h1>Book a court</h1>${body}`;
let site: Site;
before(async () => {
  site = await Site.make(
    [
      ['Start', { 'index.html': page('#f3efe4', '<p>Open until ten.</p><button>Book</button>') }],
      ['Paint it green', { 'index.html': page('#2f7d5b', '<p>Open until ten.</p><a href="#">Prices</a>') }]
    ],
    { phone: true }
  );
});
after(() => site.close());

/** The color of some points of a picture, and its size. A film shows its first and its last frame. */
const colors = (at: Tab, url: string, points: [number, number][]) =>
  at.evaluate(
    async ({ url, points }) => {
      const type = /^data:([^;]+)/.exec(url)![1]!,
        film = new ImageDecoder({ data: Uint8Array.from(atob(url.split(',')[1]!), c => c.charCodeAt(0)), type });
      await film.tracks.ready;
      await film.completed;
      const n = film.tracks.selectedTrack!.frameCount,
        out: { size: number[]; seen: string[] }[] = [];
      for (const frameIndex of n > 1 ? [0, n - 1] : [0]) {
        const { image } = await film.decode({ frameIndex }),
          g = new OffscreenCanvas(image.displayWidth, image.displayHeight).getContext('2d')!;
        g.drawImage(image, 0, 0);
        out.push({
          size: [image.displayWidth, image.displayHeight],
          seen: points.map(([x, y]) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3).join())
        });
        image.close();
      }
      return out;
    },
    { url, points }
  );
const made = async (at: Tab) => {
  await at.waitForFunction(
    () => document.querySelector('#shotd')!.hasAttribute('href') && !document.querySelector('#shotw')!.textContent
  );
  return (await at.locator('#shotd').getAttribute('href'))!;
};

test('both versions are in one picture', () =>
  site.visit(async at => {
    await at.locator('[data-way=both]').click();
    await at.locator('[data-shot]').click();
    assert.equal(await at.locator('#shotn').inputValue(), 'Paint it green');
    const [picture] = await colors(at, await made(at), [
      [500, 560],
      [1300, 560],
      [5, 400]
    ]);
    if (process.env.SHOTS) await at.screenshot({ path: `${process.env.SHOTS}/shot-1.png` });
    assert.deepEqual(picture, { size: [1600, 800], seen: ['243,239,228', '47,125,91', '20,20,21'] });
    const [file] = await Promise.all([at.waitForEvent('download'), at.locator('#shotd').click()]);
    assert.equal(file.suggestedFilename(), 'app-before-after.png');
    if (process.env.SHOTS) await file.saveAs(`${process.env.SHOTS}/shot-out.png`);
    assert.equal(readFileSync(await file.path()).toString('latin1', 1, 4), 'PNG');
  }));
test('or one after the other in a film', () =>
  site.visit(async at => {
    await at.locator('[data-way=both]').click();
    await at.locator('[data-shot]').click();
    await made(at);
    // On a fast computer this is only there for a moment, so it is read right after the click.
    const said = await at.evaluate(() => {
      document.querySelector<HTMLElement>('[data-shape=gif]')!.click();
      return document.querySelector('#shotw')!.textContent;
    });
    assert.equal(said, 'Creating the GIF…');
    const url = await made(at),
      [first, last] = await colors(at, url, [[700, 500]]);
    assert.deepEqual([first!.seen, last!.seen], [['243,239,228'], ['47,125,91']]);
    assert.equal(first!.size[0], 1032);
    assert.equal(await at.locator('#shoty').isVisible(), false);
    const [file] = await Promise.all([at.waitForEvent('download'), at.locator('#shotd').click()]);
    assert.equal(file.suggestedFilename(), 'app-before-after.gif');
    if (process.env.SHOTS) await file.saveAs(`${process.env.SHOTS}/shot-out.gif`);
  }));
test('phones fit too, and people decide what is on it', () =>
  site.visit(async at => {
    await at.locator('[data-screen=phone]').click();
    await at.locator('[data-way=both]').click();
    await at.locator('[data-shot]').click();
    const first = await made(at);
    if (process.env.SHOTS) {
      const [file] = await Promise.all([at.waitForEvent('download'), at.locator('#shotd').click()]);
      await file.saveAs(`${process.env.SHOTS}/shot-phone.png`);
    }
    for (const id of ['#shotc', '#shotm']) await at.locator(id).uncheck();
    await at.locator('#shotn').fill('');
    await at.waitForTimeout(600);
    const second = await made(at);
    assert.notEqual(first, second);
    assert.deepEqual((await colors(at, second, [[5, 450]]))[0]!.size, [1600, 900]);
  }));
