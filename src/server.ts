// One local server with two faces: the app itself on localhost, and every old version of the
// website on its own address, so that versions cannot see each other or the app.
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Project } from './github.ts';
import { Refusal, type Restorer } from './restore.ts';
import type { Source } from './source.ts';
import type { Album } from './timeline.ts';

export type Host = { port: number; close: () => void };

export async function serve(project: Project, source: Source, album: Album, port = 0, restorer: Restorer | null = null): Promise<Host> {
  const server: Server = createServer((request, response) => {
    answer(request, response).catch(() => { if (!response.headersSent) response.writeHead(500); response.end(); });
  });
  const known = new Set(project.commits.map(c => c.sha));
  /** Only the app's own page can read this, so no other page can ask for a change. */
  const key = randomBytes(24).toString('base64url');

  async function answer(request: IncomingMessage, response: ServerResponse) {
    const host = (request.headers.host ?? '').replace(/:\d+$/, ''), url = new URL(request.url ?? '/', 'http://localhost');
    const send = (status: number, type: string, body: string | Buffer, more = {}) => { response.writeHead(status, { 'content-type': type, 'x-content-type-options': 'nosniff', ...more }); response.end(body); };
    const app = host === 'localhost' || host === '127.0.0.1';
    if (request.method === 'POST' && app && url.pathname === '/api/restore' && restorer) return restore(restorer, request, (status, body) => send(status, 'application/json', JSON.stringify(body)));
    if (request.method !== 'GET') return send(405, 'text/plain', 'Lookback only reads.');

    const old = /^v([0-9a-f]{40})\.localhost$/.exec(host)?.[1];
    if (old) {
      const file = known.has(old) ? await source.read(old, url.pathname, /^(document|iframe)$/.test(String(request.headers['sec-fetch-dest'] ?? 'document'))) : null;
      return file ? send(200, file.type, file.body) : send(404, 'text/plain', 'This version does not have that page.');
    }
    if (!app) return send(403, 'text/plain', 'Unknown address.');

    if (url.pathname === '/') return send(200, 'text/html; charset=utf-8', await readFile(new URL('../web/index.html', import.meta.url)), {
      'content-security-policy': "default-src 'none'; img-src 'self' data:; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; frame-ancestors 'none'" });
    if (url.pathname === '/api/timeline') return send(200, 'application/json', JSON.stringify({ repo: project.repo, branch: project.branch, url: project.url, live: project.live, commits: project.commits.map(c => c.sha), ...album.timeline, ...(restorer && { key, undo: restorer.canUndo }) }));
    if (url.pathname === '/api/plan' && restorer) {
      try { return send(200, 'application/json', JSON.stringify(await restorer.plan(url.searchParams.get('sha') ?? ''))); }
      catch (e) { if (!(e instanceof Refusal)) throw e; return send(409, 'application/json', JSON.stringify({ why: e.message })); }
    }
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

  async function restore(restorer: Restorer, request: IncomingMessage, reply: (status: number, body: object) => void) {
    const origin = request.headers.origin, own = [`http://localhost:${request.socket.localPort}`, `http://127.0.0.1:${request.socket.localPort}`];
    if (!origin || !own.includes(origin) || request.headers['x-lookback-key'] !== key || request.headers['content-type'] !== 'application/json') return reply(403, { why: 'Only Lookback itself can ask for this.' });
    let text = '';
    for await (const part of request) { text += String(part); if (text.length > 2000) return reply(413, { why: 'That is too long.' }); }
    let asked: { sha?: unknown; head?: unknown; undo?: unknown };
    try { asked = JSON.parse(text) as typeof asked; } catch { return reply(400, { why: 'That could not be read.' }); }
    const { versions, ready } = album.timeline, head = String(asked.head), looked = versions.at(-1)?.sha;
    try {
      if (!ready || !looked) throw new Refusal('Wait until all pictures are taken.');
      if (asked.undo !== true && !versions.some(v => v.sha === asked.sha)) throw new Refusal('Lookback does not know that version.');
      const { commit, sameAs } = asked.undo === true ? await restorer.undo(head) : await restorer.goBack(String(asked.sha), head, looked);
      known.add(commit.sha);
      await album.add(commit, sameAs);
      return reply(200, { sha: commit.sha });
    } catch (e) {
      return reply(e instanceof Refusal ? 409 : 500, { why: e instanceof Refusal ? e.message : 'Something went wrong. Look at the project on GitHub before trying again.' });
    }
  }

  await new Promise<void>((done, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', done); });
  const real = (server.address() as AddressInfo).port;
  source.local = (sha, page = '') => `http://v${sha}.localhost:${real}${project.base}${page.replace(/^\//, '')}`;
  return { port: real, close: () => { server.close(); server.closeAllConnections(); } };
}
