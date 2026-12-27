// Tells what is new since the last release: finds the release on the timeline, lets a person choose and
// reword, and saves a draft with pictures. GitHub is played by a few lines.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { Camera } from '../src/capture.ts';
import { next, News, type Release } from '../src/news.ts';
import { Refusal, Restorer, type Hub } from '../src/restore.ts';
import { Site } from './site.ts';

const page = (button: string, below: string) =>
  `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Shop</title><style>body{font:18px Arial;margin:40px}</style><h1>Bread</h1><button>${button}</button><div style="height:1100px"></div><h2>Visit us</h2><p>${below}</p>`;
let site: Site,
  news: News,
  releases: Release[],
  kept: string[],
  drafts: { tag: string; target: string; name: string; body: string }[];
const hub = {} as Hub;

before(async () => {
  site = await Site.make(
    [
      ['Start', { 'index.html': page('Buy', 'By the river.') }],
      ['feat(shop): name the bread (#4)', { 'index.html': page('Buy rye', 'By the river.') }],
      ['Update the notes', { 'notes.txt': 'x' }],
      [
        'feat: tell @everybody where to find us, fixes #3',
        { 'index.html': page('Buy rye', 'By the river, next to the mill. Come in and smell it.') }
      ],
      [
        'fix: a longer button',
        { 'index.html': page('Buy a whole loaf of rye', 'By the river, next to the mill. Come in and smell it.') }
      ],
      [
        'Undo "fix: a longer button"',
        { 'index.html': page('Buy rye', 'By the river, next to the mill. Come in and smell it.') }
      ]
    ],
    {
      extras: site => {
        news = new News({
          project: site.project,
          repo: site.repo,
          album: site.album,
          studio: () => Camera.open(),
          desk: {
            releases: async () => releases,
            draft: async d => {
              drafts.push(d);
              return 'https://github.com/test/app/releases/tag/untagged-1';
            },
            keepAll: async all =>
              all.map(p => {
                kept.push(p.name);
                assert.ok(p.data.length > 500);
                return `https://example.com/${p.name}`;
              })
          }
        });
        return { news, restorer: new Restorer(site.project, site.repo, hub) };
      }
    }
  );
  // The release was made of a commit that changed nothing visible, and with a tag of the annotated kind.
  site.git('tag', '-a', 'v1.2.0', '-m', 'First', site.project.commits[2]!.sha);
  site.git('push', '--quiet', site.origin, 'v1.2.0');
});
beforeEach(() => {
  releases = [
    {
      tag: 'v1.2.0',
      name: 'First',
      draft: false,
      date: '2026-11-03T12:00:00Z',
      url: 'https://github.com/test/app/releases/tag/v1.2.0'
    }
  ];
  kept = [];
  drafts = [];
});
after(async () => {
  await site?.close();
});

