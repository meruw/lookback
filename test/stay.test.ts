// What must stay, without a browser: pages as Lookback writes them down, commit by commit. Every case here is
// one where a green sign, or a red one, would be wrong.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Item, Page } from '../src/diff.ts';
import { Promises, sentence } from '../src/promises.ts';
import type { Origin, Step } from '../src/timeline.ts';

type Thing = [name: string, y?: number, kind?: Item['kind']];
const page = (...things: Thing[]): Page =>
  ({
    fold: 800,
    width: 1280,
    height: 3000,
    items: things.map(([name, y = 100, kind = 'button'], i): Item => ({
      kind,
      name,
      box: [40 + i * 160, y, 120, 40],
      size: 16,
      color: '',
      back: '',
      key: '',
      covered: false
    }))
  }) as unknown as Page;
const sha = (n: number) => String(n).padStart(40, '0'),
  from = (n: number): Origin => ({
    sha: sha(n),
    date: new Date(Date.UTC(2026, 10, 1 + n)).toISOString(),
    title: `Commit ${n}`
  });
/** `trails` has the pages of every kind of screen, one for each commit. A null is a commit without that page, and
 * a word is one that nobody could see. */
function place(
  promise: object,
  trails: Record<string, (Page | null | 'dark')[]>,
  {
    at = 0,
    draft = {},
    versions
  }: { at?: number; draft?: Record<string, Page | null | undefined>; versions?: number[] } = {}
) {
  const views = Object.keys(trails).map(k => {
      const [name = '', screen = ''] = k.split(', ');
      return { name, screen };
    }),
    all = Object.values(trails),
    kept: string[] = [
      JSON.stringify({
        kind: 'button',
        name: 'Book',
        page: 'Home',
        screens: ['computer'],
        top: [],
        words: false,
        ...promise
      })
    ];
  const steps = all.map(list =>
      list.map((p, i): Step => ({
        version: versions?.[i] ?? i,
        from: from(i),
        page: p === 'dark' ? null : p,
        ...(p === 'dark' && { dark: true })
      }))
    ),
    names = Object.keys(trails);
  const album = {
    timeline: { views, versions: all[0]!.map((_, i) => ({ sha: sha(i) })) },
    trail: (v: number) => steps[v]!,
    drafted: (_: string, v: number) => draft[names[v]!],
    page: (s: string, v: number) => steps[v]!.find(x => x.from.sha === s)?.page ?? null,
    itemAt: (s: string, v: number, box: number[]) =>
      steps[v]!.find(x => x.from.sha === s)?.page?.items.find(i => i.box.every((n, k) => n === box[k])) ?? null
  };
  return {
    kept,
    promises: new Promises({
      project: { commits: all[0]!.map((_, i) => ({ sha: sha(i) })) } as never,
      album: album as never,
      desk: {
        mark: async (_, text) => {
          kept.push(text);
        },
        unmark: async () => {
          kept.shift();
        }
      },
      repo: {
        fetch: async () => {},
        git: async () => ({ stdout: kept.map((k, i) => [`id${i}`, sha(at), 'Dana', '', k].join('\0')).join('\n') })
      } as never
    })
  };
}
const HOME = 'Home, computer',
  PHONE = 'Home, phone',
  sign = async (p: Promises) => {
    const vows = await p.foresee('x');
    return { does: vows.map(v => v.does), ...sentence({ state: 'ready', broken: null, vows }) };
  };

