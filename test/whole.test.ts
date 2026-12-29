// Follows a page that is taller than the screen: what comes when people scroll, what a new part pushes
// down, and how people find a change that is far below.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { compareWholes, join } from '../src/pictures.ts';
import { share } from '../src/share.ts';
import { Site } from './site.ts';

const block = (title: string, color: string, more = '') =>
  `<section style="height:700px;padding:40px;background:${color}"><h2>${title}</h2>${more}</section>`;
const page = (
  parts: string[]
) => `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Garden</title><style>
body{margin:0;font:18px Arial}header{position:fixed;inset:0 0 auto;height:60px;background:#123;color:#fff;z-index:2}aside{position:sticky;top:80px;float:right;width:120px;height:90px;background:#e5b;margin:0}
.later{opacity:0;transform:translateX(-60px);transition:all .4s}.later.in{opacity:1;transform:none}</style>
<header><button onclick="this.title='Open'">Menu</button></header><main><div style="height:760px;padding:90px 40px"><h1>The garden</h1><p>Everything that grows here.</p></div>${parts.join('')}</main>
<script>const o = new IntersectionObserver(all => all.forEach(e => e.target.classList.toggle('in', e.isIntersecting))); document.querySelectorAll('.later').forEach(e => o.observe(e));</script>`;
const roses = (more = '') => block('Roses', '#fff', `<aside></aside><p class="later">They open in May.</p>${more}`),
  trees = (color: string) =>
    block(
      'Trees',
      '#eef5ea',
      `<div style="width:220px;height:160px;background:${color}"></div><button class="later" onclick="this.title=1">Plant one</button>`
    ),
  end = block(
    'Visit us',
    '#f4efe6',
    '<p style="color:#efe9de">Open every day until six.</p><p><img loading="lazy" src="map.png" alt="A map"></p>'
  );
let site: Site;

before(async () => {
  site = await Site.make([
    ['Start', { 'index.html': page([roses(), trees('#2f7d5b'), end]) }],
    ['Paint the tree', { 'index.html': page([roses(), trees('#b3541e'), end]) }],
    [
      'Add the pond',
      { 'index.html': page([roses(), block('The pond', '#cfe6f2', '<p>Frogs live here.</p>'), trees('#b3541e'), end]) }
    ],
    ['Write a note', { 'notes.txt': 'Hello' }],
    [
      'Drop the button',
      {
        'index.html': page([
          roses(),
          block('The pond', '#cfe6f2', '<p>Frogs live here.</p>'),
          trees('#b3541e').replace(/<button.*?<\/button>/, ''),
          end
        ])
      }
    ]
  ]);
});
after(async () => {
  await site?.close();
});