test('the next release gets a name that fits the last one', () => {
  const day = new Date('2026-11-20T10:00:00Z');
  assert.deepEqual(
    [['v1.4.2'], ['2.0'], ['app-v0.3.0', 'v9.0.0'], [], ['v0', 'latest'], ['2026-11-20']].map(tags => next(tags, day)),
    ['v1.5.0', '2.1', 'app-v0.4.0', '2026-11-20', '2026-11-20', '2026-11-20.2']
  );
});
test('a name that is taken as a tag is neither suggested nor accepted', async () => {
  site.git('tag', 'v1.9.0', site.project.commits[0]!.sha);
  site.git('tag', 'v1.10.0', site.project.commits[0]!.sha);
  site.git('push', '--quiet', site.origin, 'v1.9.0', 'v1.10.0');
  const told = [{ sha: site.album.timeline.versions[1]!.sha, text: 'Rye', view: null, box: null }],
    old = releases;
  try {
    releases = [];
    assert.equal((await news.list()).next, 'v1.11.0');
    await assert.rejects(news.save({ tag: 'v1.10.0', name: '', told }), /taken already/);
    releases = [{ ...old[0]!, tag: 'v2.0.0', draft: true }];
    await assert.rejects(news.save({ tag: 'v2.0.0', name: '', told }), /There is a draft called v2\.0\.0/);
    assert.equal(drafts.length, 0);
  } finally {
    for (const at of [site.work, site.origin, site.repo.dir]) site.git('-C', at, 'tag', '-d', 'v1.9.0', 'v1.10.0');
  }
});
test('a release belongs to the version people had with it', async () => {
  const got = await news.list();
  assert.deepEqual(
    got.flags.map(f => [f.tag, f.version]),
    [['v1.2.0', 1]]
  );
  assert.equal(got.next, 'v1.3.0');
});
test('a draft says it in the words of the person, with a picture of the right place', async () => {
  const v = site.album.timeline.versions[2]!,
    box = v.looks[0]!.changes[0]!.boxes[0]!;
  assert.ok(box[1] > 1000);
  const url = await news.save({
    tag: 'v1.3.0',
    name: 'Find us',
    told: [
      { sha: v.sha, text: 'Our address\nIt is on the page now.', view: 0, box },
      { sha: site.album.timeline.versions[1]!.sha, text: 'Rye', view: null, box: null }
    ]
  });
  assert.match(url, /untagged/);
  assert.deepEqual(
    [drafts[0]!.tag, drafts[0]!.name, drafts[0]!.target],
    ['v1.3.0', 'Find us', site.project.commits.at(-1)!.sha]
  );
  assert.match(
    drafts[0]!.body,
    /^### Our address\n\nIt is on the page now\.\n\n!\[Our address\]\(https:\/\/example\.com\/news-\w+-0\.webp\)\n\n### Rye\n\n<sub>/
  );
  assert.equal(kept.length, 1);
});
test('what makes no sense is refused before anything is written', async () => {
  const sha = site.album.timeline.versions[1]!.sha,
    good = { sha, text: 'Rye', view: null, box: null };
  for (const [wrong, why] of [
    [{ tag: 'v1.2.0', told: [good] }, /taken already/],
    [{ tag: 'a b', told: [good] }, /short name/],
    [{ tag: '../x', told: [good] }, /short name/],
    [{ tag: 'v2', told: [] }, /at least one/],
    [{ tag: 'v2', told: [{ ...good, text: ' ' }] }, /no words/],
    [{ tag: 'v2', told: [{ ...good, sha: 'f'.repeat(40) }] }, /does not know/],
    [{ tag: 'v2', told: [{ ...good, view: 7 }] }, /does not know/]
  ] as const)
    await assert.rejects(
      news.save({ name: '', ...wrong, told: [...wrong.told] }),
      (e: unknown) => e instanceof Refusal && why.test(e.message)
    );
  assert.deepEqual([drafts, kept], [[], []]);
});
test('people choose what to tell and see their release on the film', () =>
  site.visit(async at => {
    await at.locator('#film i').getByText('v1.2.0').waitFor();
    assert.equal(await at.locator('#film li').nth(1).locator('i').count(), 1);
    await at.locator('[data-room=news]').click();
    await at.locator('.tell li').nth(2).waitFor();
    assert.equal(await at.locator('.tell li').count(), 3);
    // What was undone is not chosen, and neither is undoing it.
    assert.deepEqual(
      await at
        .locator('.tell textarea')
        .evaluateAll(all =>
          all.map(t => [(t as HTMLTextAreaElement).value.replaceAll('\u200b', '~'), t.closest('li')!.className])
        ),
      [
        ['Undo "fix: a longer button"', 'out'],
        ['A longer button', 'out'],
        ['Tell @~everybody where to find us', '']
      ]
    );
    assert.equal(await at.locator('#ntag').inputValue(), 'v1.3.0');
    // Choosing does not take the keyboard away.
    const box = at.locator('.tell li > input').nth(1),
      sha = await box.getAttribute('data-on');
    await box.focus();
    await at.keyboard.press('Space');
    assert.equal(await at.evaluate(() => (document.activeElement as HTMLElement).dataset.on), sha);
    await at.keyboard.press('Space');
    await at.locator('.tell textarea').nth(2).fill('You can find us now');
    await at.locator('#nname').fill('Come and visit');
    await at.locator('[data-news=save]').click();
    await at.locator('.done').getByText('The draft is on GitHub').waitFor();
    assert.deepEqual(
      [drafts[0]!.name, drafts[0]!.tag, drafts[0]!.body.split('\n')[0]],
      ['Come and visit', 'v1.3.0', '### You can find us now']
    );
    assert.equal(await at.locator('.tell textarea').nth(2).inputValue(), 'You can find us now');
    await at.locator('#nfrom').selectOption('0');
    assert.equal(await at.locator('.tell li').count(), 5);
    assert.equal(await at.locator('.tell textarea').nth(3).inputValue(), 'Name the bread');
  }));