test('something that is only too far down today can still be lost', async () => {
  const { promises } = place(
    { top: ['computer'] },
    { [HOME]: [page(['Book']), page(['Book', 1200])] },
    { draft: { [HOME]: page(['Other']) } }
  );
  assert.deepEqual(await sign(promises), {
    does: ['breaks'],
    state: 'failure',
    text: 'Button “Book” on Home, without scrolling: it would be gone'
  });
  const same = place(
    { top: ['computer'] },
    { [HOME]: [page(['Book']), page(['Book', 1200])] },
    { draft: { [HOME]: page(['Book', 1300]) } }
  );
  assert.deepEqual(await sign(same.promises), {
    does: ['still'],
    state: 'success',
    text: 'One thing was not right before either'
  });
});
test('a page that does not open with it, or that nobody followed, is no good news', async () => {
  const dark = place({}, { [HOME]: [page(['Book'])] }, { draft: { [HOME]: undefined } });
  assert.deepEqual(await sign(dark.promises), {
    does: ['breaks'],
    state: 'failure',
    text: 'Button “Book” on Home: its page cannot be shown'
  });
  const elsewhere = place({ page: '/about' }, { [HOME]: [page(['Book'])] }, { draft: { [HOME]: page() } });
  assert.deepEqual(await sign(elsewhere.promises), {
    does: ['unsure'],
    state: 'success',
    text: 'One thing could not be checked here'
  });
  const half = place(
    { screens: ['computer', 'phone'] },
    { [HOME]: [page(['Book'])] },
    { draft: { [HOME]: page(['Book']) } }
  );
  assert.deepEqual((await sign(half.promises)).does, ['unsure']);
  assert.equal((await half.promises.list())[0]!.state, 'unsure');
});
test('a thing like it is not it', async () => {
  const both = page(['Book court 1'], ['Book court 2']),
    { promises } = place({ name: 'Book court 1' }, { [HOME]: [both] }, { draft: { [HOME]: page(['Book court 2']) } });
  assert.equal((await sign(promises)).text, 'Button “Book court 1” on Home: it would be gone');
  const later = place(
    { name: 'Book court 1' },
    { [HOME]: [both, page(['Book court 2']), page(['Book court 2'], ['Help'])] }
  );
  assert.deepEqual(
    (await later.promises.list()).map(p => [p.state, p.since?.title]),
    [['broken', 'Commit 1']]
  );
});
test('new words are told, and those that mean something else are not it', async () => {
  const words = place({ name: 'Sign in' }, { [HOME]: [page(['Sign in'])] }, { draft: { [HOME]: page(['Sign out']) } });
  assert.deepEqual(await sign(words.promises), {
    does: ['keeps'],
    state: 'success',
    text: 'What must stay is still there. One says “Sign out” now'
  });
  const other = place({}, { [HOME]: [page(['Book']), page(['Delete all'])] });
  assert.deepEqual(
    (await other.promises.list()).map(p => [p.state, p.why]),
    [['broken', '“Delete all” took its place']]
  );
});
test('the commit that did it is named, also when it made no version', async () => {
  const { promises } = place(
    { top: ['computer'] },
    { [HOME]: [page(['Book']), page(['Book', 1200]), page(['Book', 1200], ['More'])] },
    { versions: [0, 0, 1] }
  );
  assert.deepEqual(
    (await promises.list()).map(p => [p.state, p.since!.title, p.version, p.why]),
    [['broken', 'Commit 1', 0, 'people have to scroll down to it']]
  );
});
test('what was lost for a while was not always there', async () => {
  const { promises } = place(
    {},
    { [HOME]: [page(['Book']), page(), 'dark', page(['Book']), page(['Book'], ['More'])] }
  );
  assert.deepEqual(
    (await promises.list()).map(p => [p.state, p.back?.title, p.from?.title]),
    [['kept', 'Commit 3', 'Commit 0']]
  );
  const page2 = place({}, { [HOME]: [page(['Book']), null, page(['Book'])] });
  assert.deepEqual(
    (await page2.promises.list()).map(p => [p.state, p.back?.title]),
    [['kept', 'Commit 2']]
  );
});
test('good news on one screen are no news of the other', async () => {
  // It was lost on phones so long ago that nobody can see it any more.
  const { promises } = place(
    { screens: ['computer', 'phone'] },
    { [HOME]: [page(['Book'])], [PHONE]: [page(['Help'])] }
  );
  assert.equal((await promises.list())[0]!.state, 'unsure');
});
test('nobody promises what is not so', async () => {
  const long = `${'All of the courts are open. '.repeat(14)}`.slice(0, 300),
    { promises, kept } = place(
      { name: 'Other' },
      { [HOME]: [page(['Book'], [long, 300, 'text'])], [PHONE]: [page(['Book', 1500], [long, 300, 'text'])] }
    ),
    box = (n: number) => page(['Book'], [long, 300, 'text']).items[n]!.box;
  const made = await promises.make({ sha: sha(0), view: 0, box: box(0), top: true, words: false });
  assert.deepEqual([made.screens, made.top], [['computer', 'phone'], ['computer']]);
  await promises.make({ sha: sha(0), view: 0, box: box(1), top: false, words: true });
  assert.deepEqual(
    (await promises.list()).filter(p => p.name !== 'Other').map(p => [p.text.slice(0, 20), p.state]),
    [
      ['Button “Book” on Hom', 'kept'],
      ['Text “All of the cou', 'kept']
    ]
  );
  assert.match((await promises.list()).find(p => p.name === 'Book')!.text, /without scrolling on a computer$/);
  await promises.make({ sha: sha(0), view: 0, box: box(0), top: false, words: true, instead: 'id1' });
  assert.equal(kept.length, 3);
});
test('there is a sign for every pull request', () => {
  const plain = { state: 'ready', broken: null, vows: [] };
  assert.deepEqual(sentence(plain), { state: 'success', text: 'Nobody said yet what must stay' });
  assert.deepEqual(
    sentence({
      ...plain,
      vows: [
        { text: '', does: 'keeps', why: null },
        { text: '', does: 'keeps', why: null },
        { text: '', does: 'unsure', why: '' },
        { text: '', does: 'still', why: '' }
      ]
    }).text,
    '2 things are still there. One thing was not right before either. One thing could not be checked here'
  );
});
