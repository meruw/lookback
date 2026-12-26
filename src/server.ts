// One local server with two faces: the app itself on localhost, and every old version of the
// website on its own address, so that versions cannot see each other or the app.
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Camera } from './capture.ts';
import { film } from './film.ts';
import type { Project } from './github.ts';
import { Refusal, type Done, type Draft, type Restorer } from './restore.ts';
import type { Source } from './source.ts';
import type { Album, Version } from './timeline.ts';
import type { Watcher } from './watch.ts';

const LATER = 'It is done, but its picture could not be added. Start Lookback again to see it.';

export type Host = { port: number; close: () => void };

export async function serve(project: Project, source: Source, album: Album, port = 0, restorer: Restorer | null = null, studio: (() => Promise<Camera>) | null = null, watcher: Watcher | null = null): Promise<Host> {
  const server: Server = createServer((request, response) => {
    answer(request, response).catch(() => { if (!response.headersSent) response.writeHead(500); response.end(); });
  });
  /** Drafts are not in the project, but people may look at them. */
  const drafts = new Set<string>(), known = { has: (sha: string) => drafts.has(sha) || project.commits.some(c => c.sha === sha) };
  /** Only the app's own page can read this, so no other page can ask for a change. */
  const key = randomBytes(24).toString('base64url');
  let filming = false;

  async function answer(request: IncomingMessage, response: ServerResponse) {
    const host = (request.headers.host ?? '').replace(/:\d+$/, ''), url = new URL(request.url ?? '/', 'http://localhost');
    const send = (status: number, type: string, body: string | Buffer, more = {}) => { response.writeHead(status, { 'content-type': type, 'x-content-type-options': 'nosniff', ...more }); response.end(body); };
    const app = host === 'localhost' || host === '127.0.0.1';
    if (request.method === 'POST' && app && /^\/api\/(restore|draft)$/.test(url.pathname) && restorer) return change(restorer, url.pathname === '/api/draft', request, (status, body) => send(status, 'application/json', JSON.stringify(body)));
    if (request.method !== 'GET') return send(405, 'text/plain', 'Lookback only reads.');

    const old = /^v([0-9a-f]{40})\.localhost$/.exec(host)?.[1];
    if (old) {
      const file = known.has(old) ? await source.read(old, url.pathname, /^(document|iframe)$/.test(String(request.headers['sec-fetch-dest'] ?? 'document'))) : null;
      return file ? send(200, file.type, file.body) : send(404, 'text/plain', 'This version does not have that page.');
    }
    if (!app) return send(403, 'text/plain', 'Unknown address.');

    if (url.pathname === '/' || url.pathname === '/film') return send(200, 'text/html; charset=utf-8', await readFile(new URL(url.pathname === '/' ? '../web/index.html' : '../web/film.html', import.meta.url)), {
      'content-security-policy': "default-src 'none'; img-src 'self' data:; script-src 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; frame-ancestors 'none'" });
    if (url.pathname === '/api/timeline') return send(200, 'application/json', JSON.stringify({ repo: project.repo, branch: project.branch, url: project.url, live: project.live, commits: project.commits.map(c => c.sha), ...album.timeline, ...(watcher && { watching: !watcher.stopped, stopped: watcher.stopped }), ...(studio && { films: true }), ...((restorer || studio) && { key }), ...(restorer && { restores: true, undo: restorer.canUndo, drafts: studio !== null }) }));
    if (url.pathname === '/api/plan' && restorer) {
      try { return send(200, 'application/json', JSON.stringify(await restorer.plan(url.searchParams.get('sha') ?? '', url.searchParams.get('head') ?? ''))); }
      catch (e) { if (!(e instanceof Refusal)) throw e; return send(409, 'application/json', JSON.stringify({ why: e.message })); }
    }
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
    if (url.pathname === '/api/things') return send(200, 'application/json', JSON.stringify(album.things(Number(url.searchParams.get('view') ?? 0))));
    if (url.pathname === '/api/compare') {
      const changes = await album.compare(url.searchParams.get('a') ?? '', url.searchParams.get('b') ?? '', Number(url.searchParams.get('view') ?? 0));
      return changes ? send(200, 'application/json', JSON.stringify(changes)) : send(404, 'application/json', '[]');
    }
    const [, view, shot] = /^\/shots\/(\d{1,2})\/([0-9a-f]{40})\.png$/.exec(url.pathname) ?? [];
    if (shot && known.has(shot)) {
      const png = await album.picture(shot, Number(view)).catch(() => null);
      return png ? send(200, 'image/png', png, { 'cache-control': 'max-age=3600' }) : send(404, 'text/plain', 'No picture.');
    }
    return send(404, 'text/plain', 'Nothing here.');
  }

  /** The last thing that was offered to a person. Only that can be made real. */
  let draft: Draft | null = null;
  async function change(restorer: Restorer, sketch: boolean, request: IncomingMessage, reply: (status: number, body: object) => void) {
    const origin = request.headers.origin, own = [`http://localhost:${request.socket.localPort}`, `http://127.0.0.1:${request.socket.localPort}`];
    if (!origin || !own.includes(origin) || request.headers['x-lookback-key'] !== key || request.headers['content-type'] !== 'application/json') return reply(403, { why: 'Only Lookback itself can ask for this.' });
    let text = '';
    for await (const part of request) { text += String(part); if (text.length > 2000) return reply(413, { why: 'That is too long.' }); }
    let asked: { sha?: unknown; head?: unknown; undo?: unknown; draft?: unknown };
    try { asked = JSON.parse(text) as typeof asked; } catch { return reply(400, { why: 'That could not be read.' }); }
    const { versions, ready } = album.timeline, head = String(asked.head), looked = versions.at(-1)?.sha;
    try {
      if (!ready || !looked) throw new Refusal('Wait until all pictures are taken.');
      if (sketch) {
        if (!studio) throw new Refusal('Lookback cannot take pictures now.');
        draft = null;
        let looks: Version['looks'] = [];
        const made = await restorer.draft(String(asked.sha), head, async made => {
          drafts.add(made.commit.sha);
          const camera = await studio();
          try { looks = await album.sketch(made.commit, camera, source); }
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
