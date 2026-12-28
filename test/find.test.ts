// Finds words that ever stood in the app, and gives names to versions. The names are kept in a real
// repository in a folder, the way GitHub keeps them.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Refusal, Restorer, type Hub } from '../src/restore.ts';
import { Saved } from '../src/saved.ts';
import { share } from '../src/share.ts';
import { Site } from './site.ts';

const page = (body: string) =>
  `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Café</title><style>body{font:18px Arial;margin:40px}</style><h1>Café Jazmín</h1>${body}`;
let site: Site, saved: Saved;

before(async () => {
  site = await Site.make(
    [
      [
        'Start',
        {
          'index.html': page(
            '<button>Book</button><div>We don’t take cards</div><table><tr><td>Muffin</td><td>3</td></tr></table>'
          )
        }
      ],
      ['Free cake on Mondays', { 'index.html': page('<button>Book</button><p>Free cake on Mondays.</p>') }],
      ['Name the button', { 'index.html': page('<button>Book a table</button><p>Free cake on Mondays.</p>') }],
      ['No more cake', { 'index.html': page('<button>Book a table</button>') }]
    ],
    {
      phone: true,
      extras: site => {
        saved = new Saved({
          project: site.project,
          repo: site.repo,
          album: site.album,
          desk: {
            mark: async (ref, name, sha) => {
              const tag = `${ref.split('/').at(-1)}`;
              site.git('-C', site.origin, 'tag', '-a', tag, '-m', name, sha);
              site.git(
                '-C',
                site.origin,
                'update-ref',
                ref,
                site.git('-C', site.origin, 'rev-parse', `refs/tags/${tag}`)
              );
              site.git('-C', site.origin, 'tag', '-d', tag);
            },
            unmark: async ref => {
              site.git('-C', site.origin, 'update-ref', '-d', ref);
            }
          }
        });
        return { saved, restorer: new Restorer(site.project, site.repo, {} as Hub) };
      }
    }
  );
});
after(async () => {
  await site?.close();
});

test('a version gets a name, keeps it, and loses it again', async () => {
  const sha = site.album.timeline.versions[1]!.sha,
    point = await saved.save(sha, '  The one   my client liked ');
  assert.deepEqual([point.name, point.sha, point.version, point.by], ['The one my client liked', sha, 1, 'Test']);
  for (const [at, name, why] of [
    [sha, ' ', /enter a name/],
    [sha, 'the one MY client liked', /already/],
    [sha, 'x'.repeat(61), /at most/],
    ['f'.repeat(40), 'Lost', /doesn’t exist/]
  ] as const)
    await assert.rejects(saved.save(at, name), (e: unknown) => e instanceof Refusal && why.test(e.message));
  // It is neither a branch nor a tag, so no workflow takes it for one.
  assert.equal(
    site.git('-C', site.origin, 'for-each-ref', '--format=%(refname)', 'refs/tags', 'refs/heads'),
    'refs/heads/main'
  );
  await saved.forget(point.id);
  assert.deepEqual(await saved.list(), []);
  await assert.rejects(saved.forget(point.id), /already removed/);
});
test('people name a version and come back to it', () =>
  site.visit(async at => {
    await at.locator('#film button').nth(1).click();
    await at.locator('[data-act=star]').click();
    await at.locator('#savei').fill('With <cake>');
    await at.keyboard.press('Enter');
    await at.locator('#kept summary').click();
    await at.locator('#stars button').getByText('★ With <cake>').waitFor();
    assert.match(await at.locator('#film li').nth(1).innerText(), /★ With <cake>/);
    assert.equal(await at.locator('[data-act=star]').count(), 0);
    await at.locator('#film button').nth(3).click();
    await at.locator('#kept summary').click();
    await at.locator('#stars button').click();
    assert.equal(await at.locator('#title').innerText(), 'Free cake on Mondays');
    await at.locator('[data-act=unstar]').click();
    await at.locator('#stars button').waitFor({ state: 'detached' });
  }));
