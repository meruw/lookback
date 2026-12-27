// Finds the second red that nobody chose, and the commit it came with.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { apart, taste } from '../src/style.ts';
import { Site } from './site.ts';

const page = ({
  more = '',
  red = '#d42a14'
} = {}) => `<!doctype html><html lang="en"><title>Shop</title><style>body{margin:0;font:16px/1.4 Arial;color:#222}h1{font-size:32px}button{font:600 16px Arial;padding:10px 20px;border:0;border-radius:6px;background:#d42a14;color:#fff}.two{background:${red}}.soft{color:#0008}.line{border-top:1px solid #ddd}</style>
<h1>The shop</h1><p>Everything we make is here, and you can buy it today.</p><button>Buy</button> <button>Sell</button> <button class="two">Lend</button><p class="soft line">Prices are with tax.</p>${more}`;
const small = '<p style="font-size:15px">A note</p>',
  square = '<button style="border-radius:9px">Ask</button>',
  about =
    '<!doctype html><title>About</title><body style="margin:0;font:16px Arial;color:#222"><p>We make things by hand.</p><p style="color:#1458d4">Since 1980.</p>';
let site: Site;
before(async () => {
  site = await Site.make(
    [
      ['Start', { 'index.html': page(), 'about/index.html': about }],
      ['Lend things', { 'index.html': page({ red: '#d02c17' }) }],
      ['Add a note', { 'index.html': page({ red: '#d02c17', more: small }) }],
      ['Add a question', { 'index.html': page({ red: '#d02c17', more: small + square }) }]
    ],
    { pages: ['/', 'about/'], phone: true, also: { dark: true } }
  );
});
after(async () => {
  await site?.close();
});

test('colors are told apart as eyes do', () => {
  assert.ok(apart('#d42a14', '#d02c17') < 2);
  assert.ok(apart('#d42a14', '#1458d4') > 30);
  assert.ok(Math.abs(apart('#000000', '#ffffff') - 100) < 0.1);
  // A light green and a light beige are close, but nobody takes one for the other.
  assert.ok(apart('#e0eacb', '#f0e9d6') > 2.2);
});
test('colors, letters and buttons are counted over all pages', () => {
  const { colors, letters, buttons, counts } = site.album.taste(),
    hex = colors.map(c => c.hex);
  for (const c of ['#ffffff', '#222222', '#d42a14', '#d02c17', '#1458d4', '#dddddd']) assert.ok(hex.includes(c), c);
  // Half transparent black on white is a gray to everybody who sees it.
  assert.ok(hex.includes('#777777'), hex.join());
  assert.equal(colors.find(c => c.hex === '#1458d4')!.view, 2);
  assert.deepEqual([...new Set(letters.map(l => l.font))], ['Arial']);
  assert.deepEqual(
    [...new Set(letters.map(l => l.size))].sort((a, b) => a - b),
    [15, 16, 32]
  );
  assert.deepEqual(
    buttons.map(b => [b.name, b.n, b.back, b.round]),
    [
      ['Buy', 2, '#d42a14', 6],
      ['Lend', 1, '#d02c17', 6],
      ['Ask', 1, '#d42a14', 9]
    ]
  );
  // Nobody sees the other red arrive, so that commit is no version of its own.
  assert.deepEqual(
    counts.map(c => c && [c.colors, c.sizes, c.buttons]),
    [
      [7, 2, 2],
      [7, 3, 2],
      [7, 3, 3]
    ]
  );
});
test('what is almost the same is told, with the commit it came with', () => {
  const { odd, colors, buttons } = site.album.taste();
  assert.deepEqual(
    odd.map(o => o.text),
    [
      '#d42a14 and #d02c17 look almost the same',
      'Letters of 15 px next to letters of 16 px',
      'Two buttons that are almost the same: “Buy” has corners of 6 px, “Ask” has corners of 9 px'
    ]
  );
  assert.deepEqual(
    [colors.find(c => c.hex === '#d02c17')!, buttons[2]!].map(o => [o.since.title, o.always]),
    [
      ['Lend things', false],
      ['Add a question', false]
    ]
  );
  assert.match(odd[0]!.wish, /#d42a14 everywhere, also where it is #d02c17 now, as in “Lend”/);
});
test('people see them, and can ask for one', async () => {
  await site.visit(async at => {
    await at.click('[data-room=style]');
    assert.equal(await at.textContent('#room h1'), '3 pairs are almost the same');
    assert.equal(await at.locator('.twins i').count(), 2);
    await at.waitForFunction(() =>
      [...document.querySelectorAll<HTMLCanvasElement>('#room .cuts canvas')].every(c => c.width > 40 && c.height > 20)
    );
    assert.equal(await at.locator('.grow').count(), 3);
    if (process.env.LOOKBACK_LOOK)
      await at.screenshot({ path: `${process.env.LOOKBACK_LOOK}/style.png`, fullPage: true });
    await at.locator('.rows [data-style]').first().click();
    await at.waitForSelector('#marks path');
    assert.equal(await at.locator('main').isVisible(), true);
  });
});
test('a page that is gone does not count, and one that came later was not there from the start', async () => {
  const red =
      '<!doctype html><title>About</title><body style="margin:0;font:16px Arial;color:#222"><button style="border:0;background:#d02c17;color:#fff">Write to us</button>',
    two = await Site.make(
      [
        ['Start', { 'index.html': page() }],
        ['Say who we are', { 'about/index.html': red }],
        ['Say more', { 'index.html': page({ more: '<h2>More</h2>' }) }],
        ['Nobody read it', { 'about/index.html': null }]
      ],
      { pages: ['/', 'about/'] }
    );
  try {
    const now = two.album.taste();
    assert.deepEqual([now.pages, now.odd, now.colors.some(c => c.hex === '#d02c17')], [1, [], false]);
    assert.deepEqual(
      now.counts.map(c => c!.buttons),
      [1, 2, 2, 1]
    );
    two.album.timeline.versions.pop();
    const { trails } = { trails: two.album.trails().map(t => ({ ...t, trail: t.trail.slice(0, -1) })) },
      before = taste(trails, 3),
      late = before.colors.find(c => c.hex === '#d02c17')!;
    assert.deepEqual([before.pages, late.always, late.since.title, before.odd.length], [2, false, 'Say who we are', 1]);
  } finally {
    await two.close();
  }
});
