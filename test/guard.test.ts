// Keys that people can read: in the page, in the code, and in what was taken out again. All of them are made
// up, and none of them may ever be shown. They are put together here, so that nobody takes them for real.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, before, test } from 'node:test';
import { Guard, isSecret, keysIn, type Desk } from '../src/guard.ts';
import { Site } from './site.ts';

const random = (n: number, from = 'k3QzR8vLw2NpT7yHs9BdF4mXc6JgKa5UeWqZbVnDtYrPi') =>
  Array.from({ length: n }, (_, i) => from[(i * 17 + n) % from.length]).join('');
const stripe = `sk_${'live'}_${random(32)}`,
  openai = `sk-${'proj'}-${random(60)}`,
  github = `gh${'p'}_${random(36)}`,
  jwt = (role: string) =>
    `${Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({ iss: 'supabase', ref: 'courts', role })).toString('base64url')}.${random(43)}`;
const base = `postgres${'://'}courts:${random(16)}@db.courts-app.net:5432/main`;

test('it knows real keys from those that everybody may have, and from examples', () => {
  const found = (text: string) => keysIn(text).map(k => k.kind.what);
  assert.deepEqual(found(`const a = "${stripe}", b = '${openai}';`), ['OpenAI key', 'Stripe key']);
  assert.deepEqual(found(`url=${base}`), ['Address of a database, with its password']);
  assert.deepEqual([found(jwt('service_role')), found(jwt('anon'))], [['Supabase service key'], []]);
  assert.deepEqual(
    found(`sk_${'live'}_xxxxxxxxxxxxxxxxxxxxxxxx sk_${'live'}_your_key_goes_here_please sk_test_${random(32)}`),
    []
  );
  assert.deepEqual(
    found(`postgres${'://'}postgres:postgres@localhost:5432/app postgres${'://'}user:password@db.example.com/app`),
    []
  );
  const google = `AIza${random(35)}`;
  assert.deepEqual(
    [found(`firebase.init({ apiKey: '${google}' })`), found(`new GoogleGenAI({ apiKey: '${google}' })`)],
    [[], ['Google key for Gemini']]
  );
  assert.deepEqual(found(`-----BEGIN ${'PRIVATE'} KEY-----\n${random(64)}\n${random(64)}\n`), ['Private key']);
});

test('what looks like a key and opens nothing is left out', () => {
  const found = (text: string) => keysIn(text).map(k => k.kind.what),
    id = `AKIA${random(16, 'QWERTYUPASDFGHJKLZXCVBNM234567')}`,
    google = `AIza${random(35)}`,
    at = (word: string, host: string) => `postgres${'://'}courts:${word}@${host}/main`;
  assert.deepEqual(
    [
      found(`https://b.s3.amazonaws.com/a.png?X-Amz-Credential=${id}/20261201/eu/s3/aws4_request`),
      found(`AWS_ACCESS_KEY_ID=${id}\nAWS_SECRET_ACCESS_KEY=${random(40)}`)
    ],
    [[], ['Amazon key']]
  );
  assert.deepEqual(
    [
      found(`initializeApp({ apiKey: '${google}', authDomain: 'a' }); say('Powered by Gemini')`),
      found(`apiKey:"${google}"${' '.repeat(400)}"Powered by Gemini"`)
    ],
    [[], []]
  );
  assert.deepEqual(
    ['db:5432', 'postgres-db:5432', '192.168.1.20', '[::1]:5432', 'hostname.com', 'db.example.com'].flatMap(h =>
      found(at(random(12), h))
    ),
    []
  );
  assert.deepEqual(
    [
      found(at('mypassword', 'db.courts-app.net')),
      found(at('${PASS}', 'db.courts-app.net')),
      found(at('$ecret7River', 'db.courts-app.net'))
    ],
    [[], [], ['Address of a database, with its password']]
  );
});
test('settings are judged by what they are, and not only by their name', () => {
  for (const [name, value] of [
    ['DB_PASSWORD', 'Court7River'],
    ['STRIPE_SECRET', random(20)],
    ['DATABASE_URL', base]
  ] as const)
    assert.ok(isSecret(name, value), name);
  for (const [name, value] of [
    ['DATABASE_URL', 'file:./dev.db'],
    ['DATABASE_URL', `postgres${'://'}app:${random(12)}@127.0.0.1:5432/app`],
    ['OPENAI_MAX_TOKENS', '128000'],
    ['TOKEN_EXPIRES_IN', '3600000'],
    ['PASSWORD_RESET_URL', 'https://courts.example/reset'],
    ['SENTRY_DSN', 'https://a1b2c3@o1.ingest.sentry.io/1'],
    ['OPENAI_API_KEY', `encrypted:${random(40)}`],
    ['API_KEY', 'op://vault/item/key'],
    ['API_KEY', 'replace-me'],
    ['VITE_API_KEY', random(30)],
    ['DB_PASSWORD', 'password']
  ] as const)
    assert.ok(!isSecret(name, value), `${name}=${value}`);
});

