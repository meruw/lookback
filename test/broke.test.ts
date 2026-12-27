// A button stops doing the right thing in a commit that no picture shows. A person finds it by trying a few
// versions, and undoes it.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Restorer, type Hub } from '../src/restore.ts';
import { steps } from '../src/steps.ts';
import { Site } from './site.ts';

const page = (text: string) =>
  `<!doctype html>\n<html lang="en"><title>Courts</title><style>body{font:18px Arial;margin:40px}</style>\n<h1>Courts</h1>\n<p>${text}</p>\n<button>Book</button>\n<p id="out">0 booked</p>\n<script src="app.js"></script>\n`;
const app = (by: string) =>
  `let n = 0;\ndocument.querySelector('button').onclick = () => { n ${by}; document.querySelector('#out').textContent = n + ' booked'; };\n`;
let site: Site, head: string;
before(async () => {
  const hub: Hub = {
    head: async () => head,
    me: async () => ({ name: 'Dana', email: '1+dana@users.noreply.github.com' }),
    commit: async () => {
      throw new Error('not here');
    },
    advance: async () => {},
    publish: async sha => {
      site.git('-C', site.repo.dir, 'push', '--quiet', site.origin, `${sha}:refs/heads/main`);
      head = sha;
    }
  };
  site = await Site.make(
    [
      ['Start', { 'index.html': page('Open until ten.'), 'app.js': app('+= 1') }],
      ['Write a guide', { 'README.txt': 'How to' }],
      ['Say more', { 'index.html': page('Open until nine.') }],
      ['Tidy up', { 'app.js': app('-= 1') }],
      ['Say even more', { 'index.html': page('Open until eight.') }],
      ['Add rackets', { 'index.html': page('Open until eight. We have rackets.') }],
      ['Add balls', { 'index.html': page('Open until eight. We have rackets and balls.') }]
    ],
    {
      extras: site => ({
        restorer: new Restorer(site.project, site.repo, hub),
        steps: () => steps({ project: site.project, source: site.source, album: site.album })
      })
    }
  );
  head = site.project.commits.at(-1)!.sha;
});
after(async () => {
  await site?.close();
});

test('every commit that changed the app can be tried, also when no picture shows it', async () => {
  const all = await steps({ project: site.project, source: site.source, album: site.album });
  assert.deepEqual(
    all.map(s => [s.title, s.version]),
    [
      ['Start', 0],
      ['Write a guide', 0],
      ['Say more', 1],
      ['Tidy up', 1],
      ['Say even more', 2],
      ['Add rackets', 3],
      ['Add balls', 4]
    ]
  );
  assert.ok(all.every(s => s.open?.startsWith(`http://v${s.sha}.localhost:`)));
});
test('a few answers lead to the commit that broke it, and it can be undone', async () => {
  await site.visit(async at => {
    await at.locator('[data-room=checkup]').click();
    await at.locator('[data-broke=open]').click();
    await at.locator('#brokew').fill('Booking counts backwards');
    await at.locator('[data-broke=start]').click();
    let tried = 0;
    for (; tried < 6; tried++) {
      await at.locator('.trial, .rows').first().waitFor();
      if (!(await at.locator('.trial').count())) break;
      const src = await at.locator('.stage2 iframe').getAttribute('src'),
        frame = at.frameLocator('.stage2 iframe');
      await frame.locator('button').waitFor();
      // With the mouse, as people do: the app is made smaller to fit, and has to hear the right place.
      const [box, b] = [
        await at.locator('.stage2 iframe').boundingBox(),
        await frame.locator('button').evaluate(e => {
          const r = e.getBoundingClientRect();
          return [(r.left + r.width / 2) / innerWidth, (r.top + r.height / 2) / innerHeight];
        })
      ];
      await at.locator('.stage2').scrollIntoViewIfNeeded();
      await at.mouse.click(box!.x + box!.width * b[0]!, box!.y + box!.height * b[1]!);
      const good = (await frame.locator('#out').innerText()) === '1 booked';
      await at.locator(`[data-broke=${good ? 'works' : 'broken'}]`).click();
      await at.waitForFunction(old => document.querySelector('.stage2 iframe')?.getAttribute('src') !== old, src);
    }
    assert.equal(tried, 3, 'seven commits take three questions at most');
    assert.match(
      await at.locator('#room').innerText(),
      /It broke on Nov 4\s[\s\S]*“Booking counts backwards”\. It worked until “Say more”[\s\S]*Tidy up[\s\S]*Nothing that a picture shows changed with it/
    );
    await at.locator('[data-broke^=revert]').click();
    await at.locator('#sure').waitFor();
    assert.equal(await at.locator('#suret').innerText(), 'Undo “Tidy up”?');
    await at.locator('#surey').click();
    await at.locator('#toast').getByText('is undone').waitFor();
  });
  assert.equal(site.git('-C', site.origin, 'show', 'main:app.js'), app('+= 1').trim());
  assert.match(site.git('-C', site.origin, 'show', 'main:index.html'), /rackets and balls/);
});
test('something that never worked is told as that, and an answer can be taken back', async () => {
  await site.visit(async at => {
    await at.evaluate(() => {
      (window as unknown as { lookback: { enter: (room: string) => void } }).lookback.enter('broke');
    });
    await at.locator('[data-broke=start]').click();
    await at.locator('.trial').waitFor();
    const first = await at.locator('.ask b').innerText();
    await at.locator('[data-broke=broken]').click();
    await at.locator('[data-broke=undo]').click();
    assert.equal(await at.locator('.ask b').innerText(), first);
    for (let i = 0; i < 6 && (await at.locator('.trial').count()); i++) await at.locator('[data-broke=broken]').click();
    assert.match(await at.locator('#room').innerText(), /^It never worked/);
    await at.locator('[data-broke=again]').click();
    await at.locator('[data-broke=start]').click();
    for (let i = 0; i < 8 && (await at.locator('.trial').count()); i++)
      await at.locator(`[data-broke=${i ? 'skip' : 'broken'}]`).click();
    assert.match(
      await at.locator('#room').innerText(),
      /^It was already broken on Nov 4\s[\s\S]*nobody knows whether it ever worked/,
      'nobody ever said that it worked'
    );
    await at.locator('[data-broke=again]').click();
    await at.locator('[data-broke=start]').click();
    for (let i = 0; i < 6 && (await at.locator('.trial').count()); i++) await at.locator('[data-broke=absent]').click();
    assert.match(await at.locator('#room').innerText(), /^It was broken from the start/);
  });
});
