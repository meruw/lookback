// Weighs an app that gets heavier in ways people see and in ways they do not, and lighter again.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { scales, weigh, type Load, type Weight } from '../src/weight.ts';
import type { Page } from '../src/diff.ts';
import { Site } from './site.ts';

const page = (more: string) =>
  `<!doctype html><html lang="en"><title>Shop</title><style>body{font:18px Arial;margin:40px}</style><h1>Bread</h1>${more}`;
/** A picture that cannot be made smaller. */
const noise = (side: number) => {
  const row = side * 3 + 1,
    raw = randomBytes(row * side);
  for (let y = 0; y < side; y++) raw[y * row] = 0;
  const chunk = (n: string, d: Buffer) => {
      const out = Buffer.alloc(d.length + 12);
      out.writeUInt32BE(d.length, 0);
      out.write(n, 4, 'latin1');
      d.copy(out, 8);
      out.writeUInt32BE(crc(out.subarray(4, d.length + 8)), d.length + 8);
      return out;
    },
    head = Buffer.alloc(13);
  head.writeUInt32BE(side, 0);
  head.writeUInt32BE(side, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ]);
};
const crc = (b: Buffer) => {
  let c = ~0;
  for (const x of b) {
    c ^= x;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return ~c >>> 0;
};
let site: Site;

before(async () => {
  site = await Site.make([
    [
      'Start',
      { 'index.html': page('<script src="app-AbC12345.js"></script>'), 'app-AbC12345.js': `/*${'x'.repeat(400_000)}*/` }
    ],
    [
      'Show the oven',
      {
        'index.html': page(
          '<script src="app-AbC12345.js"></script><img src="oven.png" width="300" height="300" alt="Oven">'
        ),
        'oven.png': noise(500)
      }
    ],
    [
      'Add a library',
      {
        'index.html': page(
          '<script src="app-Zz9Kq1Lm.js"></script><img src="oven.png" width="300" height="300" alt="Oven">'
        ),
        'app-Zz9Kq1Lm.js': `/*${randomBytes(300_000).toString('base64')}*/`
      }
    ],
    [
      'Say hello',
      {
        'index.html': page(
          '<script src="app-Zz9Kq1Lm.js"></script><p>Hello</p><img src="oven.png" width="300" height="300" alt="Oven">'
        )
      }
    ],
    [
      'Smaller oven',
      {
        'index.html': page(
          '<script src="app-Zz9Kq1Lm.js"></script><p>Hello</p><img src="oven.png" width="300" height="300" alt="Oven">'
        ),
        'oven.png': noise(60)
      }
    ]
  ]);
});
after(async () => {
  await site?.close();
});

test('text counts as it is sent, packed', () => {
  const [first] = site.album.scales().versions;
  assert.ok(first!.total < 5000, `${first!.total}`);
  assert.deepEqual(first!.files.map(f => f[0]).sort(), ['The page itself', 'app-AbC12345.js']);
});
test('every jump names its commit and its file, also when nothing changed on the page', () => {
  assert.deepEqual(
    site.album.timeline.versions.map(v => v.title),
    ['Start', 'Show the oven', 'Say hello', 'Smaller oven']
  );
  const { jumps } = site.album.scales();
  assert.deepEqual(
    jumps.map(j => [j.title, j.version, j.file, j.fresh, Math.round(j.by / 10_000)]),
    [
      ['Show the oven', 1, 'oven.png', true, 75],
      ['Add a library', 1, 'app-Zz9Kq1Lm.js', false, 30],
      ['Smaller oven', 3, 'oven.png', false, -74]
    ]
  );
});
test('nobody is blamed for what cannot be known', () => {
  const at = (sha: string, files: Load[], from: Weight['from'] = 'files', dark = false) => ({
    version: 0,
    from: { sha, date: '', title: sha },
    page: dark
      ? null
      : ({ weight: { total: files.reduce((n, f) => n + f[1], 0), count: 1, files, from } } as unknown as Page),
    ...(dark && { dark })
  });
  // A copy that is published is smaller than the same one built here.
  const moved = scales(
    [at('a', [['app.js', 100_000, 'code']], 'published'), at('b', [['app.js', 400_000, 'code']], 'built')],
    1
  );
  assert.deepEqual([moved.jumps, moved.mixed], [[], true]);
  // The commit in between did not build, so it may have been that one.
  const gap = scales(
    [at('a', [['app.js', 100_000, 'code']]), at('b', [], 'files', true), at('c', [['app.js', 400_000, 'code']])],
    1
  );
  assert.deepEqual(
    gap.jumps.map(j => [j.sha, j.unsure]),
    [['c', true]]
  );
  // Two photographs of two days stay two files.
  assert.deepEqual(
    weigh(
      ['photo-20240115.jpg', 'photo-20240220.jpg'].map(f => ({ url: `https://a.test/${f}`, type: 'image', bytes: 5 })),
      'https://a.test'
    ).files.map(f => f[0]),
    ['photo-20240115.jpg', 'photo-20240220.jpg']
  );
});
test('files of others keep the name of their place', () => {
  assert.deepEqual(
    weigh(
      [
        { url: 'https://a.test/x/', type: 'document', bytes: 10 },
        { url: 'https://cdn.test/lib-1a2B3c4D.min.js?v=2', type: 'script', bytes: 30 },
        { url: 'https://a.test/i.png', type: 'image', bytes: 0 },
        { url: 'https://fonts.test/s/vEFI2_tTDB4M7.woff2', type: 'font', bytes: 5 },
        { url: 'https://fonts.test/s/u-4n0qyriQ.woff2', type: 'font', bytes: 4 }
      ],
      'https://a.test'
    ),
    {
      total: 49,
      count: 5,
      files: [
        ['lib-1a2B3c4D.min.js from cdn.test', 30, 'code'],
        ['The page itself', 10, 'code'],
        ['Lettering from fonts.test', 9, 'font']
      ]
    }
  );
});
test('people see what made it heavier, and go there', () =>
  site.visit(async at => {
    await at.locator('[data-room=checkup]').click();
    await at.locator('.heavy .hero').waitFor();
    assert.match(await at.locator('.heavy .hero').innerText(), /^3\d\d\sKB$/);
    assert.equal(await at.locator('.bars button').count(), 4);
    assert.equal(await at.locator('.bars .red').count(), 1);
    assert.match(
      (await at.locator('.jumps').innerText()).replace(/\s+/g, ' '),
      /Nov 5 7\d\d KB less, without so much of oven\.png Smaller oven Nov 3 30\d KB more, because of a larger app-Zz9Kq1Lm\.js Add a library Nov 2 75\d KB more, because of oven\.png Show the oven/
    );
    await at.locator('.bars button').nth(1).focus();
    assert.match(await at.locator('.plot .tip').innerText(), /1\.1\sMB\s+Nov 2: Show the oven\s+Most of it: oven\.png/);
    await at.locator('.jumps button').last().click();
    assert.equal(await at.locator('#title').innerText(), 'Show the oven');
  }));