test('a change far below the first screen makes a version of its own', () => {
  assert.deepEqual(site.album.timeline.failed, []);
  assert.deepEqual(
    site.album.timeline.versions.map(v => v.title),
    ['Start', 'Paint the tree', 'Add the pond', 'Drop the button']
  );
  assert.deepEqual(site.said(1), ['changed: Something under “Trees” looks different']);
});
test('something that begins on the first screen and ends below it is as large as it is', async () => {
  const at = (color: string) => ({
      'index.html': page([`<div style="margin:-240px 40px 0;width:300px;height:400px;background:${color}"></div>`, end])
    }),
    two = await Site.make([
      ['Start', at('#2f7d5b')],
      ['Paint it', at('#b3541e')]
    ]);
  try {
    const [change] = two.album.timeline.versions[1]!.looks[0]!.changes,
      [, y, , h] = change!.boxes[0]!;
    assert.ok(Math.abs(y - 700) < 3 && Math.abs(h - 400) < 3, `${y} ${h}`);
    assert.equal(two.album.timeline.versions[1]!.looks[0]!.changes.length, 1);
  } finally {
    await two.close();
  }
});
test('what a new part pushes down did not change', () => {
  assert.deepEqual(site.said(2), ['new: Title “The pond”', 'new: Text “Frogs live here.”']);
});
test('what shows up only when people get there is on the list', () => {
  assert.deepEqual(site.said(3), ['gone: Button “Plant one”']);
  const { looks } = site.album.timeline.versions[3]!,
    [gone] = looks[0]!.changes;
  assert.equal(gone!.loud, true);
  assert.ok(gone!.boxes[0]![1] > 2000);
});
test('the pictures go down to the end, and a header is in them once', async () => {
  const { sha } = site.album.timeline.versions[0]!,
    page = site.album.page(sha)!,
    { png, rest } = await site.album.whole(sha);
  assert.equal(page.tall, page.height);
  assert.equal(rest!.readUInt32BE(20) + 800, page.tall);
  assert.equal(page.items.filter(i => i.name === 'Menu').length, 1);
  // The header is dark. Below the first screen, the left edge never is.
  const again = await join([{ png: rest!, from: 0, to: 1 }]);
  assert.equal(again.readUInt32BE(20), 1);
  assert.deepEqual(compareWholes({ png, rest }, { png, rest: Buffer.from(rest!) }), { bands: [], regions: [] });
});
test('the same page gives the same pictures again', async () => {
  const { sha, date } = site.album.timeline.versions[1]!,
    again = await site.camera.shoot(site.source.local(sha, '/'), date),
    { png, rest } = await site.album.whole(sha);
  assert.ok(again.png.equals(png));
  assert.ok(again.rest!.equals(rest!));
});
test('the check-up looks at the whole page', () => {
  assert.deepEqual(
    site.album
      .checkup()
      .filter(t => t.until === null)
      .map(t => t.text)
      .sort(),
    ['Image doesn’t load: “A map” (map.png)', 'Text “Open every day until six.” has too little contrast']
  );
});
test('people are taken to a change that is further down', () =>
  site.visit(async at => {
    await at.locator('#film button').nth(3).waitFor();
    const top = () => at.locator('#sheet').evaluate(el => (el.scrollTop / el.clientHeight) * 800);
    await at.locator('#film button').nth(1).click();
    const tree = site.album.timeline.versions[1]!.looks[0]!.changes[0]!.boxes[0]!,
      y = await top();
    assert.ok(y > tree[1] - 800 && y < tree[1], `${y} shows ${tree[1]}`);
    assert.equal(await at.locator('#marks path').count(), 1);
    assert.equal(await at.locator('#rail i').count(), 1);
    // The first version has nothing to point at, so it begins at the top.
    await at.locator('#film button').nth(0).click();
    assert.equal(await top(), 0);
    // Whoever scrolls stays there, and is told where the change is.
    const box = (await at.locator('#stage').boundingBox())!;
    await at.mouse.move(box.x + 200, box.y + 200);
    await at.mouse.wheel(0, 90);
    await at.waitForFunction(() => document.querySelector('#sheet')!.scrollTop > 20);
    await at.locator('#film button').nth(1).click();
    assert.ok((await top()) < 300);
    await at.locator('#more').getByText('↓ 1 change further down').click();
    await at.waitForFunction(() => (document.querySelector('#more') as HTMLElement).hidden);
  }));
test('people stay at the top when a commit breaks the first screen', async () => {
  const lines = ['One', 'Two', 'Three', 'Four'].map(l => `<p>Line ${l}</p>`).join('');
  const other = await Site.make([
    ['Start', { 'index.html': page([block('First', '#fff', lines), end]).replace('760px', '10px') }],
    [
      'Push it all down',
      {
        'index.html': page([block('First', '#fff', lines), end.replace('Visit us', 'Come and see us')]).replace(
          '760px',
          '1400px'
        )
      }
    ]
  ]);
  try {
    const said = other.said(1)!;
    assert.ok(said.includes('changed: Most of the first screen moved out of view'), said.join('; '));
    await other.visit(async at => {
      await at.locator('#film button').nth(1).click();
      await at.locator('#chg li').getByText('Most of the first screen').waitFor();
      assert.equal(await at.locator('#sheet').evaluate(el => el.scrollTop), 0);
      await at.locator('#more').getByText('further down').waitFor();
    });
  } finally {
    await other.close();
  }
});
test('things further down have a life too, and can be compared', () =>
  site.visit(async at => {
    await at.locator('#film button').nth(3).waitFor();
    await at.locator('#film button').nth(2).click();
    await at.locator('#chg li').first().click();
    await at.locator('#title').getByText('Title “The pond”').waitFor();
    assert.match((await at.locator('#events').innerText()).replace(/\s+/g, ' '), /Nov 3 Added/);
    await at.waitForFunction(() => document.querySelector<HTMLCanvasElement>('#events canvas')!.width > 60);
    await at.locator('[data-act=life]').click();
    await at.locator('[data-way=slide]').click();
    await at.locator('#bar').waitFor();
    // They show up when they have arrived, which takes a slow computer a moment.
    for (const id of ['#baser', '#overr']) await at.locator(id).waitFor();
    // The line stays on the screen while the page moves behind it.
    const line = async () => (await at.locator('#bar').boundingBox())!.y,
      y = await line();
    await at.locator('#split').hover();
    await at.mouse.wheel(0, 500);
    await at.waitForFunction(() => document.querySelector('#sheet')!.scrollTop > 200);
    assert.equal(await line(), y);
  }));
