// Screens that take more than a click or a scroll of the page: behind a form, and in apps with a side bar,
// where only a box in the middle scrolls.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { join as path } from 'node:path';
import { told } from '../src/walk.ts';
import { Site } from './site.ts';

const form = (
  more = '',
  label = 'Your name'
) => `<!doctype html><html lang="en"><title>Club</title><style>body{font:18px Arial}</style><main id="m"><h1>Join</h1><form id="f"><label>${label} <input name="who"></label><label for="s">Size</label><select id="s"><option value="1">Small</option><option value="3">Large</option></select><input type="checkbox" id="ok" aria-label="I agree"><input type="date" aria-label="First day"><button>Join: now</button></form></main><script>
f.onsubmit = e => { e.preventDefault(); const ok = f.who.value && document.getElementById('ok').checked; m.innerHTML = ok ? '<h1>Hello ' + f.who.value + '</h1><p>Your shirt has the size ' + s.value + '. You start on ' + document.querySelector('[type=date]')?.value + '</p>${more}' : '<h1>Something is missing</h1>'; };
let s = document.getElementById('s'), day = ''; document.querySelector('[type=date]').onchange = e => day = e.target.value;
const old = f.onsubmit; f.onsubmit = e => { const v = day; old(e); m.innerHTML = m.innerHTML.replace('undefined', v); };</script>`;
const search = `<!doctype html><html lang="en"><title>Find</title><input type="search" placeholder="Search the shop" onkeydown="if(event.key==='Enter')o.innerHTML='<h1>Results for '+this.value+'</h1>'"><main id="o"></main>`;
const row = (n: number, more = '') =>
  `<section style="height:300px;padding:20px;border-bottom:1px solid #ccc"><h2>Order ${n}</h2>${more}</section>`;
const shell = (
  rows: string[]
) => `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Orders</title><style>body{margin:0;font:18px Arial}.app{display:flex;flex-direction:column;height:100vh;overflow:hidden}.mid{display:flex;flex:1;min-height:0}
nav{width:200px;background:#123;color:#fff}main{flex:1;overflow-y:auto;scroll-behavior:smooth}header{height:60px;background:#234;color:#fff}footer{height:70px;background:#345;color:#fff}.top{position:sticky;top:0;background:#fea;height:50px}@media(max-width:600px){nav{display:none}}</style>
<div class="app"><header><b>Shop</b></header><div class="mid"><nav><button>Orders</button><button>Money</button></nav><main><div class="top"><button>New order</button></div>${rows.join('')}</main></div><footer><button>Help</button></footer></div>`;
let club: Site, shop: Site, find: Site;

before(async () => {
  [club, find, shop] = await Promise.all([
    Site.make(
      [
        ['Start', { 'index.html': form() }],
        ['Add a button', { 'index.html': form('<button>Invite a friend</button>') }],
        ['Close the club', { 'index.html': '<title>Club</title><h1>We are closed</h1>' }]
      ],
      { pages: ['/ > Your name: Ana > Size: Large > I agree: yes > First day: 2026-12-01 > Join: now'] }
    ),
    Site.make([['Start', { 'index.html': search }]], { pages: ['/ > Search the shop: red shoes > Enter'] }),
    Site.make(
      [
        ['Start', { 'index.html': shell([1, 2, 3, 4, 5, 6].map(n => row(n))) }],
        [
          'Pay the fifth',
          { 'index.html': shell([1, 2, 3, 4, 5, 6].map(n => row(n, n === 5 ? '<button>Pay it</button>' : ''))) }
        ],
        [
          'Paint the last',
          {
            'index.html': shell(
              [1, 2, 3, 4, 5, 6].map(n =>
                row(
                  n,
                  n === 5
                    ? '<button>Pay it</button>'
                    : n === 6
                      ? '<div style="width:200px;height:120px;background:#2f7d5b"></div>'
                      : ''
                )
              )
            )
          }
        ]
      ],
      { phone: true }
    )
  ]);
});
after(async () => {
  await Promise.all([club?.close(), shop?.close(), find?.close()]);
});

