// One local server with two faces: the app itself on localhost, and every old version of the
// website on its own address, so that versions cannot see each other or the app.
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Atlas } from './atlas.ts';
import { Changes, type Parts, type Said } from './changes.ts';
import type { Ledger, Period } from './digest.ts';
import type { Door } from './door.ts';
import { film } from './film.ts';
import type { Project } from './github.ts';
import type { Guard } from './guard.ts';
import type { Here } from './here.ts';
import { Refusal } from './restore.ts';
import type { Source } from './source.ts';
import type { Album } from './timeline.ts';
import type { Watcher } from './watch.ts';
import { VISIT } from './web.ts';

/** Other websites may send people here with a link, and nothing else. What they could learn from an
 * answer they cannot read, such as whether a picture exists, is theirs neither. */
export function stranger(request: IncomingMessage): boolean {
  const from = request.headers['sec-fetch-site'];
  if (from === undefined || from === 'same-origin' || from === 'none') return false;
  const link = request.headers['sec-fetch-mode'] === 'navigate' && request.headers['sec-fetch-dest'] === 'document';
  return !(request.method === 'GET' && link);
}

export type Host = {
  port: number;
  /** What to open in a browser. */
  address: string;
  close: () => void;
};

/** Everything that a project may have. What is left out does not show up on the page either. */
export type Extras = Partial<Omit<Parts, 'project' | 'source' | 'album' | 'wall'>> & {
  port?: number;
  watcher?: Watcher | null;
  atlas?: Atlas | null;
  ledger?: Ledger | null;
  /** Every commit that people could try, to find the one that broke something. */
  steps?: (() => Promise<object[]>) | null;
  /** What strangers could read. */
  guard?: Guard | null;
  /** The picture for the README: draws it, puts it on GitHub, and says what to write. */
  wall?: { draw: () => Promise<Buffer>; hang: () => Promise<boolean>; markdown: string; warning: string } | null;
  /** Address of the start page, when there is one to go back to. */
  home?: string | null;
  /** Keeps out other people who use the same computer. */
  door?: Door | null;
};

const PARTS =
  /^\/(rooms\.(?:css|js)|(?:broke|card|duties|edit|guard|here|map|news|online|promises|shot|since|style|weight)\.js)$/;
const POLICY = [
  "default-src 'none'",
  "img-src 'self' data:",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com',
  "connect-src 'self'",
  'frame-src http://*.localhost:*',
  "frame-ancestors 'none'"
].join('; ');
const file = (path: string) => readFile(new URL(`../${path}`, import.meta.url));

