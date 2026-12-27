// One local server with two faces: the app itself on localhost, and every old version of the
// website on its own address, so that versions cannot see each other or the app.
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Atlas } from './atlas.ts';
import type { Camera } from './capture.ts';
import type { Box } from './diff.ts';
import type { Ledger, Period } from './digest.ts';
import type { Editor } from './edit.ts';
import { film } from './film.ts';
import type { Project } from './github.ts';
import type { Guard } from './guard.ts';
import type { Promises } from './promises.ts';
import type { News, Told } from './news.ts';
import type { Lookout } from './online.ts';
import { Refusal, type Done, type Draft, type Restorer } from './restore.ts';
import type { Saved } from './saved.ts';
import type { Source } from './source.ts';
import type { Album, Version } from './timeline.ts';
import type { Idea, Tryouts } from './tryouts.ts';
import type { Watcher } from './watch.ts';
import type { Asked, Wishes } from './wishes.ts';

const LATER = 'It is done, but its picture could not be added. Start Lookback again to see it.';

/** Other websites may send people here with a link, and nothing else. What they could learn from an
 * answer they cannot read, such as whether a picture exists, is theirs neither. */
export function stranger(request: IncomingMessage): boolean {
  const from = request.headers['sec-fetch-site'];
  return from !== undefined && from !== 'same-origin' && from !== 'none' && !(request.method === 'GET' && request.headers['sec-fetch-mode'] === 'navigate' && request.headers['sec-fetch-dest'] === 'document');
}

export type Host = { port: number; close: () => void };

export type Extras = { port?: number;
  /** Changes the project, when the person allowed it. */
  restorer?: Restorer | null;
  /** Another camera, for pictures that are asked for later. */
  studio?: (() => Promise<Camera>) | null;
  watcher?: Watcher | null;
  tryouts?: Tryouts | null;
  wishes?: Wishes | null;
  atlas?: Atlas | null;
  news?: News | null;
  lookout?: Lookout | null;
  saved?: Saved | null;
  promises?: Promises | null;
  ledger?: Ledger | null;
  /** Changes words and pictures by hand. */
  editor?: Editor | null;
  /** Where visitors find the app, and the picture that chats could show. */
  address?: (() => Promise<string | null>) | null; banner?: ((view: number) => Promise<Buffer>) | null;
  /** Every commit that people could try, to find the one that broke something. */
  steps?: (() => Promise<object[]>) | null;
  /** What strangers could read. */
  guard?: Guard | null;
  /** The picture for the README: draws it, puts it on GitHub, and says what to write. */
  wall?: { draw: () => Promise<Buffer>; hang: () => Promise<boolean>; markdown: string; warning: string } | null;
  /** Puts the pictures of a try-out on its pull request. */
  post?: ((idea: Idea) => Promise<string | null>) | null;
  /** Port of the start page, when there is one to go back to. */
  home?: number | null };