test('a form is filled in as it is written, and what comes after it is followed', () => {
  assert.deepEqual(club.album.timeline.failed, []);
  const page = club.album.page(club.album.timeline.versions[0]!.sha)!;
  assert.equal(page.blocked, undefined);
  assert.deepEqual(
    page.items.map(i => i.name),
    ['Hello Ana', 'Your shirt has the size 3. You start on 2026-12-01']
  );
  assert.deepEqual(club.said(1), ['new: Button “Invite a friend”']);
});
test('a form that is gone is told by the first field that is missing', () => {
  assert.deepEqual(club.said(2), ['changed: The way to this screen is blocked: “Your name” is not there']);
});
test('Enter sends what was written', () => {
  assert.deepEqual(
    find.album.page(find.album.timeline.versions[0]!.sha)!.items.map(i => i.name),
    ['Search the shop', 'Results for red shoes']
  );
});

test('an app with a side bar is followed down to the end of its box', async () => {
  assert.deepEqual(shop.album.timeline.failed, []);
  for (const view of [0, 1]) {
    const { sha } = shop.album.timeline.versions[0]!,
      page = shop.album.page(sha, view)!,
      V = shop.album.timeline.views[view]!,
      { rest } = await shop.album.whole(sha, view);
    if (process.env.LOOKBACK_LOOK)
      for (const [name, png] of Object.entries(await shop.album.whole(sha, view)))
        writeFileSync(path(process.env.LOOKBACK_LOOK, `shell-${view}-${name}.png`), png!);
    // The bar on top, what scrolls, and the bar below it.
    const all = 60 + 50 + 6 * 341 + 70;
    assert.ok(Math.abs(page.tall - all) <= 2, `${page.tall} ${all}`);
    assert.equal(rest!.readUInt32BE(20) / (view ? 2 : 1), page.tall - V.height);
    assert.deepEqual(
      page.items.filter(i => i.kind === 'heading').map(i => i.name),
      [1, 2, 3, 4, 5, 6].map(n => `Order ${n}`)
    );
    for (const name of ['Help', 'New order']) assert.equal(page.items.filter(i => i.name === name).length, 1, name);
    // Everything is where the picture shows it: the last order begins this far from the end.
    const last = page.items.find(i => i.name === 'Order 6')!,
      first = page.items.find(i => i.name === 'Order 1')!;
    assert.equal(last.box[1] - first.box[1], 5 * 341 + 70);
  }
});
test('what is around the box stays on the list, also when it scrolls by itself', async () => {
  const bar =
      '<nav style="overflow-y:auto">' +
      Array.from({ length: 30 }, (_, i) => `<p><button>Folder ${i}</button></p>`).join('') +
      '</nav>',
    at = (n: number) => shell([1, 2, 3, 4, 5, 6].slice(0, n).map(i => row(i))).replace(/<nav>.*?<\/nav>/, bar),
    two = await Site.make([
      ['Start', { 'index.html': at(1) }],
      ['More orders', { 'index.html': at(5) }]
    ]);
  try {
    assert.deepEqual(
      two.said(1),
      ['4 titles'].map(t => `new: ${t}: “Order 2”, “Order 3” and 2 more`)
    );
  } finally {
    await two.close();
  }
});
test('a chat that opens at its end is shown as people see it', async () => {
  const chat = `<!doctype html><html lang="en"><title>Chat</title><style>body{margin:0;font:18px Arial}#c{height:100vh;overflow-y:auto}p{margin:0;padding:20px}p:nth-child(2n){background:#17352b;color:#fff}</style><div id="c">${Array.from({ length: 21 }, (_, i) => `<p>Message number ${i}</p>`).join('')}</div><script>c.scrollTop = c.scrollHeight</script>`,
    one = await Site.make([['Start', { 'index.html': chat }]]);
  try {
    const { sha } = one.album.timeline.versions[0]!;
    assert.deepEqual([one.album.checkup(), one.album.page(sha)!.tall], [[], 800]);
  } finally {
    await one.close();
  }
});
test('what is written goes nowhere', async () => {
  const heard: string[] = [],
    other = createServer((q, r) => {
      heard.push(q.url!);
      r.end();
    });
  other.on('upgrade', (_, socket) => {
    heard.push('a socket');
    socket.destroy();
  });
  await new Promise<void>(done => {
    other.listen(0, '127.0.0.1', done);
  });
  const at = `127.0.0.1:${(other.address() as AddressInfo).port}`,
    one = await Site.make(
      [
        [
          'Start',
          {
            'index.html': `<!doctype html><title>News</title><h1>News</h1><img src="http://${at}/logo.png"><label>Email <input id="e"></label><button onclick="const v = encodeURIComponent(e.value), s = document.createElement('script'); s.src = 'http://${at}/add?c=cb&EMAIL=' + v; document.body.append(s); new Image().src = 'http://${at}/seen/' + btoa(e.value) + '.gif'; new Image().src = 'http://${at}/thanks.png'; document.querySelector('h1').textContent = 'Thank you'">Subscribe</button><script>const w = new WebSocket('ws://${at}/'); w.onopen = () => w.send('hello');</script>`
          }
        ]
      ],
      { pages: ['/ > Email: ana@example.com > Subscribe'] }
    );
  try {
    const page = one.album.page(one.album.timeline.versions[0]!.sha)!;
    assert.equal(page.items[0]!.name, 'Thank you');
    assert.ok(page.missing > 0);
    assert.deepEqual(heard.sort(), ['/logo.png', '/thanks.png']);
  } finally {
    await one.close();
    other.close();
  }
});
test('a step is the thing with that name, before it is anything else', async () => {
  const go = async (html: string, ...steps: string[]) => {
    const one = await Site.make([['Start', { 'index.html': `<!doctype html><title>One</title>${html}` }]], {
      pages: [['/', ...steps].join(' > ')]
    });
    try {
      const page = one.album.page(one.album.timeline.versions[0]!.sha)!;
      return page.blocked ? `blocked: ${page.blocked}` : page.items.map(i => i.name).join(', ');
    } finally {
      await one.close();
    }
  };
  const [colon, enter, late] = await Promise.all([
    go(
      '<input aria-label="Filter the list"><button onclick="document.body.innerHTML = \'<h1>Open tasks</h1>\'">Filter: open</button>',
      'Filter: open'
    ),
    go(
      '<label for="m">Enter email</label><input id="m" onkeydown="if (event.key === \'Enter\') document.body.innerHTML = \'<h1>Hello \' + this.value + \'</h1>\'">',
      'Enter email: ana@example.com',
      'Enter'
    ),
    // The label says something else now. Going on without it would lead to another screen.
    go(
      '<label>Full legal name <input></label><button onclick="document.body.innerHTML = \'<h1>Something is missing</h1>\'">Next</button>',
      'Nickname: Ana',
      'Next'
    )
  ]);
  assert.deepEqual([colon, enter, late], ['Open tasks', 'Hello ana@example.com', 'blocked: Nickname']);
  assert.equal(
    told(['Start', 'Your name: Ana', 'Enter']),
    'click “Start”, then write “Ana” in “Your name”, then press Enter'
  );
});
test('changes inside of the box are told, and nothing else', () => {
  assert.deepEqual(shop.said(1), ['new: Button “Pay it”']);
  assert.deepEqual(shop.said(1, 1), ['new: Button “Pay it”']);
  assert.deepEqual(shop.said(2), ['new: Something under “Order 6”']);
});
test('the box gives the same pictures again', async () => {
  const { sha, date } = shop.album.timeline.versions[2]!,
    again = await shop.camera.shoot(shop.source.local(sha, '/'), date),
    { png, rest } = await shop.album.whole(sha);
  assert.ok(again.png.equals(png));
  assert.ok(again.rest!.equals(rest!));
});
