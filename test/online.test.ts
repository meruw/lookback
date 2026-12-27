// What visitors see: an app that is published somewhere, some versions behind, and a workflow that
// failed. The website is a real one on this computer, and GitHub is played by a few lines.
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { Camera } from '../src/capture.ts';
import { Lookout, publisher, said, type Put, type Run } from '../src/online.ts';
import { Refusal, Restorer, type Hub } from '../src/restore.ts';
import { Site } from './site.ts';

const page = (buttons: string, more = '') =>
  `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Shop</title><style>body{font:18px Arial;margin:40px}</style><h1>Bread</h1>${buttons}${more}`;
const versions = [
  page('<button>Buy</button>'),
  page('<button>Buy rye</button>'),
  page('<button>Buy rye</button>', '<p>Open until six.</p>')
];
let site: Site,
  web: Server,
  lookout: Lookout,
  puts: Put[],
  runs: Run[],
  again: number[],
  online = versions[1]!,
  address: string,
  fetched = 0;
const run = (id: number, version: number, state: Run['state'], more: Partial<Run> = {}): Run => ({
  id,
  workflow: 7,
  name: 'Ship it',
  path: '.github/workflows/deploy.yml',
  sha: site.project.commits[version]!.sha,
  date: `2026-11-0${version + 1}T13:00:00Z`,
  url: `https://github.com/test/app/actions/runs/${id}`,
  state,
  ...more
});

before(async () => {
  web = createServer((q, r) => {
    if (q.url === '/data') fetched++;
    r.writeHead(200, { 'content-type': 'text/html' }).end(online);
  });
  await new Promise<void>(done => {
    web.listen(0, '127.0.0.1', done);
  });
  address = `http://127.0.0.1:${(web.address() as AddressInfo).port}/`;
  site = await Site.make(
    [
      ['Start', { 'index.html': versions[0]! }],
      ['Sell rye', { 'index.html': versions[1]! }],
      ['Say when', { 'index.html': versions[2]! }]
    ],
    {
      extras: site => {
        lookout = new Lookout({
          project: site.project,
          album: site.album,
          studio: () => Camera.open(),
          file: join(site.dir, 'address.txt'),
          desk: {
            puts: async () => puts,
            runs: async () => runs,
            trouble: async () => ({
              step: 'Build',
              said: '2026-11-03T13:00:01.1Z ##[group]Run npm run build\n2026-11-03T13:00:02.1Z Error: Could not resolve "./bread" from "/home/runner/work/app/app/src/main.js"\n2026-11-03T13:00:03.1Z ##[error]Process completed with exit code 1.\n'
            }),
            again: async id => {
              again.push(id);
            }
          }
        });
        return { lookout, restorer: new Restorer(site.project, site.repo, {} as Hub) };
      }
    }
  );
});
beforeEach(() => {
  again = [];
  online = versions[1]!;
  puts = [
    {
      sha: site.project.commits[1]!.sha,
      date: '2026-11-02T13:01:00Z',
      done: true,
      url: address,
      run: 11,
      place: 'Production'
    }
  ];
  runs = [
    run(12, 2, 'failed'),
    run(13, 2, 'done', { workflow: 8, name: 'Tests', path: '.github/workflows/test.yml' }),
    run(11, 1, 'done')
  ];
});
after(async () => {
  await site?.close();
  web?.close();
  web?.closeAllConnections();
});