let site: Site, guard: Guard, asked: string[];
const page = (more = '') =>
  `<!doctype html><html lang="en"><title>Courts</title><h1>Courts</h1>${more}<script src="app.js"></script>`;
before(async () => {
  asked = [];
  site = await Site.make(
    [
      ['Start', { 'index.html': page(), 'app.js': 'console.log(1);\n' }],
      [
        'Let people pay',
        {
          'server.js': `const pay = "${stripe}";\n`,
          '.env': `STRIPE_SECRET=${random(20)}\nVITE_PUBLIC_NAME=Courts\nDATABASE_URL=postgres${'://'}localhost/app\n`,
          '.env.example': 'STRIPE_SECRET=your-key-goes-here\n'
        }
      ],
      [
        'Ask an AI',
        {
          'app.js': `fetch('https://api.openai.com', { headers: { authorization: 'Bearer ${openai}' } });\n`,
          'deploy.sh': `git clone https://${github}@github.com/x/y\n`
        }
      ],
      // Tools write such a sign into what they make, and it once was taken for the beginning of a commit.
      ['Build it', { 'código/dist.js': `var a="\x01",k="${openai}";\nvar b="\x01"\n` }],
      ['Clean up', { 'deploy.sh': 'git clone https://github.com/x/y\n', 'index.html': page('<p>Open until ten.</p>') }]
    ],
    {
      extras: site => {
        const desk: Desk = {
          holes: async () => ({
            state: 'on',
            all: [
              {
                name: 'vite',
                level: 'medium',
                what: 'It serves files it should not',
                fixed: '6.2.7',
                url: 'https://github.com/test/app/security/dependabot/1',
                making: true,
                date: '2026-11-02T00:00:00Z'
              },
              {
                name: '@courts/map',
                level: 'high',
                what: 'Somebody can run code',
                fixed: '2.0.1',
                url: 'https://github.com/test/app/security/dependabot/2',
                making: false,
                date: '2026-11-02T00:00:00Z'
              },
              {
                name: '@courts/map',
                level: 'low',
                what: 'It is slow',
                fixed: '2.0.10',
                url: 'https://github.com/test/app/security/dependabot/3',
                making: false,
                date: '2026-11-02T00:00:00Z'
              }
            ]
          }),
          keys: async () => ({ state: 'off', all: [] })
        };
        // The website has something that the code does not, because it was put in while the app was built.
        const online: Record<string, string> = {
          '/': page('<script type="module" src="/assets/index-a1.js"></script>'),
          '/assets/index-a1.js': 'import("./pay-b2.js");import("/away.js")',
          '/assets/pay-b2.js': `const k="${stripe}"`,
          '/deploy.sh': 'git clone'
        };
        site.git('checkout', '--quiet', '-b', 'pay', 'main');
        site.put('Try to pay', { 'pay.sh': `curl ${base}\n` });
        site.git('push', '--quiet', site.origin, 'pay');
        site.git('checkout', '--quiet', 'main');
        execFileSync('git', ['-C', site.repo.dir, 'fetch', '--quiet', 'origin', '+refs/heads/*:refs/heads/*']);
        guard = new Guard({
          project: site.project,
          repo: site.repo,
          source: site.source,
          album: site.album,
          desk,
          address: async () => 'https://www.courts-app.net',
          pulls: async () => [
            {
              number: 7,
              title: 'Bump @courts/map from 1.0.0 to 2.0.10',
              branch: 'dependabot/npm_and_yarn/courts/map-2.0.10',
              own: true
            }
          ],
          get: async (url, wish) => {
            const { origin, pathname } = new URL(url),
              say = (status: number, headers: Record<string, string>, text = '') => ({
                url,
                status,
                headers,
                body: Buffer.from(text)
              });
            asked.push(url);
            assert.equal(wish?.outside, true);
            if (origin === 'https://www.courts-app.net')
              return say(308, { location: `https://courts-app.net${pathname}` });
            if (pathname === '/away.js') return say(302, { location: 'http://192.168.1.1/reboot' });
            const text = origin === 'https://courts-app.net' ? online[pathname] : undefined;
            return say(text ? 200 : 404, { 'content-type': pathname === '/' ? 'text/html' : 'text/javascript' }, text);
          }
        });
        return { guard };
      }
    }
  );
  await guard.look();
});
after(async () => {
  await site?.close();
});

