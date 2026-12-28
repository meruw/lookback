// The picture for a README: how it is drawn, and that it only replaces what Lookback put there itself.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { hang, markdown, portrait, print, warning, type Hung } from '../src/portrait.ts';
import { Refusal, Restorer, type Hub } from '../src/restore.ts';
import { Site } from './site.ts';

let site: Site, there: Hung, hung: { size: number; print: string; message: string }[];
const desk = {
  hung: async () => there,
  hang: async (picture: Buffer, print: string, message: string) => {
    hung.push({ size: picture.length, print, message });
    there = { ours: true, print };
  }
};

before(async () => {
  site = await Site.make(
    [
      [
        'Start',
        {
          'index.html':
            '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Shop</title><body style="background:#2f7d5b;color:#fff;font:30px Arial"><h1>Bread</h1>'
        }
      ]
    ],
    {
      phone: true,
      extras: site => ({
        restorer: new Restorer(site.project, site.repo, {} as Hub),
        wall: {
          draw: () => portrait(site.album, site.camera),
          hang: () => hang(site.album, site.camera, desk),
          markdown: markdown(site.project),
          warning: warning(site.project, true)
        }
      })
    }
  );
});
beforeEach(() => {
  there = null;
  hung = [];
});
after(async () => {
  await site?.close();
});

test('it is a window and a phone, with nothing around them', async () => {
  const png = await portrait(site.album, site.camera, 'image/png');
  assert.equal(png.readUInt32BE(16), 1200);
  assert.ok(png.readUInt32BE(20) > 700);
  assert.equal(png[25], 6, 'it has see-through parts');
  assert.equal((await portrait(site.album, site.camera)).toString('latin1', 8, 12), 'WEBP');
});
test('the same app needs no new picture', async () => {
  assert.equal(await hang(site.album, site.camera, desk), true);
  assert.equal(await hang(site.album, site.camera, desk), false);
  assert.equal(hung.length, 1);
  assert.match(
    hung[0]!.message,
    new RegExp(`\\[skip ci\\]\\n\\nMade with Lookback\\.\\nPicture: ${await print(site.album)}$`)
  );
});
test('a branch of somebody else is left alone', async () => {
  there = { ours: false, print: null };
  await assert.rejects(
    hang(site.album, site.camera, desk),
    (e: unknown) => e instanceof Refusal && /wasn’t created by Lookback/.test(e.message)
  );
  assert.equal(hung.length, 0);
});
test('the line for the README leads to the app, when it has an address', () => {
  assert.equal(
    markdown(site.project),
    '![How app looks today](https://github.com/test/app/blob/lookback/app.webp?raw=true)'
  );
  assert.equal(
    markdown({ ...site.project, url: 'https://app.example/' }),
    '[![How app looks today](https://github.com/test/app/blob/lookback/app.webp?raw=true)](https://app.example/)'
  );
  assert.equal(markdown({ ...site.project, url: 'https://app.example/) ![x](y' }), markdown(site.project));
});
test('people put it on GitHub and get the line to write', () =>
  site.visit(async at => {
    await at.locator('#extra summary').click();
    await at.locator('#frame').click();
    await at.waitForFunction(() => (document.querySelector('#walli') as HTMLImageElement).naturalWidth === 1200);
    assert.match(
      await at.locator('#walln').innerText(),
      /Only people with access to the repo can see it\. Your recorded data is visible in it\./
    );
    assert.equal((await fetch(`http://localhost:${site.host.port}/portrait.webp`)).status, 409);
    await at.locator('#wallg').click();
    await at.locator('#walln').getByText('Saved.').waitFor();
    assert.equal(await at.locator('#wallm').inputValue(), markdown(site.project));
    assert.equal(hung.length, 1);
  }));
