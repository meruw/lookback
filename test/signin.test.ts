// Asking GitHub without the GitHub CLI. Git, its helper for passwords and GitHub are all made up here, so no real
// session is ever touched.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { ask, canSignIn, forget, outside, session, settle, signIn } from '../src/signin.ts';
import { explain } from '../src/trouble.ts';

const dir = mkdtempSync(join(tmpdir(), 'lb-')),
  kept = join(dir, 'kept').replaceAll('\\', '/'),
  asked = join(dir, 'asked').replaceAll('\\', '/'),
  before_ = { ...process.env };
let github: Server, log: { method: string; url: string; who: string; body: string }[], answer: [number, object];

/** A helper that knows somebody once they signed in, and only then. */
const helper = `!f() { cat > /dev/null; echo "$1 $GCM_INTERACTIVE" >> '${asked}'; case "$1" in get) if [ -f '${kept}' ] || [ "$GCM_INTERACTIVE" = always ]; then echo username=dana; echo password=made-up; fi;; store) touch '${kept}';; erase) rm -f '${kept}';; esac; }; f`;

before(async () => {
  github = createServer((q, r) => {
    let body = '';
    q.on('data', (d: Buffer) => (body += d.toString()));
    q.on('end', () => {
      log.push({ method: q.method!, url: q.url!, who: q.headers.authorization ?? '', body });
      r.writeHead(answer[0], { 'content-type': 'application/json' }).end(JSON.stringify(answer[1]));
    });
  });
  await new Promise<void>(done => {
    github.listen(0, '127.0.0.1', done);
  });
  outside.api = `http://127.0.0.1:${(github.address() as AddressInfo).port}`;
  outside.program = 'no-such-gh';
  Object.assign(process.env, {
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: join(dir, 'gitconfig')
  });
  for (const name of ['GH_TOKEN', 'GITHUB_TOKEN']) delete process.env[name];
  writeFileSync(join(dir, 'gitconfig'), `[credential]\n\thelper = ${JSON.stringify(helper)}\n`);
});
after(() => {
  github.close();
  github.closeAllConnections();
  for (const name of Object.keys(process.env)) if (!(name in before_)) delete process.env[name];
  Object.assign(process.env, before_);
  Object.assign(outside, { program: 'gh', api: 'https://api.github.com' });
  forget();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});
beforeEach(() => {
  forget();
  log = [];
  answer = [200, { login: 'dana' }];
  for (const file of [kept, asked]) rmSync(file, { force: true });
});
const helped = () => (existsSync(asked) ? readFileSync(asked, 'utf8').trim().split('\n') : []);

test('nobody is asked to sign in without wanting to', async () => {
  assert.equal(await settle(), null);
  assert.deepEqual(helped(), ['get never']);
  await assert.rejects(ask(['api', 'user']), e => {
    assert.match(explain(e, 'you/app'), /^Lookback needs the GitHub CLI/);
    return true;
  });
  assert.deepEqual(log, []);
});

test('somebody signs in once, and Git remembers it', async () => {
  await signIn();
  assert.deepEqual(
    helped().map(l => l.split(' ')[0]),
    ['get', 'store']
  );
  assert.equal(await settle(), 'git');
  assert.deepEqual(session(), []);
  forget();
  assert.equal(await settle(), 'git');
  assert.equal(await ask(['api', 'user']), '{"login":"dana"}');
  assert.equal(log.at(-1)!.who, 'Bearer made-up');
});

test('what GitHub does not accept is not kept', async () => {
  answer = [401, { message: 'Bad credentials' }];
  await assert.rejects(signIn(), /Bad credentials \(HTTP 401\)/);
  assert.equal(helped().at(-1)!.split(' ')[0], 'erase');
  assert.equal(existsSync(kept), false);
});

test('GitHub hears the same as from the GitHub CLI', async () => {
  writeFileSync(kept, '');
  await ask(['api', 'repos/you/app/pulls?state=open']);
  await ask(['api', '--allow-escape-sequences', 'repos/you/app/actions/jobs/1/logs']);
  await ask(['api', '--method', 'PATCH', 'repos/you/app/issues/1', '--input', '-'], '{"state":"closed"}');
  await ask(['api', 'graphql', '-f', 'query=query($a:String!){b}', '-f', 'a=x=y']);
  assert.deepEqual(
    log.map(({ method, url, body }) => [method, url, body]),
    [
      ['GET', '/repos/you/app/pulls?state=open', ''],
      ['GET', '/repos/you/app/actions/jobs/1/logs', ''],
      ['PATCH', '/repos/you/app/issues/1', '{"state":"closed"}'],
      ['POST', '/graphql', '{"query":"query($a:String!){b}","variables":{"a":"x=y"}}']
    ]
  );
});

test('and what goes wrong is said in the same words', async () => {
  writeFileSync(kept, '');
  const say = (e: unknown) => {
    said = explain(e, 'you/app');
    return true;
  };
  let said = '';
  answer = [404, { message: 'Not Found' }];
  await assert.rejects(ask(['api', 'repos/you/app']), say);
  assert.match(said, /^you\/app wasn’t found/);
  answer = [200, { data: null, errors: [{ message: 'Could not resolve to a Repository' }] }];
  await assert.rejects(ask(['api', 'graphql', '-f', 'query={a}']), /Could not resolve to a Repository/);
  const { api } = outside;
  outside.api = 'http://127.0.0.1:9';
  await assert.rejects(ask(['api', 'user']), say);
  assert.equal(said, 'GitHub can’t be reached. Check your connection.');
  outside.api = api;
});

test('only a helper that opens a window can sign people in', async () => {
  assert.equal(await canSignIn(), false);
  const file = join(dir, 'gitconfig'),
    was = readFileSync(file, 'utf8');
  for (const [name, can] of [
    ['manager', true],
    ['C:/Program\\\\ Files/Git/mingw64/bin/git-credential-manager.exe', true],
    ['osxkeychain', false]
  ] as const) {
    writeFileSync(file, `[credential]\n\thelper = "${name}"\n`);
    assert.equal(await canSignIn(), can, name);
  }
  writeFileSync(file, was);
});

test('with the GitHub CLI, Git is never asked for a password', async () => {
  process.env.GH_TOKEN = 'made-up';
  assert.equal(await settle(), 'gh');
  assert.ok(session().join(' ').includes('gh auth git-credential'));
  delete process.env.GH_TOKEN;
  assert.deepEqual(helped(), []);
});