test('older versions stand behind the one on screen, and take its place when people click them', () =>
  site.visit(async at => {
    await at.locator('#film button').nth(3).waitFor();
    await at.waitForFunction(() => document.querySelectorAll('#deck .v').length === 4);
    const shas = site.album.timeline.versions.map(v => v.sha),
      behind = () =>
        at
          .locator('#deck .v')
          .evaluateAll(all =>
            all.filter(v => +getComputedStyle(v).getPropertyValue('--fog') > 0).map(v => (v as HTMLElement).dataset.v)
          ),
      here = () => at.locator('#film [aria-current=true]').getAttribute('data-v');
    assert.deepEqual((await behind()).sort(), shas.slice(0, 3).sort());
    // Only the top of an older one can be seen, and that is where people click.
    await at.locator(`#deck [data-v="${shas[2]}"]`).click({ position: { x: 200, y: 6 } });
    assert.equal(await here(), shas[2]);
    assert.deepEqual((await behind()).sort(), shas.slice(0, 2).sort());
    // The page is there again, also for those who look at something else while it is on its way.
    await at.keyboard.press('ArrowLeft');
    assert.equal(await here(), shas[1]);
    await at.locator('[data-way=both]').click();
    assert.equal(await at.locator('#deck').isVisible(), false);
    await at.locator('[data-way=one]').click();
    await at.waitForTimeout(700);
    assert.equal(await at.locator('#stage').evaluate(el => getComputedStyle(el).opacity), '1');
    await at.keyboard.press('ArrowRight');
    await at.keyboard.press('ArrowRight');
    await at.keyboard.press('ArrowRight');
    assert.equal(await here(), shas[3]);
    await at.waitForFunction(() => getComputedStyle(document.querySelector('#stage')!).opacity === '1');
  }));
test('before and after are next to each other, and every change has a number on both', () =>
  site.visit(async at => {
    await at.locator('#film button').nth(3).waitFor();
    await at.locator('#film button').nth(2).click();
    await at.locator('[data-way=both]').click();
    // Without a choice, a version is next to the one before it.
    assert.equal(await at.locator('#title').innerText(), 'Add the pond');
    assert.deepEqual(await at.locator('#film [data-side]').evaluateAll(all => all.map(b => b.dataset.side)), [
      'Before',
      'After'
    ]);
    const numbers = (side: number) => at.locator('.half').nth(side).locator('.pins text').allTextContents();
    assert.deepEqual(await at.locator('#chg li i').allInnerTexts(), ['1', '2']);
    assert.deepEqual(
      [await numbers(0), await numbers(1)],
      [
        ['1', '2'],
        ['1', '2']
      ]
    );
    // On the page before, the pond is missing.
    assert.equal(await at.locator('.half').nth(0).locator('.pins .away').count(), 2);
    assert.equal(await at.locator('.half').nth(1).locator('.pins .away').count(), 0);
    assert.deepEqual(await at.locator('#chg li').first().locator('figcaption').allInnerTexts(), [
      'Before: not added yet',
      'After'
    ]);
    // Both are shown from nearby, and those two pictures are not the same.
    await at.waitForFunction(() =>
      [...document.querySelectorAll<HTMLCanvasElement>('.close canvas')].every(c => c.width !== 300)
    );
    const [old, now] = await at
      .locator('#chg li')
      .first()
      .locator('canvas')
      .evaluateAll(all => all.map(c => (c as HTMLCanvasElement).toDataURL()));
    assert.notEqual(old, now);
    // A click leaves only that change, and both pages go there.
    await at.locator('#chg li').nth(1).click();
    assert.deepEqual([await numbers(0), await numbers(1)], [['2'], ['2']]);
    assert.equal(await at.locator('#chg li').nth(1).getAttribute('aria-pressed'), 'true');
    await at.locator('#chg li').nth(1).click();
    await at.mouse.move(5, 5);
    assert.deepEqual(await numbers(1), ['1', '2']);
  }));
