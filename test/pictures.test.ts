// Checks the engine against pixelmatch, which counts the same way, and then what Lookback says
// about changes that no word describes. The pages are real and drawn by the browser.
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { Camera, type Capture } from '../src/capture.ts';
import { comparePages } from '../src/diff.ts';
import { comparePictures } from '../src/pictures.ts';

const court = (color: string) =>
  `<div style="position:absolute;left:760px;top:90px;width:400px;height:240px;border-radius:14px;background:${color}"><div style="margin:30px;height:180px;border:3px solid #fff"></div></div>`;
const words =
  '<h1>Book a court</h1><p>Four outdoor courts by the river, open until ten.</p><label>Day <input></label> <button id="go">Book</button><p>Bring your own racket.</p>';
const page = (body: string, style = '') =>
  `<!doctype html><html lang="en"><title>Courts</title><style>body{font:18px Arial;margin:40px;background:#f3efe4;color:#16302b}${style}</style>${body}`;
const pages = {
  plain: page(words),
  drawn: page(words + court('#2f7d5b')),
  blue: page(words + court('#2b5fb8')),
  pushed: page(`<div style="height:60px"></div>${words}`),
  nudged: page(words, 'body{position:relative;top:10px}'),
  button: page(words, '#go{background:#e2582b;border-color:#e2582b}'),
  dark: page(words, 'body{background:#10182c;color:#fff}'),
  more: page(words + court('#2f7d5b') + '<h2>Your next game</h2>'),
  polyglot: page('<h1 id="hi"></h1><script>hi.textContent = navigator.language</script>'),
  choice: page(
    '<label>Hour <select><option>18:00<option>19:00</select></label><label for="d">Day</label><input id="d" value="Monday">'
  ),
  watch: page(
    '<h1 id="now"></h1><script>now.textContent = performance.now() + " ms after " + new Date().toString().slice(0, 24)</script>'
  )
};
type Name = keyof typeof pages;
const shots = {} as Record<Name, Capture>;
let server: Server, camera: Camera;
const address = (n: Name) => `http://127.0.0.1:${(server.address() as AddressInfo).port}/${n}`;

before(async () => {
  server = createServer((q, r) => {
    r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    r.end(pages[q.url!.slice(1) as Name] ?? '');
  });
  await new Promise<void>(done => {
    server.listen(0, '127.0.0.1', done);
  });
  camera = await Camera.open();
  await Promise.all(
    (Object.keys(pages) as Name[]).map(async n => {
      shots[n] = await camera.shoot(address(n), '2026-11-01T10:00:00Z');
    })
  );
});
after(async () => {
  await camera?.close();
  server?.close();
});

const said = (a: Name, b: Name) =>
  comparePages(shots[a].page, shots[b].page, comparePictures(shots[a].png, shots[b].png)).map(
    c => `${c.type}: ${c.text}`
  );

test('the engine counts exactly like pixelmatch', () => {
  const all = Object.values(shots);
  for (const a of all)
    for (const b of all) {
      const x = PNG.sync.read(a.png),
        y = PNG.sync.read(b.png),
        count = pixelmatch(x.data, y.data, undefined, x.width, x.height, { threshold: 0.1 });
      assert.equal(Math.round(comparePictures(a.png, b.png).share * x.width * x.height), count);
    }
});
test('a drawing without words is noticed, and so is its end', () => {
  assert.deepEqual(said('plain', 'drawn'), ['new: Something at the top right']);
  assert.deepEqual(said('drawn', 'plain'), ['gone: Something at the top right']);
});
test('the place of a change is exact', () => {
  assert.deepEqual(
    comparePictures(shots.plain.png, shots.drawn.png).regions.map(r => r.box),
    [[760, 90, 400, 240]]
  );
});
test('a drawing with another color looks different', () => {
  assert.deepEqual(said('drawn', 'blue'), ['changed: Something at the top right looks different']);
});
test('a button with another color is called by its name', () => {
  assert.deepEqual(said('plain', 'button'), ['changed: Button “Book” looks different']);
});
test('what only moved is not a change of its own', () => {
  assert.deepEqual(said('plain', 'pushed'), ['changed: Part of the page moved down']);
  assert.deepEqual(said('plain', 'nudged'), ['changed: Part of the page moved down a little']);
  // The browser says how far the title went; the engine finds it out from the pictures alone.
  assert.equal(
    comparePictures(shots.plain.png, shots.pushed.png).moved.y,
    shots.pushed.page.items[0]!.box[1] - shots.plain.page.items[0]!.box[1]
  );
});
test('words that explain a change are enough', () => {
  assert.deepEqual(said('drawn', 'more'), ['new: Title “Your next game”']);
});
test('a whole new look is said once', () => {
  assert.deepEqual(said('plain', 'dark'), ['changed: New background color']);
});
test('the clock of a page stands still from its first moment', () => {
  assert.equal(shots.watch.page.items[0]?.name, '0 ms after Sun Nov 01 2026 12:00:00');
});
test('a field is called like its label, without what is chosen in it', () => {
  assert.deepEqual(
    shots.choice.page.items.filter(i => i.kind === 'field').map(i => i.name),
    ['Hour', 'Day']
  );
});
test('an app that speaks several languages is asked for one', async () => {
  const seen = await Promise.all(
    ['fr-FR', 'en-US'].map(async language => {
      const other = await Camera.open(language);
      try {
        return (await other.shoot(address('polyglot'), '2026-11-01T10:00:00Z')).page.items[0]?.name;
      } finally {
        await other.close();
      }
    })
  );
  assert.deepEqual(seen, ['fr-FR', 'en-US']);
});
test('damaged pictures are refused and do no harm', () => {
  const { png } = shots.plain;
  assert.throws(() => comparePictures(png, Buffer.from('nothing')), /isn’t a screenshot/);
  assert.throws(() => comparePictures(png, Buffer.concat([png.subarray(0, 19), Buffer.from([1]), png.subarray(20)])));
  assert.equal(comparePictures(png, shots.drawn.png).regions.length, 1);
});
