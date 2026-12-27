// What happened while somebody was away: in the page since their last visit, and as a letter once a week.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { Camera } from '../src/capture.ts';
import { Ledger, letter, week, type Desk } from '../src/digest.ts';
import { Site } from './site.ts';

const page = (body: string) =>
  `<!doctype html>\n<html lang="en"><meta name="viewport" content="width=device-width"><title>Courts</title><style>body{font:18px Arial;margin:40px}</style>\n<h1>Courts</h1>\n${body}`;
const book = '<button>Book</button>',
  broken = '<a href="gone.html">Prices</a>';
let site: Site, ledger: Ledger;
// Every commit is one day later than the one before, beginning with November 1.
const day = (n: number, hour = 12) => new Date(Date.UTC(2026, 10, n, hour));
before(async () => {
  site = await Site.make(
    [
      ['Start', { 'index.html': page(book + broken) }],
      ['Write notes', { 'notes.txt': 'Hello' }],
      ['Try something for @dana', { 'index.html': page(`${book}${broken}<p>A test, please ignore.</p>`) }],
      ['Take it back', { 'index.html': page(book + broken) }],
      ['Fix the link', { 'index.html': page(`${book}<a href="./">Prices</a>`), 'pad.bin': Buffer.alloc(9) }],
      [
        'Add a map',
        { 'index.html': page(`${book}<a href="./">Prices</a><h2>Where we are</h2><a href="lost.html">Map</a>`) }
      ]
    ],
    {
      also: { dark: true },
      extras: site => {
        ledger = new Ledger({
          project: site.project,
          album: site.album,
          file: join(site.dir, 'visit.json'),
          pulls: async () => [
            { number: 4, title: 'Say who we are', branch: 'who', own: true },
            { number: 5, title: 'From a stranger', branch: 'x', own: false }
          ]
        });
        return { ledger };
      }
    }
  );
});
after(async () => {
  await site?.close();
});