test('when one page is scrolled, the other one shows the same part, also below something new', () =>
  site.visit(async at => {
    await at.locator('#film button').nth(3).waitFor();
    await at.locator('#film button').nth(2).click();
    await at.locator('[data-way=both]').click();
    await at.locator('#chg li').first().waitFor();
    const sheets = at.locator('.half .sheet'),
      /** How far down both pages are, in points of the page. */
      down = () => sheets.evaluateAll(all => all.map(s => (s.scrollTop / s.clientWidth) * 1280)),
      trees = (version: number) =>
        site.album.page(site.album.timeline.versions[version]!.sha)!.items.find(i => i.name === 'Trees')!.box[1];
    await sheets.nth(1).evaluate(s => s.scrollTo({ top: 0, behavior: 'instant' }));
    await sheets.nth(1).hover();
    await at.mouse.wheel(0, (1000 * (await sheets.nth(1).evaluate(s => s.clientWidth))) / 1280);
    await at.waitForFunction(() => {
      const s = document.querySelectorAll('.half .sheet')[1]!;
      return s.scrollTop > s.clientWidth / 2;
    });
    await at.waitForTimeout(400);
    // "Trees" is as far from the top of the screen on one page as on the other, although the pond pushed it down.
    await sheets
      .nth(1)
      .evaluate((s, y) => s.scrollTo({ top: (y / 1280) * s.clientWidth, behavior: 'instant' }), trees(2) - 100);
    await at.waitForTimeout(200);
    const [a, b] = await down();
    assert.ok(trees(2) - trees(1) > 600);
    assert.ok(Math.abs(trees(1) - a! - (trees(2) - b!)) < 60, `${trees(1) - a!} and ${trees(2) - b!}`);
  }));
test('any two versions can be next to each other, with the commit that did each change', () =>
  site.visit(async at => {
    await at.locator('#film button').nth(3).waitFor();
    await at.locator('#film button').nth(3).click();
    await at.locator('[data-way=both]').click();
    await at.locator('#from').selectOption({ index: 0 });
    await at.locator('.came').first().waitFor();
    assert.equal(await at.locator('#title').innerText(), 'All changes between these versions');
    const said = (await at.locator('#chg').innerText()).replace(/\s+/g, ' ');
    assert.match(said, /Removed ?Button “Plant one”.*Since \w+ \d+, in Drop the button/);
    assert.match(said, /Added ?Title “The pond”.*Since \w+ \d+, in Add the pond/);
    // From there it is one click to what that commit did.
    await at.locator('.came button').getByText('Add the pond').first().click();
    assert.equal(await at.locator('#title').innerText(), 'Add the pond');
    assert.equal(await at.locator('#from').inputValue(), site.album.timeline.versions[1]!.sha);
    // The keyboard does the same as the mouse.
    await at.locator('#chg li').first().focus();
    await at.keyboard.press('Enter');
    assert.equal(await at.locator('#chg li').first().getAttribute('aria-pressed'), 'true');
    await at.locator('#till').selectOption(site.album.timeline.versions[3]!.sha);
    assert.equal(await at.locator('#from').inputValue(), site.album.timeline.versions[1]!.sha);
    await at.locator('[data-act=step]').click();
    assert.equal(await at.locator('#title').innerText(), 'Drop the button');
  }));
