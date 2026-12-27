import assert from 'node:assert/strict';
import { test } from 'node:test';
import { comparePages, likeness, type Item, type Page } from '../src/diff.ts';

const item = (kind: Item['kind'], name: string, more: Partial<Item> = {}): Item => ({
  kind,
  name,
  box: [0, 0, 100, 40],
  size: 16,
  color: 'rgb(0, 0, 0)',
  back: '',
  key: '',
  covered: false,
  ...more
});
const page = (items: Item[], more: Partial<Page> = {}): Page => ({
  items,
  back: 'rgb(255, 255, 255)',
  font: 'arial',
  width: 1280,
  height: 800,
  fold: 800,
  tall: 800,
  errors: 0,
  missing: 0,
  problems: [],
  ...more
});
const say = (a: Page, b: Page) => comparePages(a, b).map(c => `${c.type}: ${c.text}`);

test('the same page has no changes', () => {
  const p = page([item('button', 'Book'), item('text', 'Hello there')]);
  assert.deepEqual(say(p, structuredClone(p)), []);
});

test('a missing button comes first and is loud', () => {
  const changes = comparePages(
    page([item('link', 'Rules', { box: [0, 0, 60, 20] }), item('button', 'Book', { box: [0, 400, 200, 40] })]),
    page([])
  );
  assert.equal(changes[0]!.text, 'Button “Book”');
  assert.equal(changes[0]!.loud, true);
  assert.equal(changes[1]!.loud, false);
});

test('a reworded button is one change, not one gone and one new', () => {
  assert.deepEqual(say(page([item('button', 'Book it')]), page([item('button', 'Reserve now')])), [
    'changed: Button “Book it” now says “Reserve now”'
  ]);
});

test('things without a name are called by their place', () => {
  const picture = (box: Item['box']) => item('picture', '', { box });
  assert.deepEqual(
    say(page([]), page([picture([440, 280, 400, 240]), picture([900, 40, 200, 100]), picture([0, 900, 300, 200])])),
    ['new: Picture in the middle', 'new: Picture at the top right', 'new: Picture further down']
  );
});

test('a button that got longer words in the same place is not lost', () => {
  assert.deepEqual(
    say(
      page([item('button', 'Pay', { box: [40, 100, 60, 40] })]),
      page([item('button', 'Go to the checkout', { box: [40, 100, 190, 40] })])
    ),
    ['changed: Button “Pay” now says “Go to the checkout”']
  );
});

test('moving something is not a change', () => {
  assert.deepEqual(
    say(page([item('button', 'Book')]), page([item('button', 'Book', { box: [600, 500, 100, 40] })])),
    []
  );
});

test('losing the first screen is reported, and so is its return', () => {
  const at = (y: number) =>
    page(['One', 'Two', 'Three', 'Four'].map((n, i) => item('heading', n, { box: [0, y + i * 60, 300, 40] })));
  assert.deepEqual(
    comparePages(at(100), at(1500)).map(c => [c.text, c.loud]),
    [['Most of the first screen moved out of view', true]]
  );
  assert.deepEqual(say(at(1500), at(100)), ['changed: Most of the first screen came into view']);
  assert.deepEqual(say(at(100), at(260)), []);
});

test('a covered button is reported', () => {
  const [c] = comparePages(page([item('button', 'Book')]), page([item('button', 'Book', { covered: true })]));
  assert.equal(c!.text, 'Button “Book” is covered by something else');
  assert.equal(c!.loud, true);
});

test('picture descriptions and tiny color shifts are ignored', () => {
  assert.deepEqual(
    say(
      page([item('picture', 'A cat')], { back: 'rgb(255, 255, 255)' }),
      page([item('picture', 'Un gato')], { back: 'rgb(253, 254, 255)' })
    ),
    []
  );
});

test('a long reworded text is quoted where it changed', () => {
  const start = 'The club opens every day of the week from early in the morning until';
  assert.deepEqual(say(page([item('text', `${start} ten at night.`)]), page([item('text', `${start} midnight.`)])), [
    'changed: Text now reads “…morning until midnight.”'
  ]);
});

test('many of a kind are summed up', () => {
  const links = ['One', 'Two', 'Three', 'Four', 'Five'].map((n, i) => item('link', n, { box: [i * 200, 0, 60, 20] }));
  assert.deepEqual(say(page([]), page(links)), ['new: 5 links: “One”, “Two” and 3 more']);
});

test('likeness goes from 0 to 1', () => {
  assert.equal(likeness('same', 'same'), 1);
  assert.equal(likeness('abc', 'xyz'), 0);
  assert.equal(likeness('', ''), 1);
  assert.ok(likeness('Book a court', 'Book the court') > 0.6);
});