const look = async (at: Parameters<Parameters<Site['visit']>[0]>[0]) => {
  await at.locator('#film button').nth(3).waitFor();
  await at.locator('#q').fill('CAKE');
  await at.locator('#events [data-hit]').first().waitFor();
  assert.match(
    (await at.locator('#events').innerText()).replace(/\s+/g, ' '),
    /^Nov 2 Text “Free cake on Mondays\.” (?:\w+, )?until Nov 4 Nov 4 Version “No more cake” Nov 2 Version “Free cake on Mondays”$/
  );
  assert.deepEqual(await at.locator('#film button.has').evaluateAll(all => all.length), 2);
  await at.locator('[data-hit]').first().click();
  await at.locator('#title').getByText('Text “Free cake on Mondays.”').waitFor();
  assert.match((await at.locator('#events').innerText()).replace(/\s+/g, ' '), /Added .*Removed/);
  await at.locator('[data-act=life]').click();
  // Accents do not matter, and neither does what a button was called later.
  await at.locator('#q').fill('jazmin');
  await at.locator('#title').getByText('“jazmin”').waitFor();
  assert.equal(await at.locator('#marks path').count(), 1);
  await at.locator('#q').fill('table');
  await at.locator('#title').getByText('“table”').waitFor();
  assert.match(await at.locator('#events').innerText(), /“Book a table”/);
  // Words that are in no title, button or text of their own, written in another way than on the page.
  await at.locator('#q').fill("don't  TAKE");
  await at.locator('#title').getByText("“don't  TAKE”").waitFor();
  assert.match(
    (await at.locator('#events').innerText()).replace(/\s+/g, ' '),
    /^Nov 1 Words “…?.*We don’t take cards.*” (?:\w+, )?until Nov 2$/
  );
  await at.locator('#q').fill('muffin');
  await at.locator('#title').getByText('“muffin”').waitFor();
  assert.equal(await at.locator('#events [data-hit]').count(), 1);
  await at.locator('#q').fill('pizza');
  await at.locator('#tip').getByText('No version has this text').waitFor();
  await at.locator('[data-act=unhunt]').click();
  // The version of the last find is still on the screen.
  assert.equal(await at.locator('#title').innerText(), 'Name the button');
};
test('a name of a version that is too old to be shown can be removed', () =>
  site.visit(async at => {
    const id = 'older',
      old = site.git('commit-tree', 'HEAD^{tree}', '-m', 'Long ago');
    site.git('push', '--quiet', site.origin, `${old}:refs/heads/ancient`);
    site.git('-C', site.origin, 'tag', '-a', id, '-m', 'The very first', old);
    site.git(
      '-C',
      site.origin,
      'update-ref',
      `refs/lookback/saved/${id}`,
      site.git('-C', site.origin, 'rev-parse', `refs/tags/${id}`)
    );
    site.git('-C', site.origin, 'tag', '-d', id);
    site.git('-C', site.origin, 'update-ref', '-d', 'refs/heads/ancient');
    await at.reload();
    await at.locator('#kept summary').click();
    await at.locator('[data-old]').getByText('★ The very first, older').click();
    assert.match(await at.locator('#oldn').innerText(), /older than the 4 commits/);
    await at.locator('#oldy').click();
    await at.locator('[data-old]').waitFor({ state: 'detached' });
    assert.deepEqual(await saved.list(), []);
  }));
test('words are found in every version', () => site.visit(look));
test('and on a shared history', async () => {
  const { createServer } = await import('node:http'),
    { readFileSync } = await import('node:fs'),
    out = `${site.dir}/out`;
  await share(site.project, site.album, site.camera, out);
  const web = createServer((q, r) => {
    try {
      r.writeHead(200, {
        'content-type': q.url === '/' ? 'text/html' : q.url!.endsWith('js') ? 'text/javascript' : 'image/webp'
      }).end(readFileSync(out + (q.url === '/' ? '/index.html' : q.url!)));
    } catch {
      r.writeHead(404).end();
    }
  });
  await new Promise<void>(done => {
    web.listen(0, '127.0.0.1', done);
  });
  try {
    await site.visit(look, undefined, `http://127.0.0.1:${(web.address() as { port: number }).port}/`);
  } finally {
    web.close();
    web.closeAllConnections();
  }
});