test('a phone page that is too wide keeps everything further down', async () => {
  const wide = await Site.make(
    [
      [
        'Start',
        {
          'index.html': page([roses(), end])
            .replace('width=device-width', 'width=device-width, initial-scale=1')
            .replace('<h1>', '<div style="width:560px;height:30px;background:#e5b"></div><h1>')
        }
      ]
    ],
    { phone: true }
  );
  try {
    const { sha } = wide.album.timeline.versions[0]!,
      seen = wide.album.page(sha, 1)!,
      { rest } = await wide.album.whole(sha, 1);
    assert.deepEqual(
      seen.items.filter(i => i.kind === 'heading').map(i => i.name),
      ['The garden', 'Roses', 'Visit us']
    );
    assert.equal(rest!.readUInt32BE(20) / 2 + 844, seen.tall);
    assert.ok(seen.tall > 2200, String(seen.tall));
    assert.deepEqual(
      wide.album
        .checkup(1)
        .map(t => t.text)
        .sort(),
      [
        'Image doesn’t load: “A map” (map.png)',
        'Text “Open every day until six.” has too little contrast',
        'The page is wider than the screen'
      ]
    );
  } finally {
    await wide.close();
  }
});
test('pages that do not keep still are shown as far as possible', async () => {
  const words = (n: number) =>
      Array.from({ length: n }, (_, i) => `<h2>Part ${i}</h2><p style="height:300px">Words</p>`).join(''),
    doc = (body: string, script: string) =>
      `<!doctype html><html lang="en"><title>T</title>${body}<script>${script}</script>`;
  const restless = await Site.make(
    [
      [
        'Start',
        {
          'grow.html': doc(
            `<a href="gone.html">Bad link</a>${words(2)}<a href="grow.html">Fine link</a><div id="end" style="height:1px"></div>`,
            "let n = 0; new IntersectionObserver(e => { if (e.at(-1).isIntersecting && n++ < 2) end.insertAdjacentHTML('beforebegin', '<h2>More ' + n + '</h2><p style=\"height:500px\">Late</p>'); }).observe(end)"
          ),
          'leave.html': doc(words(8), 'setInterval(() => location.reload(), 9000)'),
          'lock.html': `<style>body{overflow:hidden}</style>${doc(words(4), '')}`
        }
      ]
    ],
    { pages: ['grow.html', 'leave.html', 'lock.html'] }
  );
  try {
    const { sha, looks } = restless.album.timeline.versions[0]!;
    assert.ok(
      looks.every(l => l?.picture),
      JSON.stringify(restless.album.timeline.failed)
    );
    assert.deepEqual(
      restless.album.checkup(0).map(t => t.text),
      ['Link “Bad link” goes to a page that doesn’t exist: /gone.html']
    );
    assert.ok(restless.album.page(sha, 0)!.items.some(i => i.name === 'More 2') && looks[0]!.tall! > 1500);
    assert.equal(looks[2]!.tall, undefined, 'nobody can scroll there');
  } finally {
    await restless.close();
  }
});
test('what is gone is named after the title it was under, and a repaint is told next to other news', async () => {
  const svg = (color: string) =>
      `<svg role="img" aria-label="Tree" width="200" height="200"><rect width="200" height="200" fill="${color}"/></svg>`,
    dot = '<div style="width:200px;height:120px;background:#b35"></div>',
    pond = block('The pond', '#cfe6f2');
  const garden = await Site.make([
    ['Start', { 'index.html': page([roses(dot), pond, block('Trees', '#fff', svg('#295')), end]) }],
    ['Drop the dot and the pond', { 'index.html': page([roses(), block('Trees', '#fff', svg('#295')), end]) }],
    ['Paint and dig', { 'index.html': page([roses(), pond, block('Trees', '#fff', svg('#952')), end]) }]
  ]);
  try {
    assert.deepEqual(garden.said(1), ['gone: Title “The pond”', 'gone: Something under “Roses”']);
    assert.deepEqual(garden.said(2), ['new: Title “The pond”', 'changed: Image “Tree” looks different']);
  } finally {
    await garden.close();
  }
});
test('a shared history has whole pages too', async () => {
  const out = `${site.dir}/out`,
    { count } = await share(site.project, site.album, site.camera, out);
  assert.equal(count, 1, 'the first screen never changed');
  assert.equal(readdirSync(`${out}/pictures`).length, 5);
  const host = createServer((q, r) => {
    try {
      r.writeHead(200, {
        'content-type': q.url === '/' ? 'text/html' : q.url!.endsWith('js') ? 'text/javascript' : 'image/webp'
      }).end(readFileSync(out + (q.url === '/' ? '/index.html' : q.url!)));
    } catch {
      r.writeHead(404).end();
    }
  });
  await new Promise<void>(done => {
    host.listen(0, '127.0.0.1', done);
  });
  try {
    await site.visit(
      async at => {
        await at.locator('#film button').nth(3).waitFor();
        await at.locator('#film button').nth(1).click();
        await at.waitForFunction(
          () =>
            document.querySelector('#sheet')!.scrollTop > 100 &&
            (document.querySelector('#baser') as HTMLImageElement).naturalWidth === 1280
        );
        assert.equal(await at.locator('#marks path').count(), 1);
      },
      undefined,
      `http://127.0.0.1:${(host.address() as AddressInfo).port}/`
    );
  } finally {
    host.close();
    host.closeAllConnections();
  }
});
