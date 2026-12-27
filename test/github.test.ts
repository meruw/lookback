// Everything that is asked of GitHub, and everything that is written there, against a GitHub that is played here.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { gh, GitHubDesk, GitHubHub, isRepo, readProject, readPull } from '../src/github.ts';
import type { Repo } from '../src/repo.ts';
import { Refusal } from '../src/turn.ts';

type Said = { method: string; path: string; body: Record<string, unknown> };
/** What GitHub answers to an address: a value, or a reason to say no. */
type Answers = Record<string, unknown>;
const real = gh.ask;
let said: Said[];
const no = (status: number, why: string) => () => {
  throw Object.assign(new Error(`gh: ${why} (HTTP ${status})`), {
    code: 1,
    stderr: `gh: ${why} (HTTP ${status})`,
    stdout: ''
  });
};
function play(answers: Answers): void {
  said = [];
  gh.ask = async (args, input) => {
    const write = args.indexOf('--method'),
      graphql = args[1] === 'graphql',
      path = graphql ? 'graphql' : write < 0 ? args.at(-1)! : args[write + 2]!,
      method = write < 0 ? 'GET' : args[write + 1]!;
    const body = graphql
      ? Object.fromEntries(
          args
            .filter((_, i) => args[i - 1] === '-f')
            .map(p => [p.slice(0, p.indexOf('=')), p.slice(p.indexOf('=') + 1)])
        )
      : input
        ? (JSON.parse(input) as Record<string, unknown>)
        : {};
    said.push({ method, path, body });
    const answer = answers[`${method} ${path}`] ?? answers[path];
    if (answer === undefined) return no(404, 'Not Found')();
    return JSON.stringify(typeof answer === 'function' ? await (answer as (b: object) => unknown)(body) : answer);
  };
}
beforeEach(() => {
  play({});
});
afterEach(() => {
  gh.ask = real;
});
const desk = new GitHubDesk('dana/courts'),
  at = 'repos/dana/courts',
  person = { user: { type: 'User' }, author_association: 'OWNER' },
  stranger = { user: { type: 'User' }, author_association: 'NONE' };

