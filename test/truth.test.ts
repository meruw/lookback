// What Lookback says about a page has to be true: nothing that nobody can see, and nothing that a commit did not do.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { comparePages, pair, type Item, type Page } from '../src/diff.ts';
import { hint } from '../src/hint.ts';
import { readFile } from 'node:fs/promises';
import { history, sum } from '../src/tell.ts';
import { viewsOf } from '../src/timeline.ts';
import { Site, type Files } from './site.ts';

const item = (kind: Item['kind'], name: string, more: Partial<Item> = {}): Item => ({
  ...{ kind, name, box: [0, 0, 100, 40], size: 16, color: 'rgb(0, 0, 0)', back: '', key: '', covered: false },
  ...more
});
const page = (items: Item[], more: Partial<Page> = {}): Page => ({
  ...{ items, back: 'rgb(255, 255, 255)', font: 'arial', width: 1280, height: 800, fold: 800, tall: 800 },
  ...{ errors: 0, missing: 0, problems: [] },
  ...more
});
const say = (a: Page, b: Page) => comparePages(a, b).map(c => `${c.type}: ${c.text}`);

/** A picture of one color. */
function png(size: number, color: [number, number, number]): Buffer {
  const crc = (data: Buffer) => {
    let c = ~0;
    for (const byte of data) {
      c ^= byte;
      for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    }
    return ~c >>> 0;
  };
  const part = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [long, sum] = [data.length, crc(body)].map(n => {
      const b = Buffer.alloc(4);
      b.writeUInt32BE(n);
      return b;
    });
    return Buffer.concat([long!, body, sum!]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), ...Array.from({ length: size }, () => Buffer.from(color))]);
  const rows = Buffer.concat(Array.from({ length: size }, () => row));
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    part('IHDR', head),
    part('IDAT', deflateSync(rows)),
    part('IEND', Buffer.alloc(0))
  ]);
}

test('another name for those who listen to the page is nothing that people see', () => {
  assert.deepEqual(
    say(page([item('link', 'About')]), page([item('link', 'Go to the part about me', { shown: 'About' })])),
    []
  );
});

test('pictures without a name are told apart by their file', () => {
  const picture = (file: string, y: number, high = 200) => item('picture', '', { file, box: [100, y, 300, high] });
  const { pairs, fresh } = pair(
    [picture('/a.png', 0), picture('/b.png', 220)],
    [picture('/new.png', 0), picture('/a.png', 220), picture('/b.png', 440)]
  );
  assert.deepEqual(
    pairs.map(([a, b]) => [a.file, b.file]),
    [
      ['/a.png', '/a.png'],
      ['/b.png', '/b.png']
    ]
  );
  assert.deepEqual(
    fresh.map(f => f.file),
    ['/new.png']
  );
});

test('a picture that does not arrive any more did not get smaller', () => {
  const photo = (more: Partial<Item>) => item('picture', 'Me', { src: '/me.jpg', file: '/me.jpg', ...more });
  const [there, gone] = [photo({ box: [0, 0, 300, 300] }), photo({ box: [0, 0, 30, 30], lacks: true })];
  assert.deepEqual(say(page([there]), page([gone])), ['changed: Image “Me” doesn’t load anymore']);
  assert.deepEqual(say(page([gone]), page([there])), ['changed: Image “Me” loads again']);
  // Somebody else’s film may come late. The project has nothing to do with it.
  const film = (more: Partial<Item>) => item('picture', '', { file: 'https://films.example/a.mp4', ...more });
  assert.deepEqual(say(page([film({})]), page([film({ box: [0, 0, 300, 150], lacks: true })])), []);
});

test('a title that got a longer name is the same title', () => {
  assert.deepEqual(say(page([item('heading', 'Blog')]), page([item('heading', 'Tech blog')])), [
    'changed: Title “Blog” now says “Tech blog”'
  ]);
  const a = 'AI Powered Ticketing Platform';
  const b = 'BookMyShow 2.0: AI-Powered Ticketing';
  assert.equal(pair([item('heading', a)], [item('heading', b, { box: [500, 500, 90, 40] })]).pairs.length, 1);
  assert.equal(pair([item('link', 'Go to cart')], [item('link', 'Go to shop')]).pairs.length, 0);
  assert.equal(
    pair([item('button', 'Delete it')], [item('button', 'Create it', { box: [500, 500, 90, 40] })]).pairs.length,
    0
  );
});

test('without its data nobody knows whether a page was fine before', () => {
  assert.deepEqual(say(page([], { missing: 2 }), page([], { errors: 1 })), []);
  assert.deepEqual(say(page([]), page([], { errors: 1 })), ['changed: New JavaScript error']);
});

const html = (body: string, head = '') =>
  `<!doctype html><html lang="en"><title>Me</title><style>body{font:18px Arial;margin:20px}</style>${head}${body}</html>`;