test('it says which version is online, and why the last try failed', async () => {
  await lookout.look();
  const { live, last, seen, url } = lookout.now;
  assert.equal(lookout.problem, null);
  assert.deepEqual([url, live?.version, live?.behind], [address, 1, 1]);
  assert.deepEqual(
    [last?.state, last?.title, last?.step, last?.why],
    ['failed', 'Say when', 'Build', 'Error: Could not resolve "./bread" from "main.js"']
  );
  assert.deepEqual(
    seen.map(s => [s.state, s.changes.map(c => `${c.type}: ${c.text}`)]),
    [['differs', ['gone: Text “Open until six.”']]]
  );
  assert.ok(lookout.picture(0)!.length > 1000);
});
test('a workflow that only sounds like it is not the one that publishes', async () => {
  // The app is on a service that tells GitHub about it, and a package is released from the same project.
  const elsewhere = { ...puts[0]!, run: null };
  puts = [{ ...elsewhere, sha: site.project.commits[2]!.sha, date: '2026-11-03T13:00:00Z', done: false }, elsewhere];
  runs = [run(20, 2, 'done', { workflow: 9, name: 'Release Drafter', path: '.github/workflows/draft.yml' })];
  await lookout.look(false);
  assert.deepEqual([lookout.now.live?.behind, lookout.now.last?.state, lookout.now.last?.run], [1, 'failed', null]);
  puts = [{ ...elsewhere, sha: site.project.commits[2]!.sha, date: '2026-11-03T13:00:00Z' }];
  runs = [run(21, 2, 'failed', { workflow: 9, name: 'Release to npm', path: '.github/workflows/release.yml' })];
  await lookout.look(false);
  assert.deepEqual([lookout.now.live?.behind, lookout.now.last?.state], [0, 'done']);
  await assert.rejects(lookout.again(21), Refusal);
});
test('what is online is online, also when the same run failed at something else later', async () => {
  puts.unshift({ ...puts[0]!, sha: site.project.commits[2]!.sha, date: '2026-11-03T13:05:00Z', run: 12 });
  await lookout.look(false);
  assert.deepEqual([lookout.now.live?.behind, lookout.now.last?.state, lookout.now.last?.why], [0, 'done', null]);
});
test('the address in the About box counts more than the one of a deployment', async () => {
  puts = [
    { ...puts[0]!, url: 'https://app-abc123.hosting.test/' },
    { ...puts[0]!, place: 'github-pages', url: 'https://test.github.io/app/', date: '2026-11-09T00:00:00Z' }
  ];
  try {
    site.project.homepage = address;
    await lookout.look(false);
    assert.deepEqual([lookout.now.url, lookout.now.live?.version], [address, 1]);
  } finally {
    delete site.project.homepage;
  }
});
test('what is new online is looked at again without being asked', async () => {
  await lookout.look();
  const { visits } = lookout;
  await lookout.look(false);
  assert.equal(lookout.visits, visits);
  online = versions[2]!;
  puts.unshift({ ...puts[0]!, sha: site.project.commits[2]!.sha, date: '2026-11-03T14:00:00Z', run: 12 });
  await lookout.look(false);
  assert.deepEqual([lookout.visits, lookout.now.seen[0]?.state], [visits + 1, 'same']);
});
test('a page that shows a date is compared on the day of its picture', async () => {
  const text =
      '<!doctype html><title>Day</title><h1>Today</h1><p id="d"></p><script>d.textContent = new Date().toDateString()</script>',
    dated = await Site.make([
      ['Start', { 'index.html': text }],
      ['Say hello', { 'index.html': text.replace('Today', 'Hello') }]
    ]);
  try {
    const { project, album } = dated,
      first = project.commits[0]!,
      back = { sha: 'c'.repeat(40), message: 'Go back', author: 'Test', date: '2026-12-20T12:00:00Z' };
    project.commits.push(back);
    await album.add(back, first.sha);
    assert.equal(album.day, first.date);
    online = text;
    const eye = new Lookout({
      project: { ...project, homepage: address },
      album,
      studio: () => Camera.open(),
      desk: { puts: async () => [], runs: async () => [], trouble: async () => null, again: async () => {} }
    });
    await eye.look();
    assert.deepEqual(
      eye.now.seen.map(s => [s.state, s.changes]),
      [['same', []]]
    );
  } finally {
    await dated.close();
  }
});
test('once it is published, both are the same', async () => {
  online = versions[2]!;
  puts.unshift({
    sha: site.project.commits[2]!.sha,
    date: '2026-11-03T14:00:00Z',
    done: true,
    url: address,
    run: 12,
    place: 'Production'
  });
  runs[0] = run(12, 2, 'done');
  await lookout.look();
  assert.deepEqual(
    [lookout.now.live?.behind, lookout.now.last?.state, lookout.now.seen[0]?.state],
    [0, 'done', 'same']
  );
});
test('a website on GitHub may read its data from elsewhere, and a missing one is no fault', async () => {
  online = page(
    '<button>Buy</button>',
    `<p id="d"></p><script>fetch('${address.replace('127.0.0.1', 'localhost')}data').then(() => {}, () => {})</script>`
  );
  const before = fetched;
  await lookout.look();
  assert.ok(fetched > before);
  puts = [];
  runs = [];
  await lookout.look();
  assert.deepEqual([lookout.now.url, lookout.now.live, lookout.now.last, lookout.now.seen], [null, null, null, []]);
});
test('where GitHub knows no address, a person can say it', async () => {
  puts = [];
  runs = [];
  for (const wrong of ['nonsense', 'javascript:alert(1)', 'https://me:secret@example.com', 'file:///C:/x'])
    await assert.rejects(lookout.place(wrong), (e: unknown) => e instanceof Refusal);
  await site.visit(async at => {
    await at.locator('[data-room=online]').click();
    await at.locator('#oaddr').fill(address);
    await at.keyboard.press('Enter');
    await at.locator('#room .card').waitFor();
    assert.equal(await at.locator('#room h1').innerText(), 'What visitors see');
  });
  await lookout.look(false);
  assert.equal(lookout.now.url, address);
  await lookout.place('');
  await lookout.look(false);
  assert.equal(lookout.now.url, null);
});
test('the workflow that publishes is found by what it did, or by its name', () => {
  assert.equal(publisher(puts, runs), 7);
  assert.equal(
    publisher(
      [],
      [
        run(1, 0, 'done', { workflow: 3, name: 'Tests', path: '.github/workflows/test.yml' }),
        run(2, 0, 'done', { workflow: 4, name: 'CI', path: '.github/workflows/pages.yml' })
      ]
    ),
    4
  );
  assert.equal(
    publisher([], [run(1, 0, 'done', { workflow: 3, name: 'Tests', path: '.github/workflows/test.yml' })]),
    null
  );
  assert.equal(publisher([{ ...puts[0]!, run: null }], runs), null);
});
test('a log is reduced to the line that helps', () => {
  const line = (text: string) => `2026-01-01T00:00:00.1Z ${text}`;
  assert.equal(
    said(
      [
        '##[group]Run npm test',
        'npm test',
        'shell: /usr/bin/bash -e {0}',
        '##[endgroup]',
        'Error: connect ECONNREFUSED 127.0.0.1',
        '✔ it waits',
        '##[group]Run npm run build',
        'npm run build',
        '##[endgroup]',
        'src/a.ts(3,1): error TS2304: Cannot find name "bread".',
        '##[error]Process completed with exit code 2.',
        'Post job cleanup.'
      ]
        .map(line)
        .join('\n')
    ),
    'src/a.ts(3,1): error TS2304: Cannot find name "bread".'
  );
  assert.equal(said(''), '');
  assert.equal(
    said(
      '2026-01-01T00:00:00.1Z ##[error]Missing script: "build"\n2026-01-01T00:00:00.2Z ##[error]Process completed with exit code 1.'
    ),
    'Missing script: "build"'
  );
  assert.equal(
    said(
      "2026-01-01T00:00:00.1Z ✔ it opens\n2026-01-01T00:00:00.1Z ✖ people can pay (12ms)\n2026-01-01T00:00:00.1Z   {\n2026-01-01T00:00:00.1Z     name: 'TimeoutError',\n2026-01-01T00:00:00.1Z   }\n2026-01-01T00:00:00.2Z ##[error]Process completed with exit code 1."
    ),
    '✖ people can pay (12ms)'
  );
});
test('people see what visitors see, and let GitHub try again', () =>
  site.visit(async at => {
    await at.locator('#rooms .loud').getByText('!').waitFor();
    await at.locator('[data-room=online]').click();
    await at.locator('#room h1').getByText('Visitors are 1 version behind').waitFor();
    await at.locator('#room .card').waitFor();
    assert.match(
      await at.locator('#room .bad').innerText(),
      /The last try to publish it failed\s+Nov 3, with “Say when”\. So visitors do not have it yet\.\s+It stopped at “Build”: Error: Could not resolve/
    );
    assert.match(
      await at.locator('#room .card').innerText(),
      /Not the same as your newest version\s+Missing\s+Text “Open until six\.”/
    );
    runs[0] = run(12, 2, 'running');
    await at.locator('[data-online=again]').click();
    await at.getByText('It is being published now').waitFor();
    assert.deepEqual(again, [12]);
    await assert.rejects(lookout.again(12), (e: unknown) => e instanceof Refusal);
  }));
