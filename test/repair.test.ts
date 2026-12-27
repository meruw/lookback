// What goes wrong on real computers: half of a folder is cleared away, a connection breaks off, two apps live in
// one project, and folders of other people look like ours.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { Answers, safeBody, safeUrl, without } from '../src/answers.ts';
import { BuildError, Builder } from '../src/build.ts';
import { Repo } from '../src/repo.ts';
import { checkFolder } from '../src/share.ts';

const dir = mkdtempSync(join(tmpdir(), 'lb-')),
  work = join(dir, 'work');
const git = (...args: string[]) =>
  execFileSync(
    'git',
    [
      '-C',
      work,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'core.autocrlf=false',
      ...args
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  ).trim();
const put = (files: Record<string, string>) => {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(work, name, '..'), { recursive: true });
    writeFileSync(join(work, name), text);
  }
  git('add', '--all');
  git('commit', '--quiet', '--message', 'Change');
  return git('rev-parse', 'HEAD');
};
before(() => {
  execFileSync('git', ['init', '--quiet', '--initial-branch=main', work]);
  put({ 'a.txt': 'a' });
});
after(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

test('a branch may become a folder of branches', async () => {
  git('branch', 'feature');
  const copy = join(dir, 'copy.git'),
    repo = await Repo.open(work, copy);
  assert.equal((await repo.git('branch', '--list', 'feature')).stdout.trim(), 'feature');
  git('branch', '-D', 'feature');
  git('branch', 'feature/login');
  assert.equal(
    (await (await Repo.open(work, copy)).git('for-each-ref', '--format=%(refname:short)', 'refs/heads')).stdout.trim(),
    'feature/login\nmain'
  );
});
test('a copy that is no longer whole is made again, and one that was never finished is not taken for one', async () => {
  const copy = join(dir, 'half.git');
  await Repo.open(work, copy);
  rmSync(join(copy, 'objects'), { recursive: true, force: true });
  rmSync(join(copy, 'HEAD'));
  assert.equal((await (await Repo.open(work, copy)).git('rev-parse', 'main')).stdout.trim(), git('rev-parse', 'main'));
  await assert.rejects(Repo.open(join(dir, 'nowhere'), join(dir, 'never.git')));
  assert.deepEqual(
    readdirSync(dir).filter(n => n.startsWith('never')),
    []
  );
});
test('without a connection, a good copy is not thrown away', async () => {
  const copy = join(dir, 'kept.git');
  await Repo.open(work, copy);
  execFileSync('git', ['-C', copy, 'config', 'remote.origin.url', 'https://127.0.0.1:9/x.git']);
  await assert.rejects(Repo.open(work, copy));
  assert.ok(existsSync(join(copy, 'HEAD')));
});
test('two apps of one project have builds of their own', () => {
  const repo = {} as Repo,
    [web, admin, plain] = ['apps/web', 'apps/admin', ''].map(folder =>
      new Builder(repo, dir, undefined, folder).site('abc')
    );
  assert.equal(new Set([web, admin, plain]).size, 3);
  assert.equal(plain, join(dir, 'sites', 'abc'));
});
test('a build that failed for a passing reason is tried again', async () => {
  const code = (why: string) => ({
      'app/package.json': JSON.stringify({ scripts: { build: `node -e "console.error('${why}');process.exit(1)"` } }),
      'app/index.html': '<h1>x</h1>'
    }),
    app = { kind: 'other' as const, folder: 'app', root: 'app', lock: null };
  const passing = put(code('Error: getaddrinfo ENOTFOUND fonts.example.com')),
    lasting = put(code('Error: Cannot find name courts')),
    repo = await Repo.open(work, join(dir, 'build.git')),
    builder = new Builder(repo, join(dir, 'builds'));
  for (const [sha, kept] of [
    [passing, false],
    [lasting, true]
  ] as const) {
    await assert.rejects(builder.build(sha, app, 0), BuildError);
    assert.equal(existsSync(`${builder.site(sha)}.txt`), kept);
  }
  await builder.tidy();
  assert.deepEqual(
    readdirSync(join(dir, 'builds')).filter(n => /^w\d/.test(n)),
    [],
    'nothing large stays'
  );
});
test('a folder of somebody else is never written over, whatever its files are called', async () => {
  const mine = join(dir, 'mine');
  mkdirSync(join(mine, 'pictures'), { recursive: true });
  writeFileSync(join(mine, 'history.js'), 'console.log("my own")');
  writeFileSync(join(mine, 'pictures', 'holiday.jpg'), 'x');
  await assert.rejects(checkFolder(mine), /other things/);
  writeFileSync(join(mine, 'history.js'), 'window.LOOKBACK = {};');
  await checkFolder(mine);
});
test('no password is written down, however it is sent', () => {
  assert.equal(
    safeBody('{"email":"dana@example.com","password":"hunter2!","pin":1234}'),
    '{"email":"dana@example.com","password":"removed-by-lookback","pin":0}'
  );
  assert.equal(
    safeBody('username=dana&password=correct+horse+battery&page=2'),
    'username=dana&password=removed-by-lookback&page=2'
  );
  assert.match(
    safeBody(
      '--x\r\nContent-Disposition: form-data; name="password"\r\n\r\nriver 7\r\n--x\r\nContent-Disposition: form-data; name="city"\r\n\r\nPorto\r\n--x--'
    ),
    /name="password"\r\n\r\nremoved-by-lookback\r\n[\s\S]*Porto/
  );
  assert.equal(
    safeUrl('https://a.b/me?access_token=9944b09199c6&page=2#top'),
    'https://a.b/me?access_token=removed-by-lookback&page=2#top'
  );
  assert.equal(
    safeUrl('https://a.b/list?sort=name&key=price'),
    'https://a.b/list?sort=name&key=price',
    'a short word is no key'
  );
  assert.equal(
    without(['correct horse'], 'a correct horse, "correct%20horse" and correct+horse'),
    'a removed-by-lookback, "removed-by-lookback" and removed-by-lookback'
  );
});
test('an older recording is cleaned when it is read, and still gives the same answers', async () => {
  const file = join(dir, 'old.json'),
    answer = (url: string, body: string) => ({
      method: 'POST',
      url,
      body,
      status: 200,
      type: 'application/json',
      base64: Buffer.from('{"token":"9944b09199c62bcf"}').toString('base64')
    });
  writeFileSync(
    file,
    JSON.stringify({
      address: 'https://a.b/',
      date: '2026-11-01T00:00:00Z',
      last: '/',
      answers: [
        answer('https://a.b/login', '{"password":"hunter2!"}'),
        answer('https://a.b/login', '{"password":"","guest":true}')
      ],
      local: { token: '9944b09199c62bcf', theme: 'dark' },
      session: {},
      cookies: {}
    })
  );
  const book = (await Answers.read(file))!,
    text = readFileSync(file, 'utf8');
  for (const secret of ['hunter2', '9944b09199c62bcf', Buffer.from('9944b09199c62bcf').toString('base64').slice(0, 12)])
    assert.ok(!text.includes(secret), secret);
  assert.match(text, /"theme":"dark"/);
  assert.equal(
    book.find('POST', 'http://localhost/login', '{"password":"hunter2!"}', 'http://localhost')!.body,
    '{"password":"removed-by-lookback"}'
  );
  assert.ok(book.knows('https://fonts.example/a.woff2') && !book.knows('https://evil.example/?data'));
});
