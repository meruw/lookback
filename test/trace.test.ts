// Learns the way to a screen from somebody who goes there, and goes it again.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Page as Tab } from 'playwright-core';
import { Camera } from '../src/capture.ts';
import { serve } from '../src/server.ts';
import { trace, Tracer } from '../src/trace.ts';
import { Site } from './site.ts';

const html = (body: string, code = '') =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><title>Courts</title><style>body{font:18px Arial}</style><main id="m">${body}</main><script>${code}</script>`;
/** A shop of two pages. Its second one only opens a basket for those who put something in. */
const shop = html(
    '<h1>Courts</h1><p>Open until ten.</p><button onclick="add(1)">Add</button><button onclick="add(2)">Add</button><a href="book.html">Book</a>',
    `const m = document.getElementById('m');
function add(n) { m.innerHTML = '<h1>Racket ' + n + '</h1><button>Pay for racket ' + n + '</button>'; }`
  ),
  book = html(
    `<h1>Book a court</h1><form onsubmit="event.preventDefault(); done()"><label>Your name <input id="n"></label>
<label>Password <input type="password" id="p"></label><label>Size <select id="s"><option>Small</option><option>Large</option></select></label>
<label><input type="checkbox" id="c"> With balls</label><button>Next</button></form><button class="x"><svg width="20" height="20"></svg></button>`,
    `function done() { const v = i => document.getElementById(i); document.getElementById('m').innerHTML = '<h1>Thank you, ' + v('n').value + '</h1><p>A ' + v('s').value.toLowerCase() + ' court, ' + (v('c').checked ? 'with balls' : 'without balls') + '. See you there soon.</p>'; }`
  );
let site: Site;
before(async () => {
  site = await Site.make([['Start', { 'index.html': shop, 'book.html': book }]]);
});
after(() => site.close());

const address = () => site.source.local(site.project.commits[0]!.sha);
/** The bar is closed to everybody else, so a test says that it is done as the bar would. */
const done = (at: Tab, yes = true) =>
  at.evaluate(
    d => (window as unknown as { lookbackSays: (s: object) => Promise<number> }).lookbackSays({ done: d }),
    yes
  );

test('what people do is written down as others would write it', async () => {
  const trail = await trace(address(), {
    visit: async at => {
      await at.getByRole('link', { name: 'Book' }).click();
      await at.getByLabel('Your name').pressSequentially('An');
      await at.getByLabel('Password').fill('geheim-123');
      await at.getByLabel('Your name').fill('Ana');
      await at.getByLabel('Size').press('l');
      await at.getByLabel('With balls').check();
      await at.locator('.x').click();
      await at.getByRole('button', { name: 'Next' }).click();
      await done(at);
    }
  });
  assert.deepEqual(trail?.last, {
    page: '/book.html',
    steps: ['Your name: Ana', 'Size: Large', 'With balls: yes', 'Next']
  });
  assert.deepEqual(trail.whole.steps[0], 'Book');
  assert.match(trail.text, /Thank you, Ana/);
  assert.deepEqual([trail.secret, trail.nameless], [true, true]);
  assert.ok(!JSON.stringify(trail).includes('geheim'));
});
test('of two things with one name, it is the one that was clicked', async () => {
  const trail = await trace(address(), {
    visit: async at => {
      await at.getByRole('button', { name: 'Add' }).first().click();
      await done(at);
    }
  });
  const other = await trace(address(), {
    visit: async at => {
      await at.getByRole('button', { name: 'Add' }).last().click();
      await done(at);
    }
  });
  assert.deepEqual([trail?.last.steps, other?.last.steps].flat().sort(), ['Add', 'Add #1'].sort());
});
test('nothing comes of it when they close the window', async () => {
  assert.equal(await trace(address(), { visit: at => at.close() }), null);
  assert.equal(await trace(address(), { visit: async at => void (await done(at, false)) }), null);
});
test('the way is gone once more, and people see where it leads', async () => {
  const { project, source, album } = site,
    parts = { project, source, album, studio: () => Camera.open('en-US') };
  const found = await new Tracer(parts, async at => {
    await at.getByRole('link', { name: 'Book' }).click();
    await at.getByLabel('Your name').fill('Ana');
    await at.getByLabel('Your name').press('Enter');
    await at.getByText('Thank you').waitFor();
    await done(at);
  }).take();
  assert.equal(found?.page, 'book.html > Your name: Ana > Enter');
  assert.deepEqual(found.told, ['Open /book.html', 'Write “Ana” in “Your name”', 'Press Enter']);
  assert.deepEqual([found.same, found.notes], [true, []]);
  const first = await new Tracer(parts, async at => {
    await at.getByRole('button', { name: 'Add' }).first().click();
    await done(at);
  }).take();
  assert.equal(first?.same, true, first?.page);
});
test('from the history, people add a screen by going there', async () => {
  const { project, source, album } = site,
    tracer = new Tracer({ project, source, album, studio: () => Camera.open('en-US') }, async at => {
      await at.getByRole('link', { name: 'Book' }).click();
      await at.getByLabel('Your name').fill('Ana');
      await at.getByLabel('Your name').press('Enter');
      await done(at);
    });
  const host = await serve(project, source, album, {
    tracer,
    studio: () => Camera.open(),
    home: 'http://localhost:4321/'
  });
  try {
    await site.visit(
      async at => {
        await at.locator('#extra summary').click();
        await at.locator('[data-act=trace]').click();
        await at.locator('#way').waitFor();
        if (process.env.SHOTS) await at.screenshot({ path: `${process.env.SHOTS}/trace.png` });
        assert.deepEqual(await at.locator('#wayl li').allInnerTexts(), [
          'Open /book.html',
          'Write “Ana” in “Your name”',
          'Press Enter'
        ]);
        assert.equal(await at.locator('#wayw').isVisible(), false);
        assert.equal(
          await at.locator('#wayg').getAttribute('href'),
          `http://localhost:4321/#settings=test%2Fapp&page=${encodeURIComponent('book.html > Your name: Ana > Enter')}`
        );
      },
      undefined,
      `http://localhost:${host.port}`
    );
  } finally {
    host.close();
  }
});
