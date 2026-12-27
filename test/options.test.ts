// What people write after the name of the command, and what they read when something is wrong with it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isMine } from '../src/github.ts';
import { options, Wrong } from '../src/options.ts';

const wrong = (...args: string[]) => {
  try {
    options(args);
  } catch (e) {
    if (e instanceof Wrong) return e.message;
    throw e;
  }
  return null;
};

test('people paste addresses of all kinds', () => {
  for (const address of [
    'you/app',
    'https://github.com/you/app',
    'github.com/you/app.git',
    'https://www.github.com/you/app/tree/main/src',
    'https://github.com/you/app?tab=readme-ov-file#start'
  ])
    assert.equal(options([address]).name, 'you/app', address);
  assert.equal(options([]).name, null);
  assert.match(wrong('app')!, /^"app" is not the name of a repository/);
});

test('a second name is not left out without a word', () => {
  assert.match(wrong('you/app', 'you/shop')!, /one project at a time.*you\/shop/);
});

test('help is help, however it is written', () => {
  for (const help of ['-h', '-help', '--help']) assert.equal(options([help]).values.help, true);
  assert.equal(options(['-version']).values.version, true);
  assert.match(wrong('--hepl')!, /--hepl.*See --help\.$/);
});

test('numbers, languages, files and addresses have to make sense', () => {
  assert.equal(wrong('you/app', '--max', '0'), '--max must be a number from 1 to 1000.');
  assert.equal(wrong('you/app', '--jobs', 'many'), '--jobs must be a number from 1 to 16.');
  assert.equal(wrong('you/app', '--pull', '0'), '--pull must be the number of a pull request, such as 12.');
  assert.equal(wrong('you/app', '--also', 'spanish please'), '--also must be a language, such as en-US.');
  assert.equal(wrong('you/app', '--film', 'x.mp4'), '--film must be a file that ends in .gif.');
  assert.equal(wrong('you/app', '--picture', 'x.jpg'), '--picture must be a file that ends in .webp or .png.');
  assert.match(wrong('you/app', '--record', 'example.com')!, /^--record must be the web address/);
  assert.match(wrong('--once')!, /^Say which project/);
  assert.equal(options(['you/app', '--max', '20', '--port', '0']).settings.max, 20);
});

test('a terminal that takes a way for a folder does not get in the way', () => {
  const { settings } = options(['you/app', '--page', 'C:/Program Files/Git/ > Start', '--page', 'about/']);
  assert.deepEqual(settings.pages, ['/ > Start', 'about/']);
});

test('nothing is written in the project of a stranger', () => {
  const app = (writable: boolean) => ({ repo: 'you/app', writable });
  assert.equal(isMine(app(true), {}), true);
  assert.equal(isMine(app(false), {}), false);
  // A workflow has the rights that its own project gave it, and none in any other.
  assert.equal(isMine(app(false), { GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'You/App' }), true);
  assert.equal(isMine(app(false), { GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'me/tool' }), false);
});
