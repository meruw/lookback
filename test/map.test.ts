// Walks through a small website as a visitor would: a menu, pages below pages, many that are alike, a
// link to nowhere, one that only sends people on, and a page nobody links to.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Camera } from '../src/capture.ts';
import { Atlas } from '../src/atlas.ts';
import { serve } from '../src/server.ts';
import { Turn } from '../src/turn.ts';
import { Site } from './site.ts';

const page = (title: string, body = '') =>
  `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Club</title><style>body{font:18px Arial;margin:30px}nav a{margin-right:20px}</style><nav><a href="/">Club</a><a href="/courts/">Our courts</a><a href="/prices">Prices</a><a href="/news/">News</a></nav><h1>${title}</h1>${body}`;
const news = ['one', 'two', 'three', 'four', 'five', 'six'];
let site: Site,
  atlas: Atlas,
  shoots = 0;

before(async () => {
  site = await Site.make(
    [
      [
        'Start',
        {
          'index.html': page(
            'Welcome',
            '<a href="old.html">Rules</a> <a href="https://example.com/">Friends</a> <a href="/list.pdf">List</a>'
          ),
          'courts/index.html': page('Courts', '<a href="indoor.html">Inside</a>'),
          'courts/indoor.html': page('Indoor courts', '<p style="color:#eee">Only in winter</p>'),
          'news/index.html': page('News', news.map(n => `<a href="${n}.html">Number ${n}</a>`).join(' ')),
          ...Object.fromEntries(news.map(n => [`news/${n}.html`, page(`News ${n}`)])),
          'old.html': '<!doctype html><title>Moved</title><script>location.replace("/courts/")</script>',
          'secret.html': page('Only for us'),
          'part.html': '<p>A piece</p>',
          '404.html': page('Lost'),
          'list.pdf': 'x'
        }
      ]
    ],
    {
      extras: site => {
        const studio = async () => {
          const c = await Camera.open(),
            shoot = c.shoot.bind(c);
          c.shoot = (...a) => {
            shoots++;
            return shoot(...a);
          };
          return c;
        };
        atlas = new Atlas({
          project: site.project,
          repo: site.repo,
          source: site.source,
          studio,
          turn: new Turn(),
          dir: `${site.dir}/map`
        });
        return { atlas };
      }
    }
  );
  await atlas.look();
});
after(async () => {
  await site?.close();
});
const at = (path: string) => atlas.spots.find(s => s.path === path)!;