test('what came and went is not told as a change, only as the way there', async () => {
  const { commits } = site.project,
    d = await ledger.since(commits[1]!.sha, commits[1]!.date),
    { versions } = site.album.timeline;
  assert.deepEqual(
    [d.from, d.commits, d.versions.map(i => versions[i]!.title)],
    [0, 4, ['Try something for @dana', 'Take it back', 'Add a map']]
  );
  // By day and in the dark it is the same, so it is told once.
  assert.deepEqual(
    d.views.map(v => [v.view, v.changes.map(c => `${c.type}: ${c.text}`)]),
    [[0, ['new: Title “Where we are”', 'new: Link “Map”']]]
  );
  assert.deepEqual(
    d.broke.map(t => t.text),
    ['Link “Map” leads to a page that does not exist: /lost.html']
  );
  assert.deepEqual(
    d.mended.map(t => t.text),
    ['Link “Prices” leads to a page that does not exist: /gone.html']
  );
  assert.deepEqual(
    d.waiting.map(p => p.number),
    [4]
  );
});
test('a visit is remembered, and coming back soon is still the same one', async () => {
  const file = join(site.dir, 'visit.json'),
    again = () => new Ledger({ project: site.project, album: site.album, file }),
    { sha } = site.project.commits[3]!;
  assert.equal((await again().read('visit', day(7))).visit, null);
  writeFileSync(file, JSON.stringify({ sha, date: day(4, 18).toISOString() }));
  const back = await again().read('visit', day(7));
  assert.deepEqual(
    [back.visit, back.versions.map(i => site.album.timeline.versions[i]!.title)],
    [day(4, 18).toISOString(), ['Add a map']]
  );
  assert.deepEqual((await again().read('visit', day(7, 14))).versions, back.versions);
  assert.equal((await again().read('visit', day(8))).versions.length, 0);
  assert.equal((JSON.parse(readFileSync(file, 'utf8')) as { sha: string }).sha, site.project.commits.at(-1)!.sha);
});
test('the letter of a week becomes an issue, and later ones are added to it', async () => {
  let issue: { number: number; body: string; open: boolean; url: string } | null = null;
  const told: string[] = [],
    kept: string[] = [],
    desk: Desk = {
      thread: async mark => (issue?.body.includes(`<!-- ${mark} `) ? issue : null),
      open: async (_, body) => {
        issue = { number: 9, body, open: true, url: 'https://example.com/9' };
        return 9;
      },
      tell: async (_, body) => {
        told.push(body);
        return 'https://example.com/9#1';
      },
      edit: async (_, body) => {
        issue!.body = body;
      },
      keepAll: async all =>
        all.map(p => {
          kept.push(p.name);
          return `https://example.com/${p.name}`;
        })
    };
  const parts = { project: site.project, album: site.album, ledger, desk, studio: () => Camera.open('en-US') },
    { commits } = site.project,
    write = (n: number, least = 0) => week({ ...parts, now: day(n), least });
  await write(10);
  const { body } = issue!;
  assert.match(
    body,
    /^### November 3 to November 10\n\n1 new version from 3 commits\.|^### November 3 to November 10\n\n2 new versions from 3 commits\./
  );
  assert.match(
    body,
    /\| November 3 \| Now \|\n\| --- \| --- \|\n\| <img src="https:\/\/example\.com\/week-[a-z0-9]+-0\.webp"/
  );
  assert.match(body, /- New: Title “Where we are”/);
  assert.match(
    body,
    /\*\*Not right since then\*\*\n\n- Link “Map” leads to a page that does not exist: \/lost\.html \(Home\)/
  );
  assert.match(body, /\*\*Waiting for you\*\*\n\n- #4 Say who we are/);
  assert.match(body, /\*\*Close this issue\*\* when you no longer want it/);
  assert.equal(kept.length, 2);
  // Nothing new, or too early: no letter.
  assert.match((await write(18)).text, /no letter/);
  assert.match((await write(11, 6.5)).text, /too early/);
  assert.equal(told.length, 0);
  issue!.body = body.replace(/(lookback:week )[0-9a-f]{40} \S+/, `$1${commits[4]!.sha} ${day(5).toISOString()}`);
  assert.equal((await write(12, 6.5)).url, 'https://example.com/9#1');
  assert.match(told[0]!, /^### November 5 to November 12\n\n1 new version from 1 commit\./);
  assert.ok(!told[0]!.includes('Close this issue'));
  assert.ok(
    issue!.body.includes(`<!-- lookback:week ${commits[5]!.sha} ${day(12).toISOString()} -->`) &&
      issue!.body.split('lookback:week').length === 2
  );
  issue!.open = false;
  assert.match((await write(20)).text, /nobody wants them/);
  assert.equal(told.length, 1);
});
test('names in a letter call nobody', async () => {
  const said = letter(
    site.project,
    site.album,
    await ledger.since(site.project.commits[0]!.sha, site.project.commits[0]!.date),
    day(9)
  )!;
  assert.ok(said.text.includes('Try something for @\u200bdana'));
  // In its first week, an app is only shown as it is.
  const first = letter(site.project, site.album, await ledger.since(null, day(0).toISOString()), day(7))!;
  assert.match(
    first.text,
    /^### October 31 to November 7\n\n4 new versions from 6 commits\.\n\n#### Home\n\n<img src="picture:0" alt="The app now">/
  );
  assert.equal(first.pictures.length, 1);
});
test('people see what is new since they were here', async () => {
  writeFileSync(
    join(site.dir, 'visit.json'),
    JSON.stringify({ sha: site.project.commits[3]!.sha, date: day(4, 18).toISOString() })
  );
  await site.visit(async at => {
    await at.locator('[data-room=since] i').waitFor();
    assert.equal(await at.locator('[data-room=since] i').textContent(), '1');
    await at.click('[data-room=since]');
    assert.equal(await at.textContent('#room h1'), '1 new version since Nov 4');
    assert.equal(await at.locator('#room .card').count(), 1);
    assert.match(
      await at.locator('.lists').innerText(),
      /Not right since then[^]*Link “Map” leads[^]*How it got there[^]*Add a map[^]*Waiting for you[^]*Say who we are/
    );
    if (process.env.LOOKBACK_LOOK)
      await at.screenshot({ path: `${process.env.LOOKBACK_LOOK}/since.png`, fullPage: true });
    await at.selectOption('#sfrom', 'start');
    await at.getByText('3 new versions since the first version').waitFor();
    await at.locator('[data-since]', { hasText: 'Take it back' }).click();
    assert.equal(await at.textContent('#title'), 'Take it back');
  });
});
test('pages that come and go are told, and so is an app that no longer opens', async () => {
  const home = (more = '') => ({ 'index.html': page(book + more) }),
    about = { 'about/index.html': page('<p>Since 1980.</p>') },
    two = await Site.make(
      [
        ['Start', home()],
        ['Say who we are', about],
        ['Say more', home('<p>More.</p>')],
        ['Nobody read it', { 'about/index.html': null }],
        ['Less again', home()],
        ['Break it', { 'index.html': null }]
      ],
      { pages: ['/', 'about/'] }
    );
  try {
    const { commits } = two.project,
      { versions, views } = two.album.timeline,
      book = new Ledger({ project: two.project, album: two.album }),
      said = async (n: number) => {
        const d = await book.since(commits[n]!.sha, commits[n]!.date);
        return {
          d,
          text: letter(two.project, two.album, d, day(9))!.text,
          told: d.views.map(v => [views[v.view]!.name, v.changes.map(c => `${c.type}: ${c.text}`), v.was, v.is])
        };
      };
    assert.deepEqual(
      versions.map(v => v.title),
      ['Start', 'Say who we are', 'Say more', 'Nobody read it', 'Less again']
    );
    const second = await said(1);
    assert.deepEqual(second.told, [['/about', ['gone: This whole page'], 1, null]]);
    assert.deepEqual(
      [second.d.closed, second.d.failed.length],
      [{ date: commits[5]!.date, title: 'Break it', why: 'There is no web page in this version.' }, 1]
    );
    assert.match(second.text, /\*\*Since November 6 your app cannot be shown\*\*\n> Break it: There is no web page/);
    assert.ok(!second.text.includes('looks as it did before'));
    assert.match(
      second.text,
      /#### \/about\n\n<img src="picture:0" alt="The app then">\n\n- Gone: \*\*This whole page\*\*/
    );
    // Even when nothing else came after the newest version.
    assert.equal((await said(4)).d.versions.length, 0);
    assert.deepEqual(await two.album.net(0, 1, 1), {
      changes: [{ type: 'new', text: 'This whole page', loud: false, boxes: [] }],
      differs: 1,
      was: null,
      is: 1
    });
  } finally {
    await two.close();
  }
});
test('a history that was cut off or written anew still begins at the right place', async () => {
  const { project, album } = site,
    file = join(site.dir, 'other.json'),
    book = new Ledger({ project: { ...project, cut: true }, album, file }),
    all = await book.since(null, day(-40).toISOString());
  assert.deepEqual([all.cut, all.from, all.date, all.versions.length], [true, 0, project.commits[0]!.date, 3]);
  assert.match(letter(project, album, all, day(9))!.text, /older commits that Lookback did not read/);
  // The commit of the last visit is nowhere now. Its day is.
  const seen = JSON.stringify({ sha: 'f'.repeat(40), date: day(4, 18).toISOString() });
  writeFileSync(file, seen);
  assert.deepEqual(
    (await book.read('visit', day(9), false)).versions.map(i => album.timeline.versions[i]!.title),
    ['Add a map']
  );
  // A page that is open where nobody looks is no visit.
  assert.equal(readFileSync(file, 'utf8'), seen);
});
test('what must stay is only called there when it is', async () => {
  const thing = (state: 'kept' | 'broken' | 'unsure', since: number | null) =>
      ({
        state,
        text: `Button “${state}”`,
        why: 'it is gone',
        since: since === null ? null : { ...site.project.commits[since]!, title: '' }
      }) as never,
    book = new Ledger({
      project: site.project,
      album: site.album,
      promises: async () => [thing('broken', 0), thing('unsure', null), thing('kept', null), thing('broken', 5)]
    });
  const d = await book.since(site.project.commits[3]!.sha, site.project.commits[3]!.date),
    { text } = letter(site.project, site.album, d, day(9))!;
  assert.deepEqual([d.torn.length, d.open.length, d.kept], [1, 2, 1]);
  assert.match(text, /\*\*What must stay and does not\*\*/);
  assert.match(
    text,
    /\*\*Must stay, and is not right for longer\*\*\n\n- Button “broken”: it is gone\n- Button “unsure”/
  );
  assert.match(text, /\*\*What must stay and is there:\*\* 1 thing\./);
});