/** One request, and the ways to answer it. */
class Call {
  readonly request: IncomingMessage;
  readonly url: URL;
  readonly #response: ServerResponse;
  constructor(request: IncomingMessage, response: ServerResponse, url: URL) {
    this.request = request;
    this.#response = response;
    this.url = url;
  }
  get port(): number {
    return this.request.socket.localPort!;
  }
  ask(name: string): string {
    return this.url.searchParams.get(name) ?? '';
  }
  has(name: string): boolean {
    return this.url.searchParams.has(name);
  }
  /** The view that people look at. */
  get view(): number {
    return Number(this.url.searchParams.get('view') ?? 0);
  }
  send(status: number, type: string, body: string | Buffer, more: Record<string, string> = {}): void {
    const own = { 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin' };
    this.#response.writeHead(status, { 'content-type': type, ...own, ...more });
    this.#response.end(body);
  }
  json(body: unknown, status = 200): void {
    this.send(status, 'application/json', JSON.stringify(body));
  }
  /** A picture that never changes may be kept. One that is drawn again may not. */
  picture(png: Buffer | null, keep = true, type = 'image/png'): void {
    if (!png) return this.send(404, 'text/plain', 'No picture.');
    this.send(200, type, png, { 'cache-control': keep ? 'max-age=3600' : 'no-store' });
  }
}
type Route = (call: Call) => unknown;
/** Something that looks for itself, and is asked again and again how far it is. */
type Looking = { busy: boolean; read: boolean; head: string | null };

export async function serve(project: Project, source: Source, album: Album, extras: Extras = {}): Promise<Host> {
  const { restorer = null, studio = null, watcher = null, tryouts = null, wishes = null, atlas = null } = extras;
  const { news = null, lookout = null, saved = null, promises = null, ledger = null, editor = null } = extras;
  const { address = null, banner = null, steps = null, guard = null, wall = null, post = null, door = null } = extras;
  const { tracer = null, here = null, duties = null } = extras;
  const changes = new Changes({
    ...{ project, source, album, restorer, studio, tryouts, wishes, news, lookout, saved, promises },
    ...{ editor, address, banner, wall, post, tracer, here, duties }
  });
  /** Commits that people may see: those of the project, and those that were offered to them. */
  const knows = (sha: string) =>
    changes.drafts.has(sha) || !!tryouts?.shows(sha) || project.commits.some(c => c.sha === sha);
  /** Only the app's own page can read this, so no other page can ask for a change. */
  const key = randomBytes(24).toString('base64url');
  const at = (port: number) => door?.address(port) ?? `http://localhost:${port}`;
  const self: Host = {
    port: 0,
    address: '',
    close: () => {
      server.close();
      server.closeAllConnections();
    }
  };
  let filming = false;
  let drawing: Promise<Buffer> | null = null;

  /** For what takes a browser, or starts a build: only this page may ask, and only when everything else is done. */
  const own =
    (route: Route): Route =>
    call =>
      call.request.headers['x-lookback-key'] === key && album.timeline.ready
        ? route(call)
        : call.json({ why: 'Please wait until all screenshots are ready.' }, 409);
  /** For what is read from GitHub right now. */
  const asked =
    (read: () => Promise<object>): Route =>
    call =>
      read().then(
        body => call.json(body),
        () => call.json({ why: 'GitHub didn’t respond. Try again in a moment.' }, 502)
      );
  /** Whether it is time to look again: the first time, after a new commit, or when a person wants it. */
  const due = (it: Looking, call: Call) =>
    !it.busy && (!it.read || it.head !== project.commits.at(-1)?.sha || call.has('again'));

  /** What there is to see. The page leaves out the rooms that this does not name. */
  const timeline = () => ({
    repo: project.repo,
    branch: project.branch,
    url: project.url,
    live: project.live,
    commits: project.commits.map(c => c.sha),
    ...album.timeline,
    hidden: project.hidden,
    yours: project.writable,
    home: extras.home ?? undefined,
    tryouts: !!tryouts || undefined,
    posts: !!(tryouts && post) || undefined,
    wishes: !!wishes || undefined,
    map: !!atlas || undefined,
    news: !!news || undefined,
    online: !!lookout || undefined,
    saves: !!saved || undefined,
    promises: !!promises || undefined,
    ledger: !!ledger || undefined,
    edits: !!(editor && restorer && studio) || undefined,
    cards: !!address || undefined,
    steps: !!steps || undefined,
    guard: !!guard || undefined,
    films: !!studio || undefined,
    traces: !!tracer || undefined,
    here: !!here || undefined,
    duties: !!duties || undefined,
    ...(wall && { portrait: wall.markdown, warning: wall.warning }),
    ...(watcher && { watching: !watcher.stopped, stopped: watcher.stopped }),
    ...((restorer || studio) && { key }),
    ...(restorer && { restores: true, undo: restorer.canUndo, drafts: studio !== null })
  });

  const routes = new Map<string, Route>([
    [
      '/',
      async c =>
        c.send(200, 'text/html; charset=utf-8', await file('web/index.html'), { 'content-security-policy': POLICY })
    ],
    [
      '/film',
      async c =>
        c.send(200, 'text/html; charset=utf-8', await file('web/film.html'), { 'content-security-policy': POLICY })
    ],
    ['/engine.wasm', async c => c.send(200, 'application/wasm', await file('src/engine.wasm'))],
    ['/api/timeline', c => c.json(timeline())],
    ['/api/words', c => c.json(album.words(c.view))],
    ['/api/things', c => c.json(album.things(c.view))],
    ['/api/checkup', c => c.json(album.checkup(c.view))],
    ['/api/weight', c => c.json(album.scales(c.view))],
    ['/api/style', c => c.json(album.taste())],
    [
      '/api/compare',
      async c => {
        const found = await album.compare(c.ask('a'), c.ask('b'), c.view);
        c.json(found ?? [], found ? 200 : 404);
      }
    ]
  ]);
  const add = (there: unknown, path: string, route: () => Route) => {
    if (there) routes.set(path, route());
  };
  add(restorer, '/api/plan', () => async c => {
    try {
      c.json(await restorer!.plan(c.ask('sha'), c.ask('head')));
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      c.json({ why: e.message }, 409);
    }
  });
  add(restorer, '/api/part', () => c => c.json({ tries: changes.tries }));
  add(news, '/api/news', () => asked(() => news!.list()));
  add(saved, '/api/saved', () => asked(async () => ({ points: await saved!.list() })));
  add(promises, '/api/promises', () => asked(async () => ({ promises: await promises!.list() })));
  add(duties, '/api/duties', () => async c => c.json({ duties: await duties!.list() }));
  add(wishes, '/api/wishes', () => asked(async () => ({ wishes: await wishes!.list() })));
  add(steps, '/api/steps', () => own(async c => c.json({ steps: await steps!() })));
  add(tryouts, '/api/tryouts', () =>
    own(c => {
      if (due(tryouts!, c)) void tryouts!.look(c.has('again'));
      const { ideas, busy, read, strangers, more, problem, head } = tryouts!;
      c.json({ ideas, busy, read, strangers, more, problem, head });
    })
  );
  add(here, '/api/here', () =>
    own(async c => {
      // Looking whether files changed is cheap. Their picture takes a browser, and maybe a build.
      void here!.look(!c.has('news'), c.has('again'), c.ask('again') || null);
      await here!.sure();
      const { first, slow, busy } = here!,
        { folders, more } = here!.shown,
        tell = ({ root, name, branch, files, ahead, idea, busy, stale, problem }: Here) => ({
          ...{ root, name, branch, files, ahead, idea, busy, stale, problem }
        });
      c.json({ ...{ slow, busy, more, read: first.read }, first: tell(first), folders: folders.map(tell) });
    })
  );
  add(atlas, '/api/map', () =>
    own(async c => {
      if (due(atlas!, c)) void atlas!.look();
      const { spots, busy, read, left, problem } = atlas!;
      const open = await source.open(project.commits.at(-1)!.sha, '').catch(() => null);
      c.json({ spots, busy, read, left, problem, open });
    })
  );
  add(guard, '/api/guard', () =>
    own(c => {
      if (due(guard!, c)) void guard!.look();
      c.json({ ...guard!.now, busy: guard!.busy, read: guard!.read, problem: guard!.problem });
    })
  );
  add(lookout, '/api/online', () =>
    own(c => {
      // Asking for the news alone is cheap. Looking at the website takes a browser.
      if ((!lookout!.read && !lookout!.busy) || c.has('again') || c.has('news')) void lookout!.look(c.has('again'));
      const { now, visits, busy, read, problem } = lookout!;
      c.json({ ...now, visits, busy, read, problem });
    })
  );
  add(ledger, '/api/since', () => async c => {
    if (!album.timeline.ready || !album.timeline.versions.length)
      return c.json({ why: 'Please wait until all screenshots are ready.' }, 409);
    const period = /^(visit|week|month|start)$/.test(c.ask('from')) ? c.ask('from') : 'visit';
    c.json(await ledger!.read(period as Period, new Date(), c.has('here')));
  });
  add(address, '/api/cards', () => async c => {
    if (!album.timeline.ready) return c.json({ why: 'Please wait until all screenshots are ready.' }, 409);
    const place = await address!().catch(() => null);
    const cards = album.cards(place).map(async card => {
      const { icon, touch, share } = card.card;
      const [a, b, picture] = await Promise.all([icon, touch, share.picture].map(s => inline(card.sha, s?.here)));
      return { ...card, images: { icon: a, touch: b, picture } };
    });
    c.json({ address: place, cards: await Promise.all(cards) });
  });
  add(banner, '/api/banner.jpg', () => own(async c => c.picture(await banner!(c.view), false, 'image/jpeg')));
  add(wall, '/portrait.webp', () =>
    own(async c => {
      drawing ??= wall!.draw().finally(() => {
        drawing = null;
      });
      c.picture(await drawing, false, 'image/webp');
    })
  );
  add(studio, '/api/film', () =>
    own(async c => {
      if (filming) return c.json({ why: 'A GIF is already being created.' }, 409);
      filming = true;
      const camera = await studio!().catch((e: unknown) => {
        filming = false;
        throw e;
      });
      try {
        const { gif } = await film(camera, at(c.port));
        const name = `${project.repo.split('/')[1]}.gif`;
        c.send(200, 'image/gif', gif, { 'content-disposition': `attachment; filename="${name}"` });
      } finally {
        filming = false;
        await camera.close();
      }
    })
  );
  /** A picture of the app as part of an answer, because the page may only show pictures of its own. */
  async function inline(sha: string, path: string | null | undefined): Promise<string | null> {
    if (!path) return null;
    if (path.startsWith('data:')) return path;
    const got = await source.read(sha, path, false).catch(() => null);
    if (!got || !/^image\//.test(got.type) || got.body.length >= 4_000_000) return null;
    return `data:${got.type};base64,${got.body.toString('base64')}`;
  }

  /** Pictures have their version in their address. */
  const pictures: [RegExp, (call: Call, parts: string[]) => unknown][] = [
    [
      PARTS,
      async (c, [name]) =>
        c.send(200, `text/${name!.endsWith('js') ? 'javascript' : 'css'}; charset=utf-8`, await file(`web/${name}`))
    ],
    [
      /^\/shots\/(\d{1,2})\/([0-9a-f]{40})(\.rest)?\.png$/,
      async (c, [view, sha, rest]) => {
        if (!knows(sha!)) return c.picture(null);
        const png = rest ? album.rest(sha!, Number(view)) : album.picture(sha!, Number(view));
        c.picture(await png.catch(() => null));
      }
    ],
    [
      /^\/map\/([0-9a-f-]+(?:computer|phone)(?:\.rest)?)\.png$/,
      async (c, [name]) => c.picture((await atlas?.picture(name!)) ?? null)
    ],
    [
      /^\/online\/(\d{1,2})(\.rest)?\.png$/,
      (c, [view, rest]) => c.picture(lookout?.picture(Number(view), !!rest) ?? null, false)
    ]
  ];

  /** A version of the website, as its visitors had it. */
  async function old(call: Call, sha: string): Promise<void> {
    const { headers } = call.request;
    // Lookback itself may ask whether a page would be there for visitors.
    const visit = headers['x-lookback-visit'] === VISIT['x-lookback-visit'];
    const page = visit || /^(document|iframe)$/.test(String(headers['sec-fetch-dest'] ?? 'document'));
    const got = knows(sha) ? await source.read(sha, call.url.pathname, page) : null;
    if (got) return call.send(200, got.type, got.body);
    if (visit && knows(sha) && (await source.elsewhere(sha, call.url.pathname)))
      return call.send(204, 'text/plain', '');
    call.send(404, 'text/plain', 'This version doesn’t have that page.');
  }

  async function answer(request: IncomingMessage, response: ServerResponse): Promise<unknown> {
    const host = (request.headers.host ?? '').replace(/:\d+$/, '');
    const url = new URL(request.url ?? '/', 'http://localhost');
    const call = new Call(request, response, url);
    const app = host === 'localhost' || host === '127.0.0.1';
    const stop = app ? door?.stops(request, url) : null;
    if (stop) return call.send(stop.status, 'text/plain', stop.text, stop.headers);

    const most = app && request.method === 'POST' ? changes.most(url.pathname) : null;
    if (most !== null) {
      const said = await hear(call, most);
      if (!said) return;
      const { status, body } = await changes.answer(url.pathname, said);
      return call.json(body, status);
    }
    if (request.method !== 'GET') return call.send(405, 'text/plain', 'Lookback only reads.');
    const version = /^v([0-9a-f]{40})\.localhost$/.exec(host)?.[1];
    if (version) return old(call, version);
    if (!app) return call.send(403, 'text/plain', 'Unknown address.');
    if (stranger(request)) return call.send(403, 'text/plain', 'This request didn’t come from Lookback.');

    const route = routes.get(url.pathname);
    if (route) return route(call);
    for (const [pattern, show] of pictures) {
      const found = pattern.exec(url.pathname);
      if (found) return show(call, found.slice(1));
    }
    call.send(404, 'text/plain', 'Nothing here.');
  }

  /** What the page asks for, when it really is the page of Lookback. */
  async function hear(call: Call, most: number): Promise<Said | null> {
    const { headers } = call.request;
    const ours = [`http://localhost:${call.port}`, `http://127.0.0.1:${call.port}`];
    const page = ours.includes(headers.origin ?? '') && headers['x-lookback-key'] === key;
    if (!page || headers['content-type'] !== 'application/json') {
      call.json({ why: 'This request didn’t come from Lookback.' }, 403);
      return null;
    }
    const parts: Buffer[] = [];
    let length = 0;
    for await (const part of call.request as AsyncIterable<Buffer>) {
      parts.push(part);
      length += part.length;
      if (length <= most) continue;
      call.json({ why: 'This is too long.' }, 413);
      return null;
    }
    try {
      const said = JSON.parse(Buffer.concat(parts).toString()) as unknown;
      if (said && typeof said === 'object') return said as Said;
    } catch {
      /* Told below. */
    }
    call.json({ why: 'The request couldn’t be read.' }, 400);
    return null;
  }

  const server = createServer((request, response) => {
    answer(request, response).catch(() => {
      if (!response.headersSent) response.writeHead(500);
      response.end();
    });
  });
  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    server.listen(extras.port ?? 0, '127.0.0.1', done);
  });
  const { port } = server.address() as AddressInfo;
  source.local = (sha, page = '') => `http://v${sha}.localhost:${port}${project.base}${page.replace(/^\//, '')}`;
  self.port = port;
  self.address = at(port);
  return self;
}
