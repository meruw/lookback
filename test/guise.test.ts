// The same app for other people: on a device that is dark at night, and with a browser that asks for Spanish.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { repeats, tongue, viewsOf } from '../src/timeline.ts';
import { untranslated } from '../src/checkup.ts';
import type { Item, Page } from '../src/diff.ts';
import { tidy } from '../src/home.ts';
import { Site } from './site.ts';

const page = ({
  pay = 'es: "Pagar la cuenta"',
  dark = '#eee',
  more = ''
} = {}) => `<!doctype html><html lang="en"><title>Table</title><style>body{margin:0;font:18px Arial;background:#fff;color:#222}p{color:var(--p,#333)}@media(prefers-color-scheme:dark){body{background:#111;color:#eee;--p:${dark}}}</style><main></main><script>
const say = all => all[navigator.language.slice(0, 2)] ?? all.en;
document.querySelector('main').innerHTML = '<h1>' + say({ en: 'Book a table', es: 'Reserva una mesa' }) + '</h1><p>' + say({ en: 'We are open every day.', es: 'Abrimos todos los días.' }) + '</p><button>' + say({ en: 'Pay the bill', ${pay} }) + '</button>${more}';
for (const b of document.querySelectorAll('button')) b.onclick = () => { b.title = 'Done' };</script>`;
let site: Site;
before(async () => {
  site = await Site.make(
    [
      ['Start', { 'index.html': page() }],
      ['Forget the Spanish', { 'index.html': page({ pay: '' }) }],
      ['Darken the text', { 'index.html': page({ pay: '', dark: '#1c1c1c' }) }],
      ['Add a map', { 'index.html': page({ dark: '#1c1c1c', more: '<button>OK</button>' }) }]
    ],
    { also: { dark: true, languages: ['es'] } }
  );
});
after(async () => {
  await site?.close();
});

test('the dark and other languages are views of their own, after the usual ones', () => {
  assert.deepEqual(
    viewsOf(['/', 'about/'], true, { dark: true, languages: ['es', 'es'] }).map(v => [v.name, v.screen, v.of]),
    [
      ['Home', 'computer', undefined],
      ['Home', 'phone', undefined],
      ['/about', 'computer', undefined],
      ['/about', 'phone', undefined],
      ['Home (dark)', 'computer', 0],
      ['Home (dark)', 'phone', 1],
      ['/about (dark)', 'computer', 2],
      ['/about (dark)', 'phone', 3],
      ['Home (Spanish)', 'computer', 0],
      ['Home (Spanish)', 'phone', 1],
      ['/about (Spanish)', 'computer', 2],
      ['/about (Spanish)', 'phone', 3]
    ]
  );
  assert.equal(tongue('pt-BR'), 'Brazilian Portuguese');
  // Nobody gets through a door by its name in another language.
  assert.deepEqual(
    viewsOf(['/', '/ > Settings'], false, { dark: true, languages: ['es'] }).map(v => [v.name, v.of]),
    [
      ['Home', undefined],
      ['Home > Settings', undefined],
      ['Home (dark)', 0],
      ['Home > Settings (dark)', 1],
      ['Home (Spanish)', 0]
    ]
  );
  assert.deepEqual(tidy({ dark: true, languages: ['es', 'es', '--help', 3, 'pt-BR'] }), {
    dark: true,
    languages: ['es', 'pt-BR']
  });
});
test('a text that lost its translation is told, with the commit that did it', () => {
  const wrong = site.album.checkup(2);
  assert.deepEqual(
    wrong.map(t => [t.text, t.began.title, t.ended?.title]),
    [['Button “Pay the bill” is not translated to Spanish', 'Forget the Spanish', 'Add a map']]
  );
  assert.deepEqual(site.album.checkup(0), []);
  assert.deepEqual(site.said(1, 2), ['changed: Button “Pagar la cuenta” now says “Pay the bill”']);
});
test('words that only the dark hides are found there', () => {
  assert.deepEqual(
    site.album.checkup(1).map(t => [t.text, t.began.title]),
    [['Text “We are open every day.” is hard to read: its color is too close to the background', 'Darken the text']]
  );
});
test('what happens everywhere is told once', () => {
  const { views, versions } = site.album.timeline;
  assert.deepEqual(
    versions.map(v => v.title),
    ['Start', 'Forget the Spanish', 'Add a map']
  );
  // The new button is the same by day and in the dark. In Spanish, another one changed too.
  assert.deepEqual(
    [1, 2].map(i => repeats(views, versions[2]!.looks, i)),
    [true, false]
  );
  assert.equal(repeats(views, versions[1]!.looks, 2), false);
});
test('names are no missing translations, and an app with one language is told as that', () => {
  const spanish = { code: 'es', name: 'Spanish' },
    on = (...names: string[]) =>
      ({
        items: names.map((name): Item => ({
          kind: 'text',
          name,
          box: [0, 0, 9, 9],
          size: 16,
          color: '',
          back: '',
          key: '',
          covered: false
        }))
      }) as Page,
    all = on('Ada Lovelace', 'you@example.com', 'Menu', 'Read the news', 'Buy a ticket', 'Find us here');
  assert.deepEqual(untranslated(all, on('Ada Lovelace', 'you@example.com', 'Menu', 'Lee las noticias'), spanish), []);
  assert.deepEqual(untranslated(all, all, spanish), [{ kind: 'mono', note: 'Spanish' }]);
  // With a menu in Spanish, it does speak it, only not everywhere.
  assert.deepEqual(
    untranslated(all, on('Menú', 'Read the news', 'Buy a ticket', 'Find us here'), spanish).map(p => p.kind),
    ['same', 'same', 'same']
  );
  // An app that is in Spanish for everybody has nothing to translate.
  assert.deepEqual(
    [untranslated({ ...all, lang: 'es-MX' }, all, spanish), untranslated(all, all, spanish, 'es')],
    [[], []]
  );
});
test('people choose in the page how they want to see it', async () => {
  await site.visit(async at => {
    await at.waitForSelector('#rooms:not([hidden])');
    assert.deepEqual(await at.locator('#pg option').allTextContents(), ['Home', 'Home (dark)', 'Home (Spanish)']);
    assert.equal(await at.locator('#also').isHidden(), false);
    await at.selectOption('#pg', 'Home (dark)');
    await at.waitForFunction(() => /\/shots\/1\//.test((document.getElementById('base') as HTMLImageElement).src));
  });
});
test('what is wrong for everybody is one thing, whatever it is called there', async () => {
  const two = await Site.make(
    [
      [
        'Start',
        {
          'index.html': `<!doctype html><title>Table</title><main></main><script>document.querySelector('main').innerHTML = '<h1>' + (navigator.language.startsWith('es') ? 'Mesa' : 'Table') + '</h1><a href="gone.html">' + (navigator.language.startsWith('es') ? 'Precios' : 'Prices') + '</a>';</script>`
        }
      ]
    ],
    { also: { dark: true, languages: ['es'] } }
  );
  try {
    assert.deepEqual(
      [0, 1, 2].map(i => two.album.checkup(i).map(t => t.text)),
      [
        ['Link “Prices” leads to a page that does not exist: /gone.html'],
        ['Link “Prices” leads to a page that does not exist: /gone.html'],
        ['Link “Precios” leads to a page that does not exist: /gone.html']
      ]
    );
    await two.visit(async at => {
      await at.click('[data-room=checkup]');
      assert.equal(await at.textContent('#room h1'), '1 thing is not right today');
    });
  } finally {
    await two.close();
  }
});
