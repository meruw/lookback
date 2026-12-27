// What people read when something is missing on their computer, asked to the real program.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';
import { explain } from '../src/trouble.ts';

const main = fileURLToPath(new URL('../src/main.ts', import.meta.url)),
  dir = mkdtempSync(join(tmpdir(), 'lb-'));
after(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});
const ask = (args: string[], env: NodeJS.ProcessEnv = {}) =>
  new Promise<{ code: number | null; text: string }>(done => {
    const child = spawn(process.execPath, [main, ...args], { env: { ...process.env, ...env } });
    let text = '';
    for (const s of [child.stdout, child.stderr])
      s.on('data', (b: Buffer) => {
        text += b.toString();
      });
    child.on('close', code => {
      done({ code, text: text.trim() });
    });
  });

test('help and version answer without doing anything', async () => {
  const [help, version, nothing] = await Promise.all([ask(['--help']), ask(['--version']), ask(['--once'])]);
  assert.equal(help.code, 0);
  assert.match(help.text, /--share <folder>/);
  assert.equal(version.code, 0);
  assert.match(version.text, /^\d+\.\d+\.\d+$/);
  assert.equal(nothing.code, 1);
  assert.match(nothing.text, /^Say which project, such as owner\/repo/);
});
test('without a project it offers a page to choose one, and waits', async () => {
  const child = spawn(process.execPath, [main, '--port', '0'], { env: { ...process.env, LOOKBACK_CACHE: dir } });
  try {
    const text = await new Promise<string>((done, fail) => {
      let all = '';
      child.stdout.on('data', (b: Buffer) => {
        all += b.toString();
        if (all.includes('Ctrl+C')) done(all);
      });
      child.on('close', () => {
        fail(new Error(`It ended: ${all}`));
      });
    });
    const address = /http:\/\/localhost:\S+/.exec(text)![0],
      enter = await fetch(address, { redirect: 'manual' }),
      page = await fetch(new URL('/', address), {
        headers: { cookie: enter.headers.get('set-cookie')!.split(';')[0]! }
      });
    assert.equal(page.status, 200);
    assert.match(await page.text(), /See what your app looked like/);
  } finally {
    child.removeAllListeners('close');
    child.kill();
  }
});
test('mistakes in the command are explained in one line', async () => {
  const full = join(dir, 'full');
  mkdirSync(full);
  writeFileSync(join(full, 'mine.txt'), 'mine');
  const said = await Promise.all(
    [['shop'], ['a/b', '--max', 'many'], ['a/b', '--colour'], ['a/b', '--lang', '??'], ['a/b', '--share', full]].map(
      a => ask(a)
    )
  );
  assert.deepEqual(
    said.map(s => s.code),
    [1, 1, 1, 1, 1]
  );
  for (const [i, why] of [
    /not the name of a repository/,
    /--max must be a number/,
    /--colour/,
    /--lang must be/,
    /other things/
  ].entries()) {
    assert.match(said[i]!.text, why);
    assert.equal(said[i]!.text.split('\n').length, 1);
  }
});
test('missing tools are named', async () => {
  const none = await ask(['a/b'], { PATH: dir, Path: dir });
  assert.equal(none.code, 1);
  assert.match(none.text, /^Lookback needs (the GitHub CLI|Git)\. Get it at https:/);
});
test('answers of GitHub become advice', () => {
  const say = (message: string) => explain(new Error(message), 'you/app');
  assert.match(
    say('Command failed: gh api repos/you/app\nTo get started with GitHub CLI, please run:  gh auth login'),
    /not signed in/
  );
  assert.match(say('Command failed: gh api repos/you/app\ngh: Not Found (HTTP 404)'), /does not show you\/app to you/);
  assert.match(say('gh: API rate limit exceeded for 1.2.3.4 (HTTP 403)'), /wait/);
  assert.match(say('gh: Git Repository is empty. (HTTP 409)'), /no commits yet/);
  assert.match(say('Something nobody expected'), /^Something went wrong: Something nobody expected\n.*issues/);
});
test('what GitHub is asked can be read by it', () => {
  // The other tests play GitHub, so none of them would notice.
  const text = readFileSync(new URL('../src/github.ts', import.meta.url), 'utf8'),
    queries = [...text.matchAll(/(['`])(query[({][^'`]*)\1/g)].map(m => m[2]!);
  assert.equal(queries.length, 3);
  for (const q of queries) {
    let deep = 0;
    const places: Record<string, number[]> = { nodes: [], pageInfo: [] };
    for (const [part] of q.matchAll(/[{}]|\b(?:nodes|pageInfo)\b/g)) {
      if (part === '{') deep++;
      else if (part === '}') {
        deep--;
        assert.ok(deep >= 0, q);
      } else places[part]!.push(deep);
    }
    assert.equal(deep, 0, q);
    // Where a list goes on is said next to the list.
    for (const at of places.pageInfo!) assert.ok(places.nodes!.includes(at) && at === Math.min(...places.nodes!), q);
  }
});