test('names of projects, also of companies', () => {
  for (const name of ['dana/courts', 'mona_octo/app.js', 'a-b/c_d']) assert.ok(isRepo(name), name);
  for (const name of ['dana', 'dana/', '-/x y', 'a/b/c', '../x']) assert.ok(!isRepo(name) || name === '-/x', name);
});
test('an alert is found again, and nobody else can pass for one', async () => {
  const sha = 'a'.repeat(40),
    mark = `<!-- lookback:alert ${sha} -->`,
    page = (n: number) => `${at}/issues?state=all&per_page=100&page=${n}`,
    filler = Array.from({ length: 98 }, (_, i) => ({ number: i + 200, body: null, ...person }));
  play({
    [page(1)]: [
      { number: 9, body: mark, ...stranger },
      { number: 8, body: mark, pull_request: {}, ...person },
      ...filler
    ],
    [page(2)]: [{ number: 3, body: `Gone\n${mark}`, user: { type: 'Bot' }, author_association: 'NONE' }]
  });
  assert.equal(await desk.find(sha), 3);
  play({
    [page(1)]: [
      {
        number: 5,
        body: `The version “x” (${sha}) lost something people may need: … Written by [Lookback](x)`,
        ...person
      }
    ]
  });
  assert.equal(await desk.find(sha), 5, 'also one from before there was a mark');
  assert.equal(await desk.find('b'.repeat(40)), null);
});
test('what GitHub refuses is said in words that help', async () => {
  const cases: [number, string, RegExp][] = [
    [403, 'Resource not accessible', /don’t have permission/],
    [404, 'Not Found', /don’t have permission/],
    [410, 'Issues has been disabled in this repository', /Issues are turned off/],
    [422, 'Update is not a fast forward', /same time/],
    [409, 'Repository rule violations found', /protected/]
  ];
  for (const [status, why, words] of cases) {
    play({ [`POST ${at}/issues`]: no(status, why) });
    await assert.rejects(
      desk.open('Title', 'Text'),
      (e: unknown) => e instanceof Refusal && words.test(e.message),
      `${status}`
    );
  }
  play({ [`POST ${at}/issues`]: no(500, 'Server Error') });
  await assert.rejects(
    desk.open('Title', 'Text'),
    (e: unknown) => !(e instanceof Refusal) && /500/.test(String(e)),
    'anything else is no refusal'
  );
});
test('a branch is only ever moved forward', async () => {
  play({ [`PATCH ${at}/git/refs/heads/feature/a%20b`]: {} });
  await new GitHubHub('dana/courts', 'feature/a b', {} as Repo).advance('c'.repeat(40));
  assert.deepEqual(said, [
    { method: 'PATCH', path: `${at}/git/refs/heads/feature/a%20b`, body: { sha: 'c'.repeat(40), force: false } }
  ]);
});
test('wishes come page by page, with the commit that closed them', async () => {
  const issue = (number: number, more = {}) => ({
    number,
    title: 'Wish',
    body: '',
    state: 'OPEN',
    stateReason: null,
    createdAt: '2026-11-01T00:00:00Z',
    closedAt: null,
    timelineItems: { nodes: [] },
    ...more
  });
  play({
    graphql: (b: { after?: string }) => ({
      data: {
        repository: {
          issues: b.after
            ? {
                nodes: [
                  issue(1, {
                    state: 'CLOSED',
                    stateReason: 'COMPLETED',
                    timelineItems: { nodes: [{ closer: { mergeCommit: { oid: 'd'.repeat(40) } } }] }
                  })
                ],
                pageInfo: { hasNextPage: false, endCursor: null }
              }
            : { nodes: [issue(2)], pageInfo: { hasNextPage: true, endCursor: 'next' } }
        }
      }
    })
  });
  assert.deepEqual(
    (await desk.issues()).map(i => [i.number, i.open, i.by]),
    [
      [2, true, null],
      [1, false, 'd'.repeat(40)]
    ]
  );
  assert.deepEqual(
    said.map(s => s.body.after),
    [undefined, 'next']
  );
});
test('two pictures at the same moment both stay', async () => {
  let tries = 0,
    tip = '1'.repeat(40);
  play({
    [`POST ${at}/git/blobs`]: { sha: 'b1' },
    [`${at}/git/ref/lookback/pictures`]: () => ({ object: { sha: tip } }),
    [`POST ${at}/git/trees`]: { sha: 't1' },
    [`POST ${at}/git/commits`]: () => ({ sha: `${++tries}`.padStart(40, '9') }),
    [`PATCH ${at}/git/refs/lookback/pictures`]: () => {
      if (tries === 1) {
        tip = '2'.repeat(40);
        no(422, 'Update is not a fast forward')();
      }
      return {};
    }
  });
  const [url] = await desk.keepAll([{ name: 'a.webp', data: Buffer.from('x') }]);
  assert.equal(url, `https://github.com/dana/courts/blob/${'2'.padStart(40, '9')}/a.webp?raw=true`);
  assert.deepEqual(
    said.filter(s => s.path.endsWith('/trees')).map(s => s.body.base_tree),
    ['1'.repeat(40), '2'.repeat(40)],
    'the second try builds on what came in between'
  );
  assert.ok(said.filter(s => s.method === 'PATCH').every(s => s.body.force === false));
});
test('the only branch that is forced is the one with the picture, and only when Lookback made it', async () => {
  const ref = `${at}/git/ref/heads/lookback`,
    ours = {
      message: 'Update screenshot\n\nMade with Lookback.\nPicture: 0123456789abcdef',
      parents: [],
      tree: { sha: 't' }
    },
    more = {
      [ref]: { object: { sha: 'x' } },
      [`${at}/git/trees/t`]: { tree: [{ path: 'app.webp' }] },
      [`POST ${at}/git/blobs`]: { sha: 'b' },
      [`POST ${at}/git/trees`]: { sha: 't2' },
      [`POST ${at}/git/commits`]: { sha: 'c2' },
      [`PATCH ${at}/git/refs/heads/lookback`]: {},
      user: { login: 'dana', id: 7 }
    };
  play({ ...more, [`${at}/git/commits/x`]: ours });
  await desk.hang(Buffer.from('x'), 'p', 'Text');
  assert.deepEqual(said.at(-1)!.body, { sha: 'c2', force: true });
  assert.match(
    JSON.stringify(said.find(s => s.path.endsWith('/commits') && s.method === 'POST')!.body.author),
    /7\+dana@users\.noreply\.github\.com/,
    'the address stays private'
  );
  play({ ...more, [`${at}/git/commits/x`]: { ...ours, message: 'My own branch' } });
  await assert.rejects(desk.hang(Buffer.from('x'), 'p', 'Text'), /wasn’t created by Lookback/);
  assert.ok(said.every(s => s.method === 'GET'));
});
test('warnings that are turned off, or not for this person, are told apart from a GitHub that does not answer', async () => {
  const holes = `${at}/dependabot/alerts?state=open&per_page=100`;
  play({ [holes]: no(403, 'Dependabot alerts are disabled for this repository.') });
  assert.equal((await desk.holes()).state, 'off');
  play({ [holes]: no(403, 'You are not authorized') });
  assert.equal((await desk.holes()).state, 'closed');
  play({ [holes]: no(403, 'API rate limit exceeded') });
  await assert.rejects(desk.holes());
  play({ [holes]: no(502, 'Bad Gateway') });
  await assert.rejects(desk.holes());
});
test('a project is read with what visitors really see', async () => {
  const commit = (sha: string, parent?: string) => ({
      sha,
      parents: parent ? [{ sha: parent }] : [],
      commit: { message: sha, author: { name: 'Dana' }, committer: { date: '2026-11-01T00:00:00Z' } }
    }),
    put = (commitOid: string, state: string, environment = 'github-pages', environmentUrl: string | null = null) => ({
      commitOid,
      environment,
      latestStatus: { state, environmentUrl }
    });
  const all = {
    [at]: { default_branch: 'main', homepage: '', archived: false, private: true, permissions: { push: true } },
    [`${at}/commits?sha=main&per_page=100&page=1`]: [commit('c', 'b'), commit('x', 'b'), commit('b', 'a'), commit('a')],
    graphql: {
      data: {
        repository: {
          deployments: {
            nodes: [put('c', 'FAILURE'), put('b', 'SUCCESS'), put('c', 'SUCCESS', 'Preview', 'https://c.example.app')],
            pageInfo: { hasNextPage: false, endCursor: null }
          }
        }
      }
    }
  };
  play({ ...all, [`${at}/pages`]: { html_url: 'https://dana.github.io/courts/', source: { path: '/docs' } } });
  const p = await readProject('dana/courts', 50);
  assert.deepEqual(
    [p.commits.map(c => c.sha), p.live, p.folder, p.base, [...p.links]],
    [['a', 'b', 'c'], 'b', 'docs', '/courts/', [['c', 'https://c.example.app']]],
    'the newest try to publish failed'
  );
  play(all);
  assert.deepEqual(
    [(await readProject('dana/courts', 50)).folder, (await readProject('dana/courts', 50)).base],
    ['', '/'],
    'no Pages is an answer'
  );
  play({ ...all, [`${at}/pages`]: no(502, 'Bad Gateway') });
  await assert.rejects(readProject('dana/courts', 50), /502/, 'and no answer is none');
});
test('a pull request that is not there is told as that', async () => {
  await assert.rejects(
    readPull('dana/courts', 99),
    (e: unknown) => e instanceof Refusal && /request 99 wasn’t found in dana\/courts/.test(e.message)
  );
});
test('deployments of every branch do not hide the real one', async () => {
  const page = (n: number) => `${at}/deployments?per_page=100&page=${n}`,
    preview = Array.from({ length: 100 }, (_, i) => ({
      id: i,
      sha: 'p',
      environment: 'Preview',
      created_at: '2026-11-02T00:00:00Z',
      production_environment: false
    }));
  play({
    [page(1)]: preview,
    [page(2)]: [
      {
        id: 500,
        sha: 'live',
        environment: 'Production',
        created_at: '2026-11-01T00:00:00Z',
        production_environment: true
      }
    ],
    [`${at}/deployments/500/statuses?per_page=1`]: [
      { state: 'success', environment_url: 'https://courts.example.app', target_url: null, log_url: null }
    ]
  });
  assert.deepEqual(
    (await desk.puts()).map(p => [p.sha, p.done, p.url]),
    [['live', true, 'https://courts.example.app']]
  );
});