test('it says who can read a key, since when, and whether it is only in the history', () => {
  const of = (what: string) => {
    const { mask: _, id: __, can: ___, renew: ____, ...rest } = guard.now.leaks.find(l => l.what === what)!;
    return { ...rest, since: rest.since?.title, gone: rest.gone?.title };
  };
  assert.deepEqual(
    guard.now.leaks.map(l => l.what),
    ['OpenAI key', 'Stripe key', 'Address of a database, with its password', 'GitHub key']
  );
  assert.deepEqual(of('OpenAI key'), {
    what: 'OpenAI key',
    reach: 'visitors',
    file: 'app.js',
    branch: null,
    past: false,
    since: 'Ask an AI',
    gone: undefined,
    loud: true
  });
  assert.deepEqual(
    of('Stripe key'),
    {
      what: 'Stripe key',
      reach: 'visitors',
      file: 'server.js',
      branch: null,
      past: false,
      since: 'Let people pay',
      gone: undefined,
      loud: true
    },
    'the code is where it can be taken out'
  );
  assert.deepEqual(of('GitHub key'), {
    what: 'GitHub key',
    reach: 'members',
    file: 'deploy.sh',
    branch: null,
    past: true,
    since: 'Ask an AI',
    gone: 'Clean up',
    loud: false
  });
  assert.deepEqual(of('Address of a database, with its password'), {
    what: 'Address of a database, with its password',
    reach: 'members',
    file: 'pay.sh',
    branch: 'pay',
    past: false,
    since: 'Try to pay',
    gone: undefined,
    loud: false
  });
  assert.ok(guard.now.leaks.every(l => /^[0-9a-f]{40}$/.test(l.since!.sha)));
});
test('it follows the scripts of the website, and asks no other one', () => {
  assert.equal(guard.now.online, 'https://courts-app.net/', 'it goes where the address leads');
  assert.ok(asked.includes('https://courts-app.net/assets/pay-b2.js'));
  assert.ok(
    asked.every(u => /^https:\/\/(www\.)?courts-app\.net\//.test(u)),
    "and never into somebody's home"
  );
  assert.deepEqual(guard.now.blind, []);
});
test('a website that does not answer is told, and what else is known stays', async () => {
  const deaf = new Guard({
    project: site.project,
    repo: site.repo,
    source: site.source,
    album: site.album,
    desk: {
      holes: async () => {
        throw new Error('no');
      },
      keys: async () => ({ state: 'on', all: [] })
    },
    pulls: async () => [],
    address: async () => 'https://courts-app.net',
    get: async () => {
      throw new Error('It broke off.');
    }
  });
  await deaf.look();
  assert.deepEqual(
    [deaf.now.blind.sort(), deaf.now.online, deaf.problem, deaf.head],
    [['the warnings of GitHub', 'your website'], null, null, site.project.commits.at(-1)!.sha]
  );
  assert.deepEqual(
    deaf.now.leaks.filter(l => l.reach === 'visitors').map(l => l.what),
    ['OpenAI key'],
    'the version on this computer sends it too'
  );
});
test('a file with settings is told with the names in it, and an example is not', () => {
  assert.deepEqual(
    guard.now.settings.map(s => [s.file, s.names, s.since?.title]),
    [['.env', ['STRIPE_SECRET'], 'Let people pay']]
  );
});
test('parts with holes are told once, with the way to put them right', () => {
  assert.deepEqual(
    guard.now.parts.all.map(p => [p.name, p.level, p.loud, p.making, p.fixed, p.more, p.pull?.number]),
    [
      ['@courts/map', 'high', true, false, '2.0.10', 1, 7],
      ['vite', 'medium', false, true, '6.2.7', 0, undefined]
    ]
  );
});
test('no key ever leaves it, neither to the page nor to an agent', async () => {
  await site.visit(async at => {
    await at.locator('[data-room=guard]').click();
    await at.getByText('Everybody can read 2 secrets').waitFor();
    const text = await at.locator('#room').innerHTML(),
      sent = await at.evaluate(() =>
        fetch('/api/guard', {
          headers: {
            'x-lookback-key': (window as unknown as { lookback: { data: { key: string } } }).lookback.data.key
          }
        }).then(r => r.text())
      );
    for (const key of [stripe, openai, github, random(16)])
      for (const where of [text, sent, JSON.stringify(guard.now)])
        for (let i = 0; i + 14 < key.length; i++)
          assert.ok(!where.includes(key.slice(i, i + 14)), 'a piece of a key was shown');
    assert.match(text, /sk-proj-…/);
    assert.match(await at.locator('#room').innerText(), /See your app with the fix/);
  });
  assert.equal(
    await fetch(`http://localhost:${site.host.port}/api/guard`).then(r => r.status),
    409,
    'only the page of Lookback can ask'
  );
});