const about = (more: string) =>
  html(
    `<h1>Hello</h1><div style="height:50px;overflow:hidden"><p style="margin:0;height:50px">About me</p>${more}</div><p><a href="https://github.com/x">GitHub</a></p><img src="me.png" style="width:120px"><script>document.body.append(prompt('Who are you?').length>1?'Welcome':'Nobody')</script>`
  );
let site: Site;
before(async () => {
  // A server that gives another film every time it is asked.
  let asked = 0;
  const films = createServer((_, response) => {
    response.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' });
    response.end(png(40 + 60 * (asked++ % 2), [200, 30, 30]));
  });
  await new Promise<void>(done => films.listen(0, '127.0.0.1', done));
  const far = `<img id="far" src="http://127.0.0.1:${(films.address() as AddressInfo).port}/film.png">`;
  const steps: [string, Files][] = [
    ['Say who I am', { 'index.html': about(''), 'me.png': png(60, [20, 90, 200]), 'README.md': 'Me' }],
    [
      'Add my games to the closed box',
      { 'index.html': about('<p><a href="https://example.com">Musical chairs</a></p>') }
    ],
    ['Lose the photo', { 'me.png': null }],
    ['Show a film', { 'me.png': png(60, [20, 90, 200]), 'index.html': about('').replace('</html>', `${far}</html>`) }],
    ['Fix a typo in the readme', { 'README.md': 'This is me', Procfile: 'web: node x.js' }]
  ];
  site = await Site.make(steps, { pages: ['/', '/ > Musical chaos', '/ > Secret word: swordfish'] });
  films.close();
});
after(() => site?.close());

test('what a closed box hides is in no list', () => {
  const { versions } = site.album.timeline;
  assert.ok(versions[0]!.unseen.includes('Add my games to the closed box'), JSON.stringify(versions.map(v => v.title)));
  assert.ok(!site.album.things().some(t => t.name === 'Musical chairs'));
});

test('a page that asks for a name gets one, and opens', () => {
  assert.deepEqual(site.album.timeline.failed, []);
  assert.match(site.album.words().texts[0]!, /Welcome/);
});

test('a photo that is lost is told as that', () => {
  assert.deepEqual(site.said(1), ['changed: Image at the top left doesn’t load anymore']);
});

test('a commit that leaves alone what the page is made of changed nothing, whatever screenshot says', () => {
  const last = site.album.timeline.versions.at(-1)!;
  assert.equal(last.title, 'Show a film');
  assert.deepEqual(last.unseen, ['Fix a typo in the readme']);
});

test('a way that nobody can go is told', () => {
  assert.equal(site.album.timeline.views[1]!.lost, 'Musical chaos');
  assert.equal(site.album.timeline.views[0]!.lost, undefined);
  // What was meant to be written there is nobody's business.
  assert.equal(site.album.timeline.views[2]!.lost, 'Secret word');
  assert.ok(!JSON.stringify(site.album.timeline.versions).includes('swordfish'));
  const lines = sum({ project: site.project, album: site.album, answers: null } as never, 1);
  assert.match(lines.join('\n'), /5 commits became 3 versions[^]*“Musical chaos” wasn’t found in any version/);
  assert.match(
    history(site.album.timeline).join('\n'),
    /Lose the photo\n Home, computer; Home > Musical chaos, computer; .*\n {3}Changed Image at the top left doesn’t load anymore/
  );
});

test('a way may begin with a button of the home page', () => {
  assert.equal(viewsOf(['Start > Settings'])[0]!.name, 'Home > Start > Settings');
  assert.equal(viewsOf(['/ > Start > Settings'])[0]!.name, 'Home > Start > Settings');
  assert.equal(viewsOf(['about/ > Start'])[0]!.page, 'about/');
  assert.equal(viewsOf(['about'])[0]!.page, 'about');
});

test('a project with nothing to show says why, and what would help', async () => {
  const of = (files: Record<string, string>, more = {}) =>
    hint(
      { commits: [{ sha: 'a' }], branch: 'main', folder: '', ...more } as never,
      {
        files: async () => new Map(Object.keys(files).map(f => [f, f])),
        text: async (_: string, path: string) => files[path]
      } as never
    );
  assert.deepEqual(await of({ 'startup.html': '<h1>x</h1>', 'old/deep/page.html': '' }), {
    text: 'There’s no index.html in the root folder, but there’s startup.html.',
    option: '--page startup.html',
    page: 'startup.html'
  });
  assert.equal((await of({ 'demo/index.html': '<h1>x</h1>', 'z.js': '' }))!.option, '--page demo/index.html');
  assert.match((await of({ '_config.yml': '', 'index.html': '---\n---\n{% for %}' }))!.text, /Jekyll/);
  assert.match((await of({ 'hugo.toml': '', 'content/a.md': '' }))!.text, /Hugo/);
  assert.equal((await of({ 'index.scss': '' }, { published: 'gh-pages' }))!.option, '--branch gh-pages');
  assert.equal((await of({ 'main.py': '' }))!.option, null);
  // The rule for templates is about whole pages, not about lines in them.
  assert.ok(!(await readFile(new URL('../web/index.html', import.meta.url), 'utf8')).startsWith('---'));
});