export async function serve(project: Project, source: Source, album: Album, { port = 0, restorer = null, studio = null, watcher = null, tryouts = null, wishes = null, atlas = null, news = null, lookout = null, saved = null, promises = null, ledger = null, editor = null, address = null, banner = null, steps = null, guard = null, wall = null, post = null, home = null }: Extras = {}): Promise<Host> {
  const server: Server = createServer((request, response) => {
    answer(request, response).catch(() => { if (!response.headersSent) response.writeHead(500); response.end(); });
  });
  /** Drafts are not in the project, but people may look at them. */
  const drafts = new Set<string>(), known = { has: (sha: string) => drafts.has(sha) || !!tryouts?.shows(sha) || project.commits.some(c => c.sha === sha) };
  /** Only the app's own page can read this, so no other page can ask for a change. */
  const key = randomBytes(24).toString('base64url');
  let filming = false, posting = false, drawing: Promise<Buffer> | null = null;

  async function answer(request: IncomingMessage, response: ServerResponse) {
    const host = (request.headers.host ?? '').replace(/:\d+$/, ''), url = new URL(request.url ?? '/', 'http://localhost');
    const send = (status: number, type: string, body: string | Buffer, more = {}) => { response.writeHead(status, { 'content-type': type, 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin', ...more }); response.end(body); };
    const app = host === 'localhost' || host === '127.0.0.1';
    const reply = (status: number, body: object) => send(status, 'application/json', JSON.stringify(body));
    if (request.method === 'POST' && app) {
      const wish = url.pathname === '/api/wish' && wishes, tell = url.pathname === '/api/news' && news, retry = url.pathname === '/api/online' && lookout, name = url.pathname === '/api/saved' && saved, vow = url.pathname === '/api/promises' && promises, picture = url.pathname === '/api/portrait' && wall, changes = /^\/api\/(restore|draft|edit)$/.test(url.pathname) && restorer, by = url.pathname === '/api/edit' ? editor : null;
      if (wish || tell || retry || name || vow || picture || changes) {
        const asked = await hear(request, reply, by ? 16_000_000 : tell ? 60_000 : 12_000);
        if (!asked) return;
        if (url.pathname === '/api/edit') return by ? alter(by, asked, reply) : reply(409, { why: 'Lookback cannot change this project by hand.' });
        if (tell) return announce(tell, asked, reply);
        if (picture) return attempt(reply, 'Something went wrong. Look at the branches of the project on GitHub before trying again.', async () => { if (!restorer) throw new Refusal('Changes are off, so nothing is written on GitHub.'); return { fresh: await picture.hang() }; });
        if (name) return attempt(reply, 'Something went wrong. Look at the saved versions before trying again.', async () => {
          if (!restorer) throw new Refusal('Changes are off, so nothing is written on GitHub.');
          if (asked.forget !== undefined) { await name.forget(String(asked.forget)); return {}; }
          return name.save(String(asked.sha), String(asked.name ?? ''));
        });
        if (vow) return attempt(reply, 'Something went wrong. Look at the check-up before trying again.', async () => {
          if (!restorer) throw new Refusal('Changes are off, so nothing is written on GitHub.');
          if (asked.forget !== undefined) { await vow.release(String(asked.forget)); await tryouts?.judge(); return {}; }
          const made = await vow.make({ ...(asked.instead !== undefined && { instead: String(asked.instead) }), sha: String(asked.sha), view: Number(asked.view), box: (Array.isArray(asked.box) ? asked.box.map(Number) : []) as unknown as Box, top: asked.top === true, words: asked.words === true });
          await tryouts?.judge();
          return made;
        });
        if (retry && asked.address !== undefined) return attempt(reply, 'The address could not be saved.', async () => { await retry.place(String(asked.address)); return {}; });
        if (retry) return attempt(reply, 'Something went wrong. Look at the project on GitHub.', async () => { if (!restorer) throw new Refusal('Changes are off, so Lookback cannot start anything on GitHub.'); await retry.again(Number(asked.again)); return {}; });
        return wish ? want(wish, asked, reply) : change(restorer!, url.pathname === '/api/draft', asked, reply);
      }
    }
    if (request.method !== 'GET') return send(405, 'text/plain', 'Lookback only reads.');

    const old = /^v([0-9a-f]{40})\.localhost$/.exec(host)?.[1];
    if (old) {
      const visit = request.headers['x-lookback-visit'] === 'page', file = known.has(old) ? await source.read(old, url.pathname, visit || /^(document|iframe)$/.test(String(request.headers['sec-fetch-dest'] ?? 'document'))) : null;
      if (visit && !file && known.has(old) && await source.elsewhere(old, url.pathname)) return send(204, 'text/plain', '');
      return file ? send(200, file.type, file.body) : send(404, 'text/plain', 'This version does not have that page.');
    }
    if (!app || stranger(request)) return send(403, 'text/plain', app ? 'Only Lookback itself can ask for this.' : 'Unknown address.');

    if (url.pathname === '/' || url.pathname === '/film') return send(200, 'text/html; charset=utf-8', await readFile(new URL(url.pathname === '/' ? '../web/index.html' : '../web/film.html', import.meta.url)), {
      'content-security-policy': "default-src 'none'; img-src 'self' data:; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; frame-src http://*.localhost:*; frame-ancestors 'none'" });
    if (url.pathname === '/api/timeline') return send(200, 'application/json', JSON.stringify({ repo: project.repo, branch: project.branch, url: project.url, live: project.live, commits: project.commits.map(c => c.sha), ...album.timeline, ...(home && { home }), ...(tryouts && { tryouts: true }), ...(tryouts && post && { posts: true }), ...(wishes && { wishes: true }), ...(atlas && { map: true }), ...(news && { news: true }), ...(lookout && { online: true }), ...(saved && { saves: true }), ...(promises && { promises: true }), ...(ledger && { ledger: true }), ...(editor && restorer && studio && { edits: true }), ...(address && { cards: true }), ...(steps && { steps: true }), ...(guard && { guard: true }), ...(wall && { portrait: wall.markdown, warning: wall.warning }), hidden: project.hidden, ...(watcher && { watching: !watcher.stopped, stopped: watcher.stopped }), ...(studio && { films: true }), ...((restorer || studio) && { key }), ...(restorer && { restores: true, undo: restorer.canUndo, drafts: studio !== null }) }));
    if (url.pathname === '/api/plan' && restorer) {
      try { return send(200, 'application/json', JSON.stringify(await restorer.plan(url.searchParams.get('sha') ?? '', url.searchParams.get('head') ?? ''))); }
      catch (e) { if (!(e instanceof Refusal)) throw e; return send(409, 'application/json', JSON.stringify({ why: e.message })); }
    }
    const part = /^\/(rooms\.(?:css|js)|(?:broke|card|edit|guard|map|news|online|promises|since|style|weight)\.js)$/.exec(url.pathname);
    if (part) return send(200, `text/${part[1]!.endsWith('js') ? 'javascript' : 'css'}; charset=utf-8`, await readFile(new URL(`../web/${part[1]}`, import.meta.url)));
    if (url.pathname === '/engine.wasm') return send(200, 'application/wasm', await readFile(new URL('../src/engine.wasm', import.meta.url)));
    if (url.pathname === '/api/film' && studio) {
      // Filming takes a while, so other pages must not be able to start it. Only this one can send the key.
      if (request.headers['x-lookback-key'] !== key || !album.timeline.ready || filming) return send(409, 'application/json', JSON.stringify({ why: filming ? 'Lookback is already filming.' : 'Wait until all pictures are taken.' }));
      filming = true;
      try {
        const camera = await studio();
        try { return send(200, 'image/gif', (await film(camera, `http://localhost:${request.socket.localPort}`)).gif, { 'content-disposition': `attachment; filename="${project.repo.split('/')[1]}.gif"` }); }
        finally { await camera.close(); }
      } finally { filming = false; }
    }
    if (url.pathname === '/api/words') return reply(200, album.words(Number(url.searchParams.get('view') ?? 0)));
    if (url.pathname === '/api/things') return send(200, 'application/json', JSON.stringify(album.things(Number(url.searchParams.get('view') ?? 0))));
    if (url.pathname === '/api/tryouts' && tryouts) {
      // Taking these pictures may start builds, so only this page can ask for it.
      if (request.headers['x-lookback-key'] !== key || !album.timeline.ready) return reply(409, { why: 'Wait until all pictures are taken.' });
      if (!tryouts.busy && (!tryouts.read || tryouts.head !== project.commits.at(-1)?.sha || url.searchParams.has('again'))) void tryouts.look(url.searchParams.has('again'));
      return reply(200, { ideas: tryouts.ideas, busy: tryouts.busy, read: tryouts.read, strangers: tryouts.strangers, more: tryouts.more, problem: tryouts.problem, head: tryouts.head });
    }
    if (url.pathname === '/api/map' && atlas) {
      if (request.headers['x-lookback-key'] !== key || !album.timeline.ready) return reply(409, { why: 'Wait until all pictures are taken.' });
      if (!atlas.busy && (!atlas.read || atlas.head !== project.commits.at(-1)?.sha || url.searchParams.has('again'))) void atlas.look();
      return reply(200, { spots: atlas.spots, busy: atlas.busy, read: atlas.read, left: atlas.left, problem: atlas.problem, open: await source.open(project.commits.at(-1)!.sha, '').catch(() => null) });
    }
    const drawn = atlas && /^\/map\/([0-9a-f-]+(?:computer|phone)(?:\.rest)?)\.png$/.exec(url.pathname)?.[1];
    if (drawn) {
      const png = await atlas.picture(drawn);
      return png ? send(200, 'image/png', png, { 'cache-control': 'max-age=3600' }) : send(404, 'text/plain', 'No picture.');
    }
    if (url.pathname === '/api/news' && news) {
      try { return reply(200, await news.list()); } catch { return reply(502, { why: 'GitHub did not answer. Try again in a moment.' }); }
    }
    if (url.pathname === '/portrait.webp' && wall) {
      // Drawing it takes a browser, so only this page can ask for it.
      if (request.headers['x-lookback-key'] !== key || !album.timeline.ready) return send(409, 'text/plain', 'Wait until all pictures are taken.');
      return send(200, 'image/webp', await (drawing ??= wall.draw().finally(() => { drawing = null; })), { 'cache-control': 'no-store' });
    }
    if (url.pathname === '/api/saved' && saved) {
      try { return reply(200, { points: await saved.list() }); } catch { return reply(502, { why: 'GitHub did not answer. Try again in a moment.' }); }
    }
    if (url.pathname === '/api/since' && ledger) {
      if (!album.timeline.ready || !album.timeline.versions.length) return reply(409, { why: 'Wait until all pictures are taken.' });
      const asked = url.searchParams.get('from') ?? '';
      return reply(200, await ledger.read((/^(visit|week|month|start)$/.test(asked) ? asked : 'visit') as Period, new Date(), url.searchParams.has('here')));
    }
    if (url.pathname === '/api/promises' && promises) {
      try { return reply(200, { promises: await promises.list() }); } catch { return reply(502, { why: 'GitHub did not answer. Try again in a moment.' }); }
    }
    if (url.pathname === '/api/online' && lookout) {
      if (request.headers['x-lookback-key'] !== key || !album.timeline.ready) return reply(409, { why: 'Wait until all pictures are taken.' });
      // Asking for the news alone is cheap. Looking at the website takes a browser.
      if (!lookout.read && !lookout.busy || url.searchParams.has('again') || url.searchParams.has('news')) void lookout.look(url.searchParams.has('again'));
      return reply(200, { ...lookout.now, visits: lookout.visits, busy: lookout.busy, read: lookout.read, problem: lookout.problem });
    }
    const [, seen, more] = /^\/online\/(\d{1,2})(\.rest)?\.png$/.exec(url.pathname) ?? [];
    if (seen && lookout) {
      const png = lookout.picture(Number(seen), !!more);
      return png ? send(200, 'image/png', png, { 'cache-control': 'no-store' }) : send(404, 'text/plain', 'No picture.');
    }
    if (url.pathname === '/api/wishes' && wishes) {
      try { return reply(200, { wishes: await wishes.list() }); } catch { return reply(502, { why: 'GitHub did not answer. Try again in a moment.' }); }
    }
    if (url.pathname === '/api/cards' && address) {
      if (!album.timeline.ready) return reply(409, { why: 'Wait until all pictures are taken.' });
      const at = await address().catch(() => null), seen = async (sha: string, path: string | null | undefined) => { const file = path ? path.startsWith('data:') ? path : await source.read(sha, path, false).catch(() => null) : null; return typeof file === 'string' ? file : file && /^image\//.test(file.type) && file.body.length < 4_000_000 ? `data:${file.type};base64,${file.body.toString('base64')}` : null; };
      return reply(200, { address: at, cards: await Promise.all(album.cards(at).map(async c => ({ ...c, images: { icon: await seen(c.sha, c.card.icon?.here), touch: await seen(c.sha, c.card.touch?.here), picture: await seen(c.sha, c.card.share.picture?.here) } }))) });
    }
    if (url.pathname === '/api/banner.jpg' && banner) {
      if (request.headers['x-lookback-key'] !== key || !album.timeline.ready) return send(409, 'text/plain', 'Wait until all pictures are taken.');
      return send(200, 'image/jpeg', await banner(Number(url.searchParams.get('view') ?? 0)), { 'cache-control': 'no-store' });
    }
    if (url.pathname === '/api/steps' && steps) {
      if (request.headers['x-lookback-key'] !== key || !album.timeline.ready) return reply(409, { why: 'Wait until all pictures are taken.' });
      return reply(200, { steps: await steps() });
    }
    if (url.pathname === '/api/guard' && guard) {
      if (request.headers['x-lookback-key'] !== key || !album.timeline.ready) return reply(409, { why: 'Wait until all pictures are taken.' });
      if (!guard.busy && (!guard.read || guard.head !== project.commits.at(-1)?.sha || url.searchParams.has('again'))) void guard.look();
      return reply(200, { ...guard.now, busy: guard.busy, read: guard.read, problem: guard.problem });
    }
    if (url.pathname === '/api/style') return reply(200, album.taste());
    if (url.pathname === '/api/weight') return reply(200, album.scales(Number(url.searchParams.get('view') ?? 0)));
    if (url.pathname === '/api/checkup') return send(200, 'application/json', JSON.stringify(album.checkup(Number(url.searchParams.get('view') ?? 0))));
    if (url.pathname === '/api/compare') {
      const changes = await album.compare(url.searchParams.get('a') ?? '', url.searchParams.get('b') ?? '', Number(url.searchParams.get('view') ?? 0));
      return changes ? send(200, 'application/json', JSON.stringify(changes)) : send(404, 'application/json', '[]');
    }
    const [, view, shot, rest] = /^\/shots\/(\d{1,2})\/([0-9a-f]{40})(\.rest)?\.png$/.exec(url.pathname) ?? [];
    if (shot && known.has(shot)) {
      const png = await (rest ? album.rest(shot, Number(view)) : album.picture(shot, Number(view))).catch(() => null);
      return png ? send(200, 'image/png', png, { 'cache-control': 'max-age=3600' }) : send(404, 'text/plain', 'No picture.');
    }
    return send(404, 'text/plain', 'Nothing here.');
  }

  type Reply = (status: number, body: object) => void;
  type Said = { ask?: unknown; what?: unknown; data?: unknown; all?: unknown; sha?: unknown; head?: unknown; undo?: unknown; draft?: unknown; keep?: unknown; post?: unknown; how?: unknown; again?: unknown; shot?: unknown; text?: unknown; view?: unknown; box?: unknown; kind?: unknown; name?: unknown; forget?: unknown; address?: unknown; tag?: unknown; told?: unknown; top?: unknown; words?: unknown; instead?: unknown };
  /** What the page asks for, when it really is the page of Lookback. */
  async function hear(request: IncomingMessage, reply: Reply, most: number): Promise<Said | null> {
    const origin = request.headers.origin, own = [`http://localhost:${request.socket.localPort}`, `http://127.0.0.1:${request.socket.localPort}`];
    if (!origin || !own.includes(origin) || request.headers['x-lookback-key'] !== key || request.headers['content-type'] !== 'application/json') { reply(403, { why: 'Only Lookback itself can ask for this.' }); return null; }
    const parts: Buffer[] = [];
    let length = 0;
    for await (const part of request as AsyncIterable<Buffer>) { parts.push(part); length += part.length; if (length > most) { reply(413, { why: 'That is too long.' }); return null; } }
    const said = (() => { try { return JSON.parse(Buffer.concat(parts).toString()) as unknown; } catch { return null; } })();
    if (said && typeof said === 'object') return said as Said;
    reply(400, { why: 'That could not be read.' });
    return null;
  }

  /** Does what a person asked for, and says why when it cannot be done. */
  async function attempt(reply: Reply, otherwise: string, job: () => Promise<object>) {
    try { return reply(200, await job()); } catch (e) { return reply(e instanceof Refusal ? 409 : 500, { why: e instanceof Refusal ? e.message : otherwise }); }
  }

  async function announce(news: News, asked: Said, reply: Reply) {
    try {
      if (!restorer) throw new Refusal('Changes are off, so nothing is written on GitHub. Copy the text instead.');
      const told = (Array.isArray(asked.told) ? asked.told : []).map((t: unknown): Told => { const { sha, text, view, box } = Object(t) as Record<string, unknown>; return { sha: String(sha), text: String(text ?? ''), view: Number.isInteger(view) ? view as number : null, box: Array.isArray(box) && box.length === 4 ? box.map(Number) as Told['box'] : null }; });
      return reply(200, { url: await news.save({ tag: String(asked.tag ?? '').trim(), name: String(asked.name ?? ''), told }) });
    } catch (e) { return reply(e instanceof Refusal ? 409 : 500, { why: e instanceof Refusal ? e.message : 'Something went wrong. Look at the releases of the project on GitHub before trying again.' }); }
  }

  async function want(wishes: Wishes, asked: Said, reply: Reply) {
    try {
      if (asked.how !== 'copy' && !restorer) throw new Refusal('Changes are off, so nothing is written on GitHub. Copy the wish for your agent instead.');
      if (asked.again !== undefined) { await wishes.again(Number(asked.again), String(asked.text ?? '')); return reply(200, { again: Number(asked.again) }); }
      const wish = { text: String(asked.text ?? ''), sha: String(asked.sha), ...(typeof asked.shot === 'string' && { shot: asked.shot }), view: Number(asked.view), box: Array.isArray(asked.box) && asked.box.length === 4 ? asked.box.map(Number) : null, kind: typeof asked.kind === 'string' ? asked.kind : null, name: String(asked.name ?? '') } as Asked;
      return asked.how === 'copy' ? reply(200, { text: await wishes.copy(wish) }) : reply(200, { number: await wishes.make(wish) });
    } catch (e) { return reply(e instanceof Refusal ? 409 : 500, { why: e instanceof Refusal ? e.message : 'Something went wrong. Look at the issues of the project on GitHub before trying again.' }); }
  }

  /** The last thing that was offered to a person. Only that can be made real. */
  let draft: Draft | null = null;
  /** Puts away what was offered before, with its pictures. */
  const shelve = async () => { const old = draft?.commit.sha; draft = null; if (old) { drafts.delete(old); await album.drop(old); } };
  /** Changes something by hand, and shows how it would look. The first way that gives what was asked for wins. */
  async function alter(editor: Editor, asked: Said, reply: Reply) {
    const { ready } = album.timeline, head = String(asked.head), view = Number(asked.view), box = (Array.isArray(asked.box) ? asked.box.map(Number) : []) as unknown as Box;
    try {
      if (!ready) throw new Refusal('Wait until all pictures are taken.');
      if (asked.ask === true) return reply(200, await editor.ask(view, box));
      if (!studio || !restorer) throw new Refusal('Lookback cannot take pictures now.');
      const data = typeof asked.data === 'string' ? Buffer.from(asked.data.replace(/^data:[^,]*,/, ''), 'base64') : null, card = asked.what === 'title' || asked.what === 'about' || asked.what === 'picture' ? asked.what : null;
      const plan = card ? await editor.card(view, card, card === 'picture' ? data?.length ? data : await banner!(view) : String(asked.text ?? ''), await address?.().catch(() => null) ?? null) : data ? await editor.picture(view, box, data) : await editor.words(view, box, String(asked.text ?? ''), asked.all === true);
      await shelve();
      let looks: Version['looks'] = [], broke: string | null = null;
      const camera = await studio();
      try {
        const made = await restorer.attempt(head, plan.tries.map(t => t.files), plan.message, async (made, turn) => {
          const { sha } = made.commit; broke = null;
          drafts.add(sha); editor.looking(sha);
          try { looks = await album.sketch({ ...made.commit, date: album.day }, camera, source); } catch (e) { broke = e instanceof Error ? e.message.split('\n')[0]! : String(e); }
          if (broke === null && await plan.tries[turn]!.right(view)) return true;
          drafts.delete(sha); await album.drop(sha);
          return false;
        });
        if (/--build\b/.test(broke ?? '')) throw new Refusal('This app has to be built to see the result, and building is off. Allow it if you trust the project.');
        if (!made) throw new Refusal(broke && plan.tries.length === 1 ? `With this, the app can no longer be shown, so nothing was changed. ${broke}` : plan.otherwise);
        draft = made;
        const { sha } = made.commit, lost = album.lost(sha).map(o => `${album.timeline.views[o.view]!.name} could not be shown with it: ${o.why}`), wrong = album.verdict(sha).filter(o => !o.fixed && o.loud).map(o => `Not right with it: ${o.text}`);
        return reply(200, { sha, title: made.commit.message.split('\n')[0], files: made.files, database: made.database, looks, warnings: [...(plan.careful ? [plan.careful] : []), ...lost, ...wrong] });
      } finally { await camera.close(); }
    } catch (e) { return reply(e instanceof Refusal ? 409 : 500, { why: e instanceof Refusal ? e.message : 'Something went wrong. Nothing was changed.' }); }
  }
  async function change(restorer: Restorer, sketch: boolean, asked: Said, reply: Reply) {
    const { versions, ready } = album.timeline, head = String(asked.head), looked = versions.at(-1)?.sha;
    try {
      if (!ready || !looked) throw new Refusal('Wait until all pictures are taken.');
      if (sketch) {
        if (!studio) throw new Refusal('Lookback cannot take pictures now.');
        await shelve();
        let looks: Version['looks'] = [];
        const made = await restorer.draft(String(asked.sha), head, async made => {
          drafts.add(made.commit.sha);
          const camera = await studio();
          // On the day of the picture it is compared with, so that a page with a date does not look changed.
          try { looks = await album.sketch({ ...made.commit, date: album.timeline.versions.length ? album.day : made.commit.date }, camera, source); }
          catch (e) { throw new Refusal(`Without this change the app cannot be shown, so it is better left alone. ${e instanceof Error ? e.message.split('\n')[0] : ''}`); }
          finally { await camera.close(); }
        });
        draft = made;
        return reply(200, { sha: made.commit.sha, files: made.files, database: made.database, looks });
      }
      if (asked.draft !== undefined) {
        if (!draft || draft.commit.sha !== asked.draft) throw new Refusal('That preview is out of date. Ask for it again.');
        // The project has changed by then. Whatever happens to the picture is no failure of that.
        let note: string | undefined;
        const commit = await restorer.keep(draft, looked, commit => { try { album.accept(commit, true); } catch { note = LATER; } });
        draft = null;
        return reply(200, { sha: commit.sha, note });
      }
      if (asked.post !== undefined && tryouts && post) {
        const idea = tryouts.ideas.find(i => i.shown === asked.post);
        if (!idea?.pull || tryouts.head !== head || idea.state === 'waiting') throw new Refusal('That preview is out of date. Look at the try-outs again.');
        // Twice at the same time would be two comments.
        if (posting) throw new Refusal('Lookback is just putting pictures on a pull request. Wait a moment.');
        posting = true;
        try { return reply(200, { url: await post(idea) }); } finally { posting = false; }
      }
      if (asked.keep !== undefined && tryouts) {
        const chosen = await tryouts.real(String(asked.keep), head, restorer);
        // People can still open it after the other try-outs are gone.
        drafts.add(String(asked.keep));
        let note: string | undefined;
        const commit = await restorer.keep(chosen, looked, commit => { try { chosen.seen ? album.accept(commit) : album.fold(commit); } catch { note = LATER; } });
        return reply(200, { sha: commit.sha, note });
      }
      if (asked.undo !== true && !versions.some(v => v.sha === asked.sha)) throw new Refusal('Lookback does not know that version.');
      let note: string | undefined;
      const picture = ({ commit, sameAs }: Done) => album.add(commit, sameAs).catch(() => { note = LATER; });
      const { commit } = asked.undo === true ? await restorer.undo(head, picture) : await restorer.goBack(String(asked.sha), head, looked, picture);
      return reply(200, { sha: commit.sha, note });
    } catch (e) {
      return reply(e instanceof Refusal ? 409 : 500, { why: e instanceof Refusal ? e.message : 'Something went wrong. Look at the project on GitHub before trying again.' });
    }
  }

  await new Promise<void>((done, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', done); });
  const real = (server.address() as AddressInfo).port;
  source.local = (sha, page = '') => `http://v${sha}.localhost:${real}${project.base}${page.replace(/^\//, '')}`;
  return { port: real, close: () => { server.close(); server.closeAllConnections(); } };
}