test('every page is found once, by the way people take', () => {
  assert.equal(atlas.problem, null);
  assert.deepEqual(
    atlas.spots
      .filter(s => s.state === 'ready')
      .map(s => [s.path, s.name, s.from === null ? null : atlas.spots[s.from]!.path]),
    [
      ['/', 'Home', null],
      ['/courts/', 'Our courts', '/'],
      ['/news/', 'News', '/'],
      ['/courts/indoor.html', 'Inside', '/courts/'],
      ['/news/one.html', 'Number one', '/news/'],
      ['/news/two.html', 'Number two', '/news/'],
      ['/news/three.html', 'Number three', '/news/'],
      ['/secret.html', 'Only for us', null]
    ]
  );
  assert.deepEqual(
    at('/news/')
      .to.map(n => atlas.spots[n]!.path)
      .slice(0, 2),
    ['/', '/courts/']
  );
});
test('a link to nowhere is on the map, with the words that lead there', () => {
  assert.deepEqual([at('/prices').state, at('/prices').by, at('/prices').problems], ['missing', 'Prices', []]);
});
test('pages that are alike are counted, not opened', () => {
  assert.equal(at('/news/three.html').more, 3);
});
test('a page that sends people on is no screen of its own', () => {
  assert.equal(at('/old.html').state, 'failed');
  assert.match(at('/old.html').why!, /Redirects to “Our courts”/);
  assert.ok(!atlas.spots.some(s => s.to.includes(atlas.spots.indexOf(at('/old.html')))));
});
test('it says what is wrong on every screen', () => {
  assert.deepEqual(
    at('/courts/indoor.html').problems.map(p => p.text),
    ['Link “Prices” goes to a page that doesn’t exist: /prices', 'Text “Only in winter” has too little contrast']
  );
});
test('the second walk needs no new pictures, and the first one is still there', async () => {
  const before = shoots,
    spots = structuredClone(atlas.spots);
  assert.ok(before > 5);
  await atlas.look();
  assert.equal(shoots, before);
  assert.deepEqual(atlas.spots, spots);
  assert.ok((await atlas.picture(atlas.spots[0]!.picture!))!.length > 1000);
  assert.equal(await atlas.picture('../../secret'), null);
});
test('screens behind a hash, links in a closed menu and files that are gone', async () => {
  const routes = ['shop', 'cart', 'about', 'contact', 'help'];
  let walk!: Atlas;
  const other = await Site.make(
    [
      [
        'Start',
        {
          'index.html': `<!doctype html><html lang="en"><title>App</title><style>.in{display:none}</style><a href="#/">Home</a> ${routes.map(r => `<a href="#/${r}">${r}</a>`).join(' ')}<div class="in"><a href="hidden.html">In the menu</a></div><a href="menu.pdf">Menu</a><h1>Hi</h1><script>onhashchange = () => { document.querySelector('h1').textContent = location.hash; }; onhashchange()</script>`,
          'hidden.html': page('Hidden')
        }
      ]
    ],
    {
      extras: s => ({
        atlas: (walk = new Atlas({
          project: s.project,
          repo: s.repo,
          source: s.source,
          studio: () => Camera.open(),
          turn: new Turn(),
          dir: `${s.dir}/map`
        }))
      })
    }
  );
  try {
    await walk.look();
    assert.deepEqual(
      walk.spots.map(s => s.path).sort(),
      ['/', ...routes.map(r => `/#/${r}`), '/courts/', '/hidden.html', '/news/', '/prices'].sort()
    );
    assert.equal(
      walk.spots.some(s => s.more),
      false
    );
    await other.visit(async at => {
      await at.locator('[data-room=map]').click();
      await at
        .locator('#room h1')
        .getByText(/^\d+ pages?$/)
        .waitFor();
      assert.match(
        await at.locator('.wrongs').innerText(),
        /Link “Menu” goes to a page that doesn’t exist: \/menu\.pdf/
      );
    });
  } finally {
    await other.close();
  }
});
test('people see the whole app at once', () =>
  site.visit(async at => {
    await at.locator('[data-room=map]').click();
    await at.locator('#room h1').getByText('8 pages').waitFor();
    assert.equal(await at.locator('.spot.missing').count(), 1);
    assert.ok((await at.locator('.lines path').count()) >= 4);
    assert.match(
      await at.locator('.wrongs').innerText(),
      /“Prices” goes to a page that doesn’t exist: \/prices\s+On “Home”/
    );
    await at.locator('.spot', { hasText: 'Inside' }).click();
    assert.match(await at.locator('#spot').innerText(), /Inside\s+\/courts\/indoor\.html\s+Linked from Our courts\./);
    assert.match(await at.locator('#sdo').innerText(), /--page "courts\/indoor\.html"/);
    assert.match(
      (await at.locator('#sdo a').getAttribute('href'))!,
      /^http:\/\/v[0-9a-f]{40}\.localhost:\d+\/courts\/indoor\.html$/
    );
  }));
test('a page of the map joins the timeline from the start page', async () => {
  const { project, source, album } = site,
    host = await serve(project, source, album, { atlas, studio: () => Camera.open(), home: 'http://localhost:4321/' });
  try {
    await site.visit(
      async at => {
        await at.locator('[data-room=map]').click();
        await at.locator('.spot', { hasText: 'Inside' }).click();
        assert.equal(
          await at.locator('#sdo a', { hasText: 'Add to timeline' }).getAttribute('href'),
          `http://localhost:4321/#settings=test%2Fapp&page=${encodeURIComponent('courts/indoor.html')}`
        );
      },
      undefined,
      `http://localhost:${host.port}`
    );
  } finally {
    host.close();
  }
});
