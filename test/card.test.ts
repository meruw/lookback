// How an app introduces itself: what tools write there, what nobody wrote, and pictures that chats cannot find.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { PNG } from 'pngjs';
import { judge, type Card, type Sign } from '../src/card.ts';
import { Site } from './site.ts';

const picture = (width: number, height: number) => PNG.sync.write(new PNG({ width, height })),
  sign = (more: Partial<Sign> = {}): Sign => ({
    url: 'https://courts.example/share.png',
    here: '/share.png',
    width: 1200,
    height: 630,
    bytes: 90_000,
    ...more
  });
const good: Card = {
  title: 'Courts by the river',
  tab: 'Courts by the river',
  about: 'Book a court in seconds.',
  icon: sign({ url: '/icon.svg', here: '/icon.svg' }),
  touch: null,
  name: '',
  share: { title: '', about: '', picture: sign(), url: '' },
  hidden: false
};
const said = (more: Partial<Card>, share: Partial<Card['share']> = {}) =>
  judge({ ...good, ...more, share: { ...good.share, ...share } }, 'https://courts.example').map(
    r => `${r.loud ? '! ' : ''}${r.text}`
  );

test('an app that says who it is has nothing to change', () => {
  assert.deepEqual(said({}), []);
});
test('names that a tool wrote are told apart from names that say nothing', () => {
  for (const name of [
    'Vite + React + TS',
    'Vite App',
    'React App',
    'Create Next App',
    'v0 App',
    'Lovable App',
    'Astro'
  ])
    assert.deepEqual(said({ title: name, tab: name }), [`! It is called “${name}”`], name);
  assert.match(judge({ ...good, title: 'Document', tab: 'Document' }, null)[0]!.why, /could be any page/);
  for (const name of ['Vite and friends', 'Home of the owls', 'Next stop: Lisbon', 'Angular momentum'])
    assert.deepEqual(said({ title: name, tab: name }), [], name);
  assert.deepEqual(said({ title: '', tab: '' }), ['! It has no name']);
  assert.deepEqual(said({ title: 'Vite App' }), ['Chats call it “Vite App”'], 'chats do not wait for scripts');
  assert.deepEqual(said({ title: 'Vite App' }, { title: 'Courts by the river' }), []);
});
test('a picture that chats cannot find, or do not want', () => {
  const of = (more: Partial<Sign> | null) => said({}, { picture: more && sign(more) });
  assert.deepEqual(of(null), ['A link to it shows no picture']);
  assert.deepEqual(of({ url: '/share.png' }), ['! Chats do not find its picture']);
  assert.deepEqual(of({ url: '/share.png', here: null }), ['! Its picture does not exist']);
  assert.deepEqual(of({ here: null }), ['! Its picture does not exist']);
  assert.deepEqual(
    of({ url: 'https://pictures.example.org/1.png', here: null }),
    [],
    'nobody here knows about other websites'
  );
  assert.deepEqual(of({ url: 'http://localhost:3000/share.png' }), [
    '! Its picture is only on the computer of whoever made it'
  ]);
  assert.deepEqual(of({ bytes: 1_400_000 }), ['Its picture is too heavy: 1.4 MB']);
  assert.deepEqual(of({ width: 64, height: 64 }), ['Its picture is too small: 64 points wide']);
});
test('icons, and what search engines are told', () => {
  assert.deepEqual(said({ icon: null }), ['It has no icon']);
  assert.deepEqual(said({ icon: sign({ url: '/vite.svg' }) }), ['Its icon is the one of a tool']);
  assert.deepEqual(said({ icon: sign({ url: './icon.png', here: null }) }), ['Its icon does not exist']);
  assert.deepEqual(said({ hidden: true }), ['Google is asked to leave it out']);
});

let site: Site;
const page = (head: string, script = '') =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8">${head}</head><body><h1>Courts</h1><script>${script}</script></body></html>`;
before(async () => {
  site = await Site.make(
    [
      [
        'Start',
        {
          'index.html': page('<title>Vite + React</title><link rel="icon" type="image/svg+xml" href="/vite.svg">'),
          'vite.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="4"/></svg>'
        }
      ],
      [
        'Give it a name',
        {
          'index.html': page(
            '<title>Vite + React</title><link rel="icon" href="/icon.png"><meta property="og:image" content="https://courts.example/share.png">',
            'document.title = "Courts by the river"'
          ),
          'icon.png': picture(32, 32)
        }
      ],
      [
        'Say it to everybody',
        {
          'index.html': page(
            '<title>Courts by the river</title><meta name="description" content="Book a court in seconds."><link rel="icon" href="/icon.png"><meta property="og:image" content="https://courts.example/share.png">'
          ),
          'share.png': picture(1200, 630)
        }
      ],
      ['Move the picture', { 'share.png': null, 'og.png': picture(1200, 630) }]
    ],
    { extras: () => ({ address: async () => 'https://courts.example' }) }
  );
});
after(async () => {
  await site?.close();
});

test('every remark knows since when it is so, and old names are kept', () => {
  const [now] = site.album.cards('https://courts.example');
  assert.deepEqual(
    now!.remarks.map(r => [r.kind, r.since.title, r.always]),
    [['gone', 'Move the picture', false]]
  );
  assert.deepEqual(
    now!.titles.map(t => [t.value, t.since.title]),
    [
      ['Courts by the river', 'Give it a name'],
      ['Vite + React', 'Start']
    ]
  );
  assert.deepEqual(
    site.album.trail(0).map(s => s.page!.card!.title),
    ['Vite + React', 'Vite + React', 'Courts by the river', 'Courts by the river'],
    'what is sent, not what a script makes of it'
  );
  const third = site.album.trail(0)[2]!.page!.card!.share.picture!;
  assert.deepEqual([third.here, third.width, third.height], ['/share.png', 1200, 630]);
});
test('people see it as others do, in a tab, on Google and in a chat', async () => {
  await site.visit(async at => {
    await at.locator('[data-room=card]').click();
    await at.getByText('1 thing people see before they open it is not right').waitFor();
    const text = await at.locator('#room').innerText();
    for (const part of [
      /Courts by the river\s+Book a court in seconds\./,
      /No picture arrives/,
      /courts\.example/,
      /Its picture does not exist[\s\S]*Since Nov 4, with “Move the picture”/,
      /What it was called[\s\S]*Vite \+ React/
    ])
      assert.match(text, part);
    assert.ok(await at.locator('.browser img').evaluate(i => (i as HTMLImageElement).naturalWidth > 0));
    await at.locator('[data-card^=at]').nth(1).click();
    assert.equal(await at.locator('#title').innerText(), 'Start');
  });
});
